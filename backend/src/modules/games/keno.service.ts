import { db, forUpdate, newId, nowIso, tx, type DbConn } from "../../db";
import { ApiError } from "../../utils/http";
import { hmacSha256, randomToken, sha256Hex } from "../../utils/crypto";
import { assertSantim } from "../../utils/money";
import { HOUSE_REVENUE, postTransaction, userAccountCode } from "../wallet/ledger.service";
import { getSetting } from "../settings/settings.service";

export type KenoMode = "demo" | "real";
export const KENO_TOTAL_NUMBERS = 80;
export const KENO_DRAW_COUNT = 20;
export const KENO_MAX_PICKS = 10;

export interface KenoConfig {
  enabled: boolean;
  targetRtpBps: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
  rngAlgorithm: string;
}

export interface KenoTemplateRow {
  id: string;
  name: string;
  minBet: number;
  maxBet: number;
  drawIntervalSec: number;
  isActive: number;
}

export interface KenoRoundRow {
  id: string;
  templateId: string;
  status: "open" | "settled";
  serverSeedHash: string;
  serverSeed: string | null;
  drawnNumbers: string;
  drawsAt: string;
  settledAt: string | null;
  createdAt: string;
}

interface KenoTicketRow {
  id: string;
  roundId: string;
  userId: string | null;
  mode: KenoMode;
  betAmount: number;
  picks: string;
  matchesCount: number;
  multiplierBps: number;
  payoutAmount: number;
  status: "pending" | "won" | "lost";
  createdAt: string;
  settledAt: string | null;
}

// Base payout multipliers (at 100% nominal scale, dynamically scaled by targetRtpBps / 9500)
const BASE_KENO_MULTIPLIERS: Record<number, Record<number, number>> = {
  1: { 1: 3.8 },
  2: { 1: 1.0, 2: 9.0 },
  3: { 2: 2.8, 3: 32.0 },
  4: { 2: 1.5, 3: 6.0, 4: 80.0 },
  5: { 3: 3.0, 4: 18.0, 5: 250.0 },
  6: { 3: 2.0, 4: 8.0, 5: 75.0, 6: 650.0 },
  7: { 3: 1.5, 4: 5.0, 5: 25.0, 6: 180.0, 7: 1500.0 },
  8: { 4: 3.0, 5: 14.0, 6: 75.0, 7: 450.0, 8: 3500.0 },
  9: { 4: 2.0, 5: 8.0, 6: 40.0, 7: 220.0, 8: 1200.0, 9: 6000.0 },
  10: { 5: 5.0, 6: 22.0, 7: 120.0, 8: 650.0, 9: 2800.0, 10: 10000.0 },
};

export function getKenoPaytable(picksCount: number, targetRtpBps = 9500): Record<number, number> {
  const base = BASE_KENO_MULTIPLIERS[picksCount] ?? {};
  const scale = Math.min(1.05, Math.max(0.8, targetRtpBps / 9500));
  const out: Record<number, number> = {};
  for (const [matchesStr, mult] of Object.entries(base)) {
    out[Number(matchesStr)] = Math.max(0.5, Number((mult * scale).toFixed(2)));
  }
  return out;
}

export function getAllKenoPaytables(targetRtpBps = 9500): Record<number, Record<number, number>> {
  const tables: Record<number, Record<number, number>> = {};
  for (let p = 1; p <= KENO_MAX_PICKS; p++) {
    tables[p] = getKenoPaytable(p, targetRtpBps);
  }
  return tables;
}

export async function getKenoConfig(): Promise<KenoConfig> {
  const [enabled, targetRtpBps, allowDemo, allowReal, rulesText] = await Promise.all([
    getSetting<boolean>("keno.enabled"),
    getSetting<number>("keno.target_rtp_bps"),
    getSetting<boolean>("keno.allow_demo"),
    getSetting<boolean>("keno.allow_real"),
    getSetting<string>("keno.rules_text"),
  ]);
  return {
    enabled: Boolean(enabled ?? true),
    targetRtpBps: Math.min(9800, Math.max(8000, Number(targetRtpBps ?? 9500))),
    allowDemo: Boolean(allowDemo ?? true),
    allowReal: Boolean(allowReal ?? true),
    rulesText:
      rulesText ||
      "Pick 1 to 10 numbers from 1 to 80. Every draw selects 20 numbers via HMAC-SHA256—match more spots for bigger payouts!",
    rngAlgorithm: "Node.js CSPRNG + HMAC-SHA256 Fisher-Yates 20-of-80 Draw",
  };
}

function deriveKenoDraw(serverSeed: string, roundId: string): number[] {
  const pool = Array.from({ length: KENO_TOTAL_NUMBERS }, (_, i) => i + 1);
  for (let i = 0; i < KENO_DRAW_COUNT; i++) {
    const hex = hmacSha256(serverSeed, `${roundId}:keno:${i}`).slice(0, 8);
    const j = i + (parseInt(hex, 16) % (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, KENO_DRAW_COUNT).sort((a, b) => a - b);
}

function deriveKenoDrawSequence(serverSeed: string, roundId: string): number[] {
  const pool = Array.from({ length: KENO_TOTAL_NUMBERS }, (_, i) => i + 1);
  for (let i = 0; i < KENO_DRAW_COUNT; i++) {
    const hex = hmacSha256(serverSeed, `${roundId}:keno:${i}`).slice(0, 8);
    const j = i + (parseInt(hex, 16) % (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, KENO_DRAW_COUNT);
}

async function ensureDemoBalance(conn: DbConn, userId: string): Promise<number> {
  const existing = await conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(userId);
  if (existing) return Number(existing.balance);
  await conn.prepare("INSERT OR IGNORE INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), userId);
  return 100000;
}

export async function createKenoRound(templateId: string): Promise<KenoRoundRow> {
  const tpl = await db().prepare("SELECT * FROM KenoRoomTemplate WHERE id = ?").get<KenoTemplateRow>(templateId);
  if (!tpl) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Keno room not found");

  const existing = await db()
    .prepare("SELECT * FROM KenoRound WHERE templateId = ? AND status = 'open' ORDER BY createdAt DESC LIMIT 1")
    .get<KenoRoundRow>(templateId);
  if (existing) return existing;

  const id = newId();
  const serverSeed = randomToken(24);
  const serverSeedHash = sha256Hex(serverSeed);
  const drawsAt = new Date(Date.now() + tpl.drawIntervalSec * 1000).toISOString();

  await db()
    .prepare(
      `INSERT INTO KenoRound (id, templateId, status, serverSeedHash, serverSeed, drawnNumbers, drawsAt)
       VALUES (?, ?, 'open', ?, ?, '[]', ?)`,
    )
    .run(id, templateId, serverSeedHash, serverSeed, drawsAt);

  return (await db().prepare("SELECT * FROM KenoRound WHERE id = ?").get<KenoRoundRow>(id))!;
}

export async function ensureKenoRounds() {
  const templates = await db()
    .prepare("SELECT * FROM KenoRoomTemplate WHERE isActive = 1 ORDER BY drawIntervalSec ASC, minBet ASC")
    .all<KenoTemplateRow>();
  for (const t of templates) {
    await createKenoRound(t.id);
  }
}

export async function getRoomsOverview(userId: string | null) {
  await ensureKenoRounds();
  const cfg = await getKenoConfig();
  const templates = await db()
    .prepare("SELECT * FROM KenoRoomTemplate WHERE isActive = 1 ORDER BY drawIntervalSec ASC, minBet ASC")
    .all<KenoTemplateRow>();

  const rooms = [];
  for (const tpl of templates) {
    const openRound =
      (await db()
        .prepare("SELECT * FROM KenoRound WHERE templateId = ? AND status = 'open' ORDER BY createdAt DESC LIMIT 1")
        .get<KenoRoundRow>(tpl.id)) ?? (await createKenoRound(tpl.id));

    const recentSettled = await db()
      .prepare(
        `SELECT id, drawnNumbers, serverSeedHash, serverSeed, settledAt
         FROM KenoRound WHERE templateId = ? AND status = 'settled'
         ORDER BY settledAt DESC LIMIT 10`,
      )
      .all<{
        id: string;
        drawnNumbers: string;
        serverSeedHash: string;
        serverSeed: string | null;
        settledAt: string | null;
      }>(tpl.id);

    const openTicketsCount = (await db()
      .prepare("SELECT COUNT(*) AS cnt FROM KenoTicket WHERE roundId = ?")
      .get<{ cnt: number }>(openRound.id))!;

    const myTickets = userId
      ? await db()
          .prepare(
            `SELECT kt.id, kt.roundId, kt.mode, kt.betAmount, kt.picks, kt.matchesCount, kt.multiplierBps, kt.payoutAmount, kt.status, kt.createdAt,
                    kr.drawnNumbers AS roundDrawnNumbers, kr.status AS roundStatus
             FROM KenoTicket kt
             JOIN KenoRound kr ON kr.id = kt.roundId
             WHERE kr.templateId = ? AND kt.userId = ?
             ORDER BY kt.createdAt DESC LIMIT 15`,
          )
          .all<KenoTicketRow & { roundDrawnNumbers: string; roundStatus: string }>(tpl.id, userId)
      : [];

    const freq = new Array<number>(KENO_TOTAL_NUMBERS + 1).fill(0);
    for (const r of recentSettled) {
      const nums = JSON.parse(r.drawnNumbers) as number[];
      for (const n of nums) if (n >= 1 && n <= KENO_TOTAL_NUMBERS) freq[n]++;
    }
    const rankedNums = Array.from({ length: KENO_TOTAL_NUMBERS }, (_, idx) => ({ num: idx + 1, count: freq[idx + 1] }));
    const hotNumbers = [...rankedNums].sort((a, b) => b.count - a.count || a.num - b.num).slice(0, 10).map((x) => x.num);
    const coldNumbers = [...rankedNums].sort((a, b) => a.count - b.count || a.num - b.num).slice(0, 10).map((x) => x.num);

    rooms.push({
      template: {
        id: tpl.id,
        name: tpl.name,
        minBet: tpl.minBet,
        maxBet: tpl.maxBet,
        drawIntervalSec: tpl.drawIntervalSec,
      },
      round: {
        id: openRound.id,
        status: openRound.status,
        drawsAt: openRound.drawsAt,
        serverSeedHash: openRound.serverSeedHash,
        ticketsCount: Number(openTicketsCount.cnt),
      },
      hotNumbers,
      coldNumbers,
      lastSettled: recentSettled[0]
        ? {
            id: recentSettled[0].id,
            drawnNumbers: JSON.parse(recentSettled[0].drawnNumbers) as number[],
            drawSequence: recentSettled[0].serverSeed
              ? deriveKenoDrawSequence(recentSettled[0].serverSeed, recentSettled[0].id)
              : (JSON.parse(recentSettled[0].drawnNumbers) as number[]),
            serverSeedHash: recentSettled[0].serverSeedHash,
            serverSeed: recentSettled[0].serverSeed,
            settledAt: recentSettled[0].settledAt,
          }
        : null,
      recentDraws: recentSettled.map((r) => ({
        id: r.id,
        drawnNumbers: JSON.parse(r.drawnNumbers) as number[],
        settledAt: r.settledAt,
      })),
      myTickets: myTickets.map((t) => ({
        id: t.id,
        roundId: t.roundId,
        mode: t.mode,
        betAmount: Number(t.betAmount),
        picks: JSON.parse(t.picks) as number[],
        drawnNumbers: t.roundStatus === "settled" ? (JSON.parse(t.roundDrawnNumbers) as number[]) : [],
        matchesCount: t.matchesCount,
        multiplier: Number((Number(t.multiplierBps) / 10000).toFixed(2)),
        payoutAmount: Number(t.payoutAmount),
        status: t.status,
        createdAt: t.createdAt,
      })),
    });
  }

  return {
    config: cfg,
    paytables: getAllKenoPaytables(cfg.targetRtpBps),
    rooms,
  };
}

export async function placeTicket(params: {
  roundId: string;
  userId: string | null;
  mode: KenoMode;
  betAmount: number;
  picks: number[];
  idempotencyKey?: string;
}) {
  const cfg = await getKenoConfig();
  if (!cfg.enabled) throw new ApiError(403, "GAME_PAUSED", "Keno is temporarily paused by administrator");
  if (params.mode === "demo" && !cfg.allowDemo) throw new ApiError(403, "MODE_DISABLED", "Keno Demo play is disabled");
  if (params.mode === "real" && !cfg.allowReal) throw new ApiError(403, "MODE_DISABLED", "Keno Real ETB play is disabled");
  if (params.mode === "real" && !params.userId) throw new ApiError(401, "AUTH_REQUIRED", "Sign in to play Keno with real ETB");

  assertSantim(params.betAmount, "betAmount");
  const uniquePicks = Array.from(new Set(params.picks.map((n) => Math.trunc(n)))).sort((a, b) => a - b);
  if (uniquePicks.length < 1 || uniquePicks.length > KENO_MAX_PICKS) {
    throw new ApiError(400, "INVALID_PICKS", `Pick between 1 and ${KENO_MAX_PICKS} numbers`);
  }
  for (const n of uniquePicks) {
    if (!Number.isInteger(n) || n < 1 || n > KENO_TOTAL_NUMBERS) {
      throw new ApiError(400, "INVALID_NUMBER", `Numbers must be between 1 and ${KENO_TOTAL_NUMBERS}`);
    }
  }

  return tx(async (conn) => {
    const round = await conn.prepare(forUpdate("SELECT * FROM KenoRound WHERE id = ?")).get<KenoRoundRow>(params.roundId);
    if (!round) throw new ApiError(404, "ROUND_NOT_FOUND", "Keno round not found");
    if (round.status !== "open") throw new ApiError(400, "ROUND_CLOSED", "This Keno draw is already settled");

    const tpl = (await conn
      .prepare("SELECT * FROM KenoRoomTemplate WHERE id = ?")
      .get<KenoTemplateRow>(round.templateId))!;
    if (!tpl.isActive) throw new ApiError(403, "ROOM_PAUSED", "This Keno room is paused");
    if (params.betAmount < tpl.minBet || params.betAmount > tpl.maxBet) {
      throw new ApiError(
        400,
        "INVALID_BET",
        `Bet for ${tpl.name} must be between ${(tpl.minBet / 100).toFixed(0)} and ${(tpl.maxBet / 100).toFixed(0)} ETB`,
      );
    }

    const ticketId = newId();
    const idemp = params.idempotencyKey || `keno-bet-${ticketId}`;
    let balanceAfter: number | undefined;

    if (params.mode === "real" && params.userId) {
      const w = await conn
        .prepare(forUpdate("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?"))
        .get<{ balance: number; lockedBalance: number }>(params.userId);
      if (!w || w.balance - w.lockedBalance < params.betAmount) {
        throw new ApiError(400, "INSUFFICIENT_BALANCE", "Insufficient spendable ETB balance");
      }
      await postTransaction({
        type: "KENO_BET",
        referenceType: "keno",
        referenceId: round.id,
        idempotencyKey: idemp,
        entries: [
          { accountCode: userAccountCode(params.userId), direction: "DEBIT", amount: params.betAmount },
          { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount: params.betAmount },
        ],
      });
      const updatedW = (await conn
        .prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?")
        .get<{ balance: number; lockedBalance: number }>(params.userId))!;
      balanceAfter = updatedW.balance - updatedW.lockedBalance;
    } else if (params.userId) {
      const bal = await ensureDemoBalance(conn, params.userId);
      if (bal < params.betAmount) {
        throw new ApiError(400, "INSUFFICIENT_DEMO_BALANCE", "Insufficient demo balance — tap Reset Demo");
      }
      await conn
        .prepare("UPDATE DemoBalance SET balance = balance - ?, updatedAt = ? WHERE userId = ?")
        .run(params.betAmount, nowIso(), params.userId);
      const updated = (await conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(params.userId))!;
      balanceAfter = updated.balance;
    }

    await conn
      .prepare(
        `INSERT INTO KenoTicket (id, roundId, userId, mode, betAmount, picks, status, idempotencyKey)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .run(ticketId, round.id, params.userId, params.mode, params.betAmount, JSON.stringify(uniquePicks), idemp);

    return {
      ticketId,
      roundId: round.id,
      templateId: round.templateId,
      mode: params.mode,
      betAmount: params.betAmount,
      picks: uniquePicks,
      status: "pending" as const,
      ...(balanceAfter !== undefined ? { balanceAfter } : {}),
    };
  });
}

export async function settleRound(roundId: string) {
  const cfg = await getKenoConfig();
  return tx(async (conn) => {
    const round = await conn.prepare(forUpdate("SELECT * FROM KenoRound WHERE id = ?")).get<KenoRoundRow>(roundId);
    if (!round || round.status === "settled") return null;

    const seed = round.serverSeed || randomToken(24);
    const drawn = deriveKenoDraw(seed, round.id);
    const drawnSet = new Set(drawn);

    const tickets = await conn
      .prepare("SELECT * FROM KenoTicket WHERE roundId = ? AND status = 'pending'")
      .all<KenoTicketRow>(round.id);

    const settledAt = nowIso();
    let totalWageredReal = 0;
    let totalPaidReal = 0;

    for (const ticket of tickets) {
      const picks = JSON.parse(ticket.picks) as number[];
      const matches = picks.filter((p) => drawnSet.has(p)).length;
      const paytable = getKenoPaytable(picks.length, cfg.targetRtpBps);
      const mult = paytable[matches] ?? 0;
      const multBps = Math.round(mult * 10000);
      const payout = mult > 0 ? Math.floor((Number(ticket.betAmount) * multBps) / 10000) : 0;

      if (ticket.mode === "real") totalWageredReal += Number(ticket.betAmount);

      if (payout > 0) {
        if (ticket.mode === "real" && ticket.userId) {
          totalPaidReal += payout;
          await postTransaction({
            type: "KENO_WIN",
            referenceType: "keno",
            referenceId: round.id,
            idempotencyKey: `keno-win-${ticket.id}`,
            entries: [
              { accountCode: HOUSE_REVENUE, direction: "DEBIT", amount: payout },
              { accountCode: userAccountCode(ticket.userId), direction: "CREDIT", amount: payout },
            ],
          });
        } else if (ticket.userId) {
          await ensureDemoBalance(conn, ticket.userId);
          await conn
            .prepare("UPDATE DemoBalance SET balance = balance + ?, updatedAt = ? WHERE userId = ?")
            .run(payout, nowIso(), ticket.userId);
        }
      }

      await conn
        .prepare(
          `UPDATE KenoTicket
           SET matchesCount = ?, multiplierBps = ?, payoutAmount = ?, status = ?, settledAt = ?
           WHERE id = ?`,
        )
        .run(matches, multBps, payout, payout > 0 ? "won" : "lost", settledAt, ticket.id);
    }

    await conn
      .prepare("UPDATE KenoRound SET status = 'settled', drawnNumbers = ?, settledAt = ?, updatedAt = ? WHERE id = ?")
      .run(JSON.stringify(drawn), settledAt, settledAt, round.id);

    return {
      roundId: round.id,
      templateId: round.templateId,
      drawnNumbers: drawn,
      drawSequence: deriveKenoDrawSequence(seed, round.id),
      ticketsSettled: tickets.length,
      totalWageredReal,
      totalPaidReal,
      serverSeedHash: round.serverSeedHash,
      serverSeed: seed,
      settledAt,
    };
  });
}

export async function playInstantDraw(params: {
  templateId?: string;
  userId: string | null;
  mode: KenoMode;
  betAmount: number;
  picks: number[];
  idempotencyKey?: string;
}) {
  const cfg = await getKenoConfig();
  if (!cfg.enabled) throw new ApiError(403, "GAME_PAUSED", "Keno is temporarily paused by administrator");
  if (params.mode === "demo" && !cfg.allowDemo) throw new ApiError(403, "MODE_DISABLED", "Keno Demo play is disabled");
  if (params.mode === "real" && !cfg.allowReal) throw new ApiError(403, "MODE_DISABLED", "Keno Real ETB play is disabled");
  if (params.mode === "real" && !params.userId) throw new ApiError(401, "AUTH_REQUIRED", "Sign in to play Keno with real ETB");

  assertSantim(params.betAmount, "betAmount");
  const uniquePicks = Array.from(new Set(params.picks.map((n) => Math.trunc(n)))).sort((a, b) => a - b);
  if (uniquePicks.length < 1 || uniquePicks.length > KENO_MAX_PICKS) {
    throw new ApiError(400, "INVALID_PICKS", `Pick between 1 and ${KENO_MAX_PICKS} numbers`);
  }
  for (const n of uniquePicks) {
    if (!Number.isInteger(n) || n < 1 || n > KENO_TOTAL_NUMBERS) {
      throw new ApiError(400, "INVALID_NUMBER", `Numbers must be between 1 and ${KENO_TOTAL_NUMBERS}`);
    }
  }

  return tx(async (conn) => {
    const tpl = params.templateId
      ? await conn.prepare("SELECT * FROM KenoRoomTemplate WHERE id = ?").get<KenoTemplateRow>(params.templateId)
      : await conn.prepare("SELECT * FROM KenoRoomTemplate WHERE isActive = 1 ORDER BY minBet ASC LIMIT 1").get<KenoTemplateRow>();
    if (!tpl) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Keno room not found");
    if (params.betAmount < tpl.minBet || params.betAmount > tpl.maxBet) {
      throw new ApiError(
        400,
        "INVALID_BET",
        `Bet for ${tpl.name} must be between ${(tpl.minBet / 100).toFixed(0)} and ${(tpl.maxBet / 100).toFixed(0)} ETB`,
      );
    }

    const roundId = newId();
    const ticketId = newId();
    const serverSeed = randomToken(24);
    const serverSeedHash = sha256Hex(serverSeed);
    const drawSequence = deriveKenoDrawSequence(serverSeed, roundId);
    const drawnNumbers = [...drawSequence].sort((a, b) => a - b);
    const drawnSet = new Set(drawnNumbers);
    const matchedNumbers = uniquePicks.filter((p) => drawnSet.has(p));
    const paytable = getKenoPaytable(uniquePicks.length, cfg.targetRtpBps);
    const mult = paytable[matchedNumbers.length] ?? 0;
    const multBps = Math.round(mult * 10000);
    const payout = mult > 0 ? Math.floor((params.betAmount * multBps) / 10000) : 0;
    const idemp = params.idempotencyKey || `keno-inst-${ticketId}`;
    const settledAt = nowIso();
    let balanceAfter: number | undefined;

    if (params.mode === "real" && params.userId) {
      const w = await conn
        .prepare(forUpdate("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?"))
        .get<{ balance: number; lockedBalance: number }>(params.userId);
      if (!w || w.balance - w.lockedBalance < params.betAmount) {
        throw new ApiError(400, "INSUFFICIENT_BALANCE", "Insufficient spendable ETB balance");
      }
      await postTransaction({
        type: "KENO_BET",
        referenceType: "keno",
        referenceId: roundId,
        idempotencyKey: `${idemp}-bet`,
        entries: [
          { accountCode: userAccountCode(params.userId), direction: "DEBIT", amount: params.betAmount },
          { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount: params.betAmount },
        ],
      });
      if (payout > 0) {
        await postTransaction({
          type: "KENO_WIN",
          referenceType: "keno",
          referenceId: roundId,
          idempotencyKey: `${idemp}-win`,
          entries: [
            { accountCode: HOUSE_REVENUE, direction: "DEBIT", amount: payout },
            { accountCode: userAccountCode(params.userId), direction: "CREDIT", amount: payout },
          ],
        });
      }
      const updatedW = (await conn
        .prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?")
        .get<{ balance: number; lockedBalance: number }>(params.userId))!;
      balanceAfter = updatedW.balance - updatedW.lockedBalance;
    } else if (params.userId) {
      const bal = await ensureDemoBalance(conn, params.userId);
      if (bal < params.betAmount) {
        throw new ApiError(400, "INSUFFICIENT_DEMO_BALANCE", "Insufficient demo balance — tap Reset Demo");
      }
      await conn
        .prepare("UPDATE DemoBalance SET balance = balance - ? + ?, updatedAt = ? WHERE userId = ?")
        .run(params.betAmount, payout, settledAt, params.userId);
      const updated = (await conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(params.userId))!;
      balanceAfter = updated.balance;
    }

    await conn
      .prepare(
        `INSERT INTO KenoRound (id, templateId, status, serverSeedHash, serverSeed, drawnNumbers, drawsAt, settledAt)
         VALUES (?, ?, 'settled', ?, ?, ?, ?, ?)`,
      )
      .run(roundId, tpl.id, serverSeedHash, serverSeed, JSON.stringify(drawnNumbers), settledAt, settledAt);

    await conn
      .prepare(
        `INSERT INTO KenoTicket
         (id, roundId, userId, mode, betAmount, picks, matchesCount, multiplierBps, payoutAmount, status, idempotencyKey, settledAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ticketId,
        roundId,
        params.userId,
        params.mode,
        params.betAmount,
        JSON.stringify(uniquePicks),
        matchedNumbers.length,
        multBps,
        payout,
        payout > 0 ? "won" : "lost",
        idemp,
        settledAt,
      );

    return {
      ticketId,
      roundId,
      templateId: tpl.id,
      mode: params.mode,
      betAmount: params.betAmount,
      picks: uniquePicks,
      drawnNumbers,
      drawSequence,
      matchedNumbers,
      matchesCount: matchedNumbers.length,
      multiplier: mult,
      payoutAmount: payout,
      status: payout > 0 ? ("won" as const) : ("lost" as const),
      serverSeedHash,
      serverSeed,
      settledAt,
      ...(balanceAfter !== undefined ? { balanceAfter } : {}),
    };
  });
}

export async function tickKeno(emitKeno: (templateId: string, event: string, payload: unknown) => void) {
  await ensureKenoRounds();
  const openRounds = await db()
    .prepare("SELECT * FROM KenoRound WHERE status = 'open'")
    .all<KenoRoundRow>();

  const now = Date.now();
  for (const r of openRounds) {
    if (now >= new Date(r.drawsAt).getTime()) {
      const settled = await settleRound(r.id);
      if (settled) {
        emitKeno(r.templateId, "keno:settled", settled);
        const nextRound = await createKenoRound(r.templateId);
        emitKeno(r.templateId, "keno:round_created", {
          roundId: nextRound.id,
          templateId: r.templateId,
          drawsAt: nextRound.drawsAt,
          serverSeedHash: nextRound.serverSeedHash,
        });
      }
    }
  }
}
