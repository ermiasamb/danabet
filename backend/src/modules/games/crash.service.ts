import { db, forUpdate, newId, nowIso, tx, type DbConn } from "../../db";
import { ApiError } from "../../utils/http";
import { hmacSha256, randomToken, sha256Hex } from "../../utils/crypto";
import { assertSantim } from "../../utils/money";
import { HOUSE_REVENUE, postTransaction, userAccountCode } from "../wallet/ledger.service";
import { getSetting } from "../settings/settings.service";

export type CrashMode = "demo" | "real";

export interface CrashConfig {
  enabled: boolean;
  targetRtpBps: number;
  maxMultiplierBps: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
  rngAlgorithm: string;
}

export interface CrashTemplateRow {
  id: string;
  name: string;
  minBet: number;
  maxBet: number;
  bettingWindowSec: number;
  maxMultiplierBps: number;
  isActive: number;
}

export interface CrashRoundRow {
  id: string;
  templateId: string;
  status: "betting" | "flying" | "crashed";
  serverSeedHash: string;
  serverSeed: string | null;
  crashPointBps: number;
  currentMultiplierBps: number;
  bettingEndsAt: string;
  startedAt: string | null;
  crashedAt: string | null;
  createdAt: string;
}

export interface CrashBetRow {
  id: string;
  roundId: string;
  userId: string | null;
  mode: CrashMode;
  betAmount: number;
  autoCashoutBps: number | null;
  cashoutMultiplierBps: number | null;
  payoutAmount: number;
  status: "active" | "cashed_out" | "lost";
  createdAt: string;
  settledAt: string | null;
}

export async function getCrashConfig(): Promise<CrashConfig> {
  const [enabled, targetRtpBps, maxMultiplierBps, allowDemo, allowReal, rulesText] = await Promise.all([
    getSetting<boolean>("crash.enabled"),
    getSetting<number>("crash.target_rtp_bps"),
    getSetting<number>("crash.max_multiplier_bps"),
    getSetting<boolean>("crash.allow_demo"),
    getSetting<boolean>("crash.allow_real"),
    getSetting<string>("crash.rules_text"),
  ]);
  return {
    enabled: Boolean(enabled ?? true),
    targetRtpBps: Math.min(9900, Math.max(8000, Number(targetRtpBps ?? 9600))),
    maxMultiplierBps: Math.max(20000, Number(maxMultiplierBps ?? 1000000)),
    allowDemo: Boolean(allowDemo ?? true),
    allowReal: Boolean(allowReal ?? true),
    rulesText:
      rulesText ||
      "Place your bet during the countdown before Addis Jet takes off. Cash out anytime before crash to lock your multiplier!",
    rngAlgorithm: "Node.js CSPRNG + HMAC-SHA256 Exponential Crash Point",
  };
}

export function deriveCrashPointBps(serverSeed: string, roundId: string, targetRtpBps: number, maxMultiplierBps: number): number {
  const hex = hmacSha256(serverSeed, `${roundId}:crash`).slice(0, 13); // 52 bits
  const r = parseInt(hex, 16) / 0x10000000000000; // [0, 1)
  const rtp = Math.min(0.99, Math.max(0.8, targetRtpBps / 10000));
  // With probability (1 - rtp) crash immediately at 1.00x; otherwise exponential curve scaled to exact RTP
  if (r < 1 - rtp) return 10000;
  const rawMult = rtp / Math.max(1e-9, 1 - r);
  const bps = Math.floor(rawMult * 100) * 100; // 2 decimal precision in bps (e.g. 1.23x = 12300)
  return Math.min(maxMultiplierBps, Math.max(10100, bps));
}

export function computeElapsedMultiplierBps(startedAtIso: string, maxMultiplierBps: number, nowMs = Date.now()): number {
  const elapsedSec = Math.max(0, (nowMs - new Date(startedAtIso).getTime()) / 1000);
  // Crisp Aviator/JetX-grade exponential ascent: 1.00x at 0s, ~2.00x at 6.0s, ~5.00x at 14.0s
  const mult = Math.exp(0.115 * elapsedSec);
  const bps = Math.floor(mult * 100) * 100;
  return Math.min(maxMultiplierBps, Math.max(10000, bps));
}

async function ensureDemoBalance(conn: DbConn, userId: string): Promise<number> {
  const existing = await conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(userId);
  if (existing) return Number(existing.balance);
  await conn.prepare("INSERT OR IGNORE INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), userId);
  return 100000;
}

export async function createCrashRound(templateId: string, cfg?: CrashConfig): Promise<CrashRoundRow> {
  const tpl = await db().prepare("SELECT * FROM CrashRoomTemplate WHERE id = ?").get<CrashTemplateRow>(templateId);
  if (!tpl) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Crash room not found");

  const existing = await db()
    .prepare("SELECT * FROM CrashRound WHERE templateId = ? AND status IN ('betting', 'flying') ORDER BY createdAt DESC LIMIT 1")
    .get<CrashRoundRow>(templateId);
  if (existing) return existing;

  const activeCfg = cfg ?? (await getCrashConfig());
  const id = newId();
  const serverSeed = randomToken(24);
  const serverSeedHash = sha256Hex(serverSeed);
  const maxBps = Math.min(activeCfg.maxMultiplierBps, tpl.maxMultiplierBps);
  const crashPointBps = deriveCrashPointBps(serverSeed, id, activeCfg.targetRtpBps, maxBps);
  const bettingEndsAt = new Date(Date.now() + tpl.bettingWindowSec * 1000).toISOString();

  await db()
    .prepare(
      `INSERT INTO CrashRound
       (id, templateId, status, serverSeedHash, serverSeed, crashPointBps, currentMultiplierBps, bettingEndsAt)
       VALUES (?, ?, 'betting', ?, ?, ?, 10000, ?)`,
    )
    .run(id, templateId, serverSeedHash, serverSeed, crashPointBps, bettingEndsAt);

  return (await db().prepare("SELECT * FROM CrashRound WHERE id = ?").get<CrashRoundRow>(id))!;
}

export async function ensureCrashRounds() {
  const cfg = await getCrashConfig();
  const templates = await db()
    .prepare("SELECT * FROM CrashRoomTemplate WHERE isActive = 1 ORDER BY minBet ASC")
    .all<CrashTemplateRow>();
  for (const t of templates) {
    await createCrashRound(t.id, cfg);
  }
}

export async function getRoomsOverview(userId: string | null) {
  await ensureCrashRounds();
  const cfg = await getCrashConfig();
  const templates = await db()
    .prepare("SELECT * FROM CrashRoomTemplate WHERE isActive = 1 ORDER BY minBet ASC")
    .all<CrashTemplateRow>();

  const rooms = [];
  for (const tpl of templates) {
    const activeRound =
      (await db()
        .prepare("SELECT * FROM CrashRound WHERE templateId = ? AND status IN ('betting', 'flying') ORDER BY createdAt DESC LIMIT 1")
        .get<CrashRoundRow>(tpl.id)) ?? (await createCrashRound(tpl.id, cfg));

    const activeBets = await db()
      .prepare(
        `SELECT cb.id, cb.userId, cb.mode, cb.betAmount, cb.autoCashoutBps, cb.cashoutMultiplierBps, cb.payoutAmount, cb.status, cb.createdAt,
                u.phone AS userPhone
         FROM CrashBet cb LEFT JOIN User u ON u.id = cb.userId
         WHERE cb.roundId = ? ORDER BY cb.betAmount DESC LIMIT 40`,
      )
      .all<{
        id: string;
        userId: string | null;
        mode: CrashMode;
        betAmount: number;
        autoCashoutBps: number | null;
        cashoutMultiplierBps: number | null;
        payoutAmount: number;
        status: string;
        createdAt: string;
        userPhone: string | null;
      }>(activeRound.id);

    const history = await db()
      .prepare(
        `SELECT id, crashPointBps, serverSeedHash, serverSeed, crashedAt
         FROM CrashRound WHERE templateId = ? AND status = 'crashed'
         ORDER BY crashedAt DESC LIMIT 15`,
      )
      .all<{ id: string; crashPointBps: number; serverSeedHash: string; serverSeed: string | null; crashedAt: string | null }>(
        tpl.id,
      );

    rooms.push({
      template: {
        id: tpl.id,
        name: tpl.name,
        minBet: tpl.minBet,
        maxBet: tpl.maxBet,
        bettingWindowSec: tpl.bettingWindowSec,
        maxMultiplier: Number((tpl.maxMultiplierBps / 10000).toFixed(2)),
      },
      round: {
        id: activeRound.id,
        status: activeRound.status,
        currentMultiplier: Number((activeRound.currentMultiplierBps / 10000).toFixed(2)),
        currentMultiplierBps: activeRound.currentMultiplierBps,
        bettingEndsAt: activeRound.bettingEndsAt,
        startedAt: activeRound.startedAt,
        serverSeedHash: activeRound.serverSeedHash,
        bets: activeBets.map((b) => ({
          id: b.id,
          isMine: Boolean(userId && b.userId === userId),
          playerLabel: b.userPhone ? `***${b.userPhone.slice(-4)}` : "Guest",
          mode: b.mode,
          betAmount: Number(b.betAmount),
          autoCashout: b.autoCashoutBps ? Number((b.autoCashoutBps / 10000).toFixed(2)) : null,
          cashoutMultiplier: b.cashoutMultiplierBps ? Number((b.cashoutMultiplierBps / 10000).toFixed(2)) : null,
          payoutAmount: Number(b.payoutAmount),
          status: b.status,
        })),
      },
      history: history.map((h) => ({
        id: h.id,
        crashPoint: Number((h.crashPointBps / 10000).toFixed(2)),
        crashPointBps: h.crashPointBps,
        serverSeedHash: h.serverSeedHash,
        serverSeed: h.serverSeed,
        crashedAt: h.crashedAt,
      })),
    });
  }

  const myBets = userId
    ? await db()
        .prepare(
          `SELECT cb.id, cb.roundId, cb.mode, cb.betAmount, cb.cashoutMultiplierBps, cb.payoutAmount, cb.status, cb.createdAt,
                  cr.crashPointBps, tpl.name AS roomName
           FROM CrashBet cb
           JOIN CrashRound cr ON cr.id = cb.roundId
           JOIN CrashRoomTemplate tpl ON tpl.id = cr.templateId
           WHERE cb.userId = ? ORDER BY cb.createdAt DESC LIMIT 25`,
        )
        .all<Record<string, unknown>>(userId)
    : [];

  return { config: cfg, serverNow: nowIso(), rooms, myBets };
}

export async function placeBet(params: {
  roundId: string;
  userId: string | null;
  mode: CrashMode;
  betAmount: number;
  autoCashout?: number | null;
  idempotencyKey?: string;
}) {
  const cfg = await getCrashConfig();
  if (!cfg.enabled) throw new ApiError(403, "GAME_PAUSED", "Crash (Addis Jet) is temporarily paused");
  if (params.mode === "demo" && !cfg.allowDemo) throw new ApiError(403, "MODE_DISABLED", "Crash Demo play is disabled");
  if (params.mode === "real" && !cfg.allowReal) throw new ApiError(403, "MODE_DISABLED", "Crash Real ETB play is disabled");
  if (params.mode === "real" && !params.userId) throw new ApiError(401, "AUTH_REQUIRED", "Sign in to bet with real ETB");

  assertSantim(params.betAmount, "betAmount");
  const autoCashoutBps =
    params.autoCashout && params.autoCashout >= 1.01
      ? Math.min(cfg.maxMultiplierBps, Math.round(params.autoCashout * 10000))
      : null;

  return tx(async (conn) => {
    const round = await conn.prepare(forUpdate("SELECT * FROM CrashRound WHERE id = ?")).get<CrashRoundRow>(params.roundId);
    if (!round) throw new ApiError(404, "ROUND_NOT_FOUND", "Crash round not found");
    if (round.status !== "betting") {
      throw new ApiError(400, "BETTING_CLOSED", "Round is already flying or crashed — wait for next takeoff");
    }

    const tpl = (await conn
      .prepare("SELECT * FROM CrashRoomTemplate WHERE id = ?")
      .get<CrashTemplateRow>(round.templateId))!;
    if (!tpl.isActive) throw new ApiError(403, "ROOM_PAUSED", "This Crash room is paused");
    if (params.betAmount < tpl.minBet || params.betAmount > tpl.maxBet) {
      throw new ApiError(
        400,
        "INVALID_BET",
        `Bet for ${tpl.name} must be between ${(tpl.minBet / 100).toFixed(0)} and ${(tpl.maxBet / 100).toFixed(0)} ETB`,
      );
    }

    if (params.userId) {
      const existingCount = await conn
        .prepare("SELECT COUNT(*) AS cnt FROM CrashBet WHERE roundId = ? AND userId = ? AND status = 'active'")
        .get<{ cnt: number }>(round.id, params.userId);
      if (Number(existingCount?.cnt ?? 0) >= 2) {
        throw new ApiError(409, "BET_ALREADY_PLACED", "Maximum 2 active bets per round");
      }
    }

    const betId = newId();
    const idemp = params.idempotencyKey || `crash-bet-${betId}`;
    let balanceAfter: number | undefined;

    if (params.mode === "real" && params.userId) {
      const w = await conn
        .prepare(forUpdate("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?"))
        .get<{ balance: number; lockedBalance: number }>(params.userId);
      if (!w || w.balance - w.lockedBalance < params.betAmount) {
        throw new ApiError(400, "INSUFFICIENT_BALANCE", "Insufficient spendable ETB balance");
      }
      await postTransaction({
        type: "CRASH_BET",
        referenceType: "crash",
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
      const updatedD = (await conn
        .prepare("SELECT balance FROM DemoBalance WHERE userId = ?")
        .get<{ balance: number }>(params.userId))!;
      balanceAfter = updatedD.balance;
    }

    await conn
      .prepare(
        `INSERT INTO CrashBet (id, roundId, userId, mode, betAmount, autoCashoutBps, status, idempotencyKey)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
      )
      .run(betId, round.id, params.userId, params.mode, params.betAmount, autoCashoutBps, idemp);

    let playerLabel = "Guest";
    if (params.userId) {
      const u = await conn.prepare("SELECT phone FROM User WHERE id = ?").get<{ phone: string }>(params.userId);
      if (u?.phone) {
        const d = u.phone.replace(/\D/g, "");
        playerLabel = d.length >= 4 ? `${d.slice(-4, -3)}***${d.slice(-2)}` : `***${u.phone.slice(-2)}`;
      }
    }

    return {
      betId,
      roundId: round.id,
      templateId: round.templateId,
      playerLabel,
      mode: params.mode,
      betAmount: params.betAmount,
      autoCashout: autoCashoutBps ? Number((autoCashoutBps / 10000).toFixed(2)) : null,
      status: "active" as const,
      ...(balanceAfter !== undefined ? { balanceAfter } : {}),
    };
  });
}

async function settleBetCashoutInTx(conn: DbConn, bet: CrashBetRow, cashoutBps: number) {
  const payout = Math.floor((Number(bet.betAmount) * cashoutBps) / 10000);
  let balanceAfter: number | undefined;

  if (bet.mode === "real" && bet.userId) {
    await postTransaction({
      type: "CRASH_WIN",
      referenceType: "crash",
      referenceId: bet.roundId,
      idempotencyKey: `crash-win-${bet.id}`,
      entries: [
        { accountCode: HOUSE_REVENUE, direction: "DEBIT", amount: payout },
        { accountCode: userAccountCode(bet.userId), direction: "CREDIT", amount: payout },
      ],
    });
    const w = (await conn
      .prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?")
      .get<{ balance: number; lockedBalance: number }>(bet.userId))!;
    balanceAfter = w.balance - w.lockedBalance;
  } else if (bet.userId) {
    await ensureDemoBalance(conn, bet.userId);
    await conn
      .prepare("UPDATE DemoBalance SET balance = balance + ?, updatedAt = ? WHERE userId = ?")
      .run(payout, nowIso(), bet.userId);
    const d = (await conn
      .prepare("SELECT balance FROM DemoBalance WHERE userId = ?")
      .get<{ balance: number }>(bet.userId))!;
    balanceAfter = d.balance;
  }

  await conn
    .prepare(
      "UPDATE CrashBet SET status = 'cashed_out', cashoutMultiplierBps = ?, payoutAmount = ?, settledAt = ? WHERE id = ?",
    )
    .run(cashoutBps, payout, nowIso(), bet.id);

  let playerLabel = "Guest";
  if (bet.userId) {
    const u = await conn.prepare("SELECT phone FROM User WHERE id = ?").get<{ phone: string }>(bet.userId);
    if (u?.phone) {
      const d = u.phone.replace(/\D/g, "");
      playerLabel = d.length >= 4 ? `${d.slice(-4, -3)}***${d.slice(-2)}` : `***${u.phone.slice(-2)}`;
    }
  }

  return {
    betId: bet.id,
    roundId: bet.roundId,
    userId: bet.userId,
    playerLabel,
    mode: bet.mode,
    status: "cashed_out" as const,
    cashoutMultiplier: Number((cashoutBps / 10000).toFixed(2)),
    payoutAmount: payout,
    ...(balanceAfter !== undefined ? { balanceAfter } : {}),
  };
}

export async function cashoutBet(betId: string, userId: string | null, expectedRoundId?: string) {
  const arrivalNowMs = Date.now();
  return tx(async (conn) => {
    const bet = await conn.prepare(forUpdate("SELECT * FROM CrashBet WHERE id = ?")).get<CrashBetRow>(betId);
    if (!bet) throw new ApiError(404, "BET_NOT_FOUND", "Crash bet not found");
    if (expectedRoundId && bet.roundId !== expectedRoundId) {
      throw new ApiError(400, "ROUND_MISMATCH", "Bet does not belong to the specified round");
    }
    if (bet.userId && bet.userId !== userId) throw new ApiError(403, "FORBIDDEN", "Not your bet");
    if (bet.status !== "active") throw new ApiError(400, "BET_ALREADY_SETTLED", "Bet is already settled");

    const round = await conn.prepare(forUpdate("SELECT * FROM CrashRound WHERE id = ?")).get<CrashRoundRow>(bet.roundId);
    if (!round) throw new ApiError(404, "ROUND_NOT_FOUND", "Round not found");
    if (round.status !== "flying") {
      throw new ApiError(400, "CANNOT_CASHOUT", round.status === "betting" ? "Wait for takeoff!" : "Jet already flew away!");
    }

    const liveBps = round.startedAt
      ? computeElapsedMultiplierBps(round.startedAt, round.crashPointBps, arrivalNowMs)
      : round.currentMultiplierBps;
    if (liveBps >= round.crashPointBps) {
      throw new ApiError(400, "ALREADY_CRASHED", "Jet flew away right before your cashout!");
    }

    return settleBetCashoutInTx(conn, bet, liveBps);
  });
}

export async function getCrashLeaderboard(filter: "top_wins" | "top_x" | "daily" = "top_wins") {
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const whereDaily = filter === "daily" ? "AND cb.settledAt >= ?" : "";
  const orderClause =
    filter === "top_x"
      ? "ORDER BY cb.cashoutMultiplierBps DESC, cb.payoutAmount DESC"
      : "ORDER BY cb.payoutAmount DESC, cb.cashoutMultiplierBps DESC";

  const rows = await db()
    .prepare(
      `SELECT cb.id, cb.mode, cb.betAmount, cb.cashoutMultiplierBps, cb.payoutAmount, cb.settledAt,
              cr.crashPointBps, tpl.name AS roomName, u.phone AS userPhone
       FROM CrashBet cb
       JOIN CrashRound cr ON cr.id = cb.roundId
       JOIN CrashRoomTemplate tpl ON tpl.id = cr.templateId
       LEFT JOIN User u ON u.id = cb.userId
       WHERE cb.status = 'cashed_out' AND cb.payoutAmount > 0 ${whereDaily}
       ${orderClause}
       LIMIT 20`,
    )
    .all<{
      id: string;
      mode: CrashMode;
      betAmount: number;
      cashoutMultiplierBps: number;
      payoutAmount: number;
      settledAt: string;
      crashPointBps: number;
      roomName: string;
      userPhone: string | null;
    }>(...(filter === "daily" ? [sinceIso] : []));

  return {
    filter,
    items: rows.map((r) => {
      const d = r.userPhone ? r.userPhone.replace(/\D/g, "") : "";
      const playerLabel = d.length >= 4 ? `${d.slice(-4, -3)}***${d.slice(-2)}` : "Guest";
      return {
        id: r.id,
        playerLabel,
        mode: r.mode,
        roomName: r.roomName,
        betAmount: Number(r.betAmount),
        cashoutMultiplier: Number((r.cashoutMultiplierBps / 10000).toFixed(2)),
        payoutAmount: Number(r.payoutAmount),
        crashPoint: Number((r.crashPointBps / 10000).toFixed(2)),
        settledAt: r.settledAt,
      };
    }),
  };
}

export async function tickCrash(emitCrash: (templateId: string, event: string, payload: unknown) => void) {
  await ensureCrashRounds();
  const cfg = await getCrashConfig();
  const activeRounds = await db()
    .prepare("SELECT * FROM CrashRound WHERE status IN ('betting', 'flying')")
    .all<CrashRoundRow>();

  const now = Date.now();
  for (const r of activeRounds) {
    if (r.status === "betting") {
      const endsMs = new Date(r.bettingEndsAt).getTime();
      if (now >= endsMs) {
        const startedAt = nowIso();
        await db()
          .prepare("UPDATE CrashRound SET status = 'flying', startedAt = ?, currentMultiplierBps = 10000, updatedAt = ? WHERE id = ?")
          .run(startedAt, startedAt, r.id);
        emitCrash(r.templateId, "crash:started", {
          roundId: r.id,
          templateId: r.templateId,
          startedAt,
          serverNow: startedAt,
        });
        // Handle instant 1.00x crash cleanly
        if (r.crashPointBps <= 10000) {
          await crashRoundNow(r, emitCrash, cfg);
        }
      } else {
        emitCrash(r.templateId, "crash:countdown", {
          roundId: r.id,
          templateId: r.templateId,
          remainingMs: Math.max(0, endsMs - now),
          bettingEndsAt: r.bettingEndsAt,
          serverNow: new Date(now).toISOString(),
        });
      }
      continue;
    }

    if (r.status === "flying" && r.startedAt) {
      const liveBps = computeElapsedMultiplierBps(r.startedAt, r.crashPointBps, now);

      // Process auto-cashouts up to min(liveBps, crashPointBps - 1) if liveBps < crashPointBps
      const safeThreshold = liveBps < r.crashPointBps ? liveBps : r.crashPointBps - 100;
      if (safeThreshold >= 10100) {
        const autoBets = await db()
          .prepare(
            "SELECT * FROM CrashBet WHERE roundId = ? AND status = 'active' AND autoCashoutBps IS NOT NULL AND autoCashoutBps <= ?",
          )
          .all<CrashBetRow>(r.id, safeThreshold);
        for (const ab of autoBets) {
          const res = await tx(async (conn) => {
            const locked = await conn.prepare(forUpdate("SELECT * FROM CrashBet WHERE id = ?")).get<CrashBetRow>(ab.id);
            if (!locked || locked.status !== "active" || !locked.autoCashoutBps) return null;
            return settleBetCashoutInTx(conn, locked, locked.autoCashoutBps);
          });
          if (res) {
            emitCrash(r.templateId, "crash:cashed_out", { ...res, templateId: r.templateId });
          }
        }
      }

      if (liveBps >= r.crashPointBps) {
        await crashRoundNow(r, emitCrash, cfg);
      } else {
        await db()
          .prepare("UPDATE CrashRound SET currentMultiplierBps = ?, updatedAt = ? WHERE id = ?")
          .run(liveBps, nowIso(), r.id);
        emitCrash(r.templateId, "crash:tick", {
          roundId: r.id,
          templateId: r.templateId,
          multiplier: Number((liveBps / 10000).toFixed(2)),
          multiplierBps: liveBps,
          elapsedMs: Math.max(0, now - new Date(r.startedAt).getTime()),
          serverNow: new Date(now).toISOString(),
        });
      }
    }
  }
}

async function crashRoundNow(
  r: CrashRoundRow,
  emitCrash: (templateId: string, event: string, payload: unknown) => void,
  cfg: CrashConfig,
) {
  const crashedAt = nowIso();
  await tx(async (conn) => {
    const locked = await conn.prepare(forUpdate("SELECT * FROM CrashRound WHERE id = ?")).get<CrashRoundRow>(r.id);
    if (!locked || locked.status === "crashed") return;
    await conn
      .prepare(
        "UPDATE CrashRound SET status = 'crashed', currentMultiplierBps = ?, crashedAt = ?, updatedAt = ? WHERE id = ?",
      )
      .run(locked.crashPointBps, crashedAt, crashedAt, locked.id);
    await conn
      .prepare("UPDATE CrashBet SET status = 'lost', settledAt = ? WHERE roundId = ? AND status = 'active'")
      .run(crashedAt, locked.id);
  });

  emitCrash(r.templateId, "crash:crashed", {
    roundId: r.id,
    templateId: r.templateId,
    crashPoint: Number((r.crashPointBps / 10000).toFixed(2)),
    crashPointBps: r.crashPointBps,
    serverSeed: r.serverSeed,
    serverSeedHash: r.serverSeedHash,
    crashedAt,
  });

  const nextRound = await createCrashRound(r.templateId, cfg);
  emitCrash(r.templateId, "crash:round_created", {
    roundId: nextRound.id,
    templateId: r.templateId,
    bettingEndsAt: nextRound.bettingEndsAt,
    serverSeedHash: nextRound.serverSeedHash,
  });
}
