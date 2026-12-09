import { db, newId, nowIso } from "../../db";
import { config } from "../../config";
import { ApiError } from "../../utils/http";
import { hmacSha256, secureInt, timingSafeEqualHex, randomToken } from "../../utils/crypto";
import { assertSantim } from "../../utils/money";
import { postTransaction, getWallet, userAccountCode, HOUSE_REVENUE } from "../wallet/ledger.service";

export type SymbolId = "SUN" | "CROWN" | "COFFEE" | "TEFF" | "LION" | "STAR";

const REEL_STRIP: SymbolId[] = [
  ...Array<SymbolId>(2).fill("SUN"),
  ...Array<SymbolId>(4).fill("CROWN"),
  ...Array<SymbolId>(8).fill("COFFEE"),
  ...Array<SymbolId>(14).fill("TEFF"),
  ...Array<SymbolId>(16).fill("LION"),
  ...Array<SymbolId>(20).fill("STAR"),
];

export const PAYTABLE_3OAK: Record<SymbolId, number> = {
  SUN: 250,
  CROWN: 80,
  COFFEE: 25,
  TEFF: 12,
  LION: 8,
  STAR: 6,
};

export function evaluateLine(line: [SymbolId, SymbolId, SymbolId]): { multiplier: number; winType: string | null } {
  const [a, b, c] = line;
  if (a === b && b === c) {
    return { multiplier: PAYTABLE_3OAK[a], winType: `3x_${a}` };
  }
  if (a === b) {
    if (a === "SUN") return { multiplier: 10, winType: "2x_SUN" };
    if (a === "CROWN") return { multiplier: 5, winType: "2x_CROWN" };
    if (a === "COFFEE") return { multiplier: 4, winType: "2x_COFFEE" };
    if (a === "TEFF") return { multiplier: 3, winType: "2x_TEFF" };
    if (a === "LION") return { multiplier: 2, winType: "2x_LION" };
  }
  const sunCount = [a, b, c].filter((s) => s === "SUN").length;
  if (sunCount >= 1) return { multiplier: 2, winType: "SCATTER_SUN" };
  return { multiplier: 0, winType: null };
}

export function computeTheoreticalRtp(): number {
  let totalMult = 0;
  for (const a of REEL_STRIP) {
    for (const b of REEL_STRIP) {
      for (const c of REEL_STRIP) {
        totalMult += evaluateLine([a, b, c]).multiplier;
      }
    }
  }
  return totalMult / (REEL_STRIP.length ** 3);
}

export function spinSlotReels(): {
  grid: SymbolId[][];
  centerLine: [SymbolId, SymbolId, SymbolId];
  multiplier: number;
  winType: string | null;
} {
  const n = REEL_STRIP.length;
  const stops = [secureInt(0, n), secureInt(0, n), secureInt(0, n)];
  const get = (reelIdx: number, offset: number) => REEL_STRIP[(stops[reelIdx] + offset + n) % n];
  const grid: SymbolId[][] = [
    [get(0, -1), get(1, -1), get(2, -1)],
    [get(0, 0), get(1, 0), get(2, 0)],
    [get(0, 1), get(1, 1), get(2, 1)],
  ];
  const centerLine: [SymbolId, SymbolId, SymbolId] = [grid[1][0], grid[1][1], grid[1][2]];
  const { multiplier, winType } = evaluateLine(centerLine);
  return { grid, centerLine, multiplier, winType };
}

export async function getOrCreateDemoBalance(userId: string): Promise<number> {
  const existing = db().prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get(userId) as
    | { balance: number }
    | undefined;
  if (existing) return existing.balance;
  db().prepare("INSERT OR IGNORE INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), userId);
  return 100000;
}

export async function refillDemoBalance(userId: string): Promise<number> {
  db()
    .prepare(
      `INSERT INTO DemoBalance (id, userId, balance, updatedAt) VALUES (?, ?, 100000, ?)
       ON CONFLICT(userId) DO UPDATE SET balance = 100000, updatedAt = excluded.updatedAt`,
    )
    .run(newId(), userId, nowIso());
  return 100000;
}

export async function spinDemoSlot(userId: string | null, betAmount: number) {
  assertSantim(betAmount, "betAmount");
  if (betAmount < 100 || betAmount > 50000) {
    throw new ApiError(400, "INVALID_BET", "Demo bet must be between 1 ETB and 500 ETB");
  }

  let balanceBefore = 100000;
  if (userId) {
    balanceBefore = await getOrCreateDemoBalance(userId);
    if (balanceBefore < betAmount) {
      throw new ApiError(400, "DEMO_INSUFFICIENT_FUNDS", "Demo balance low — tap Reset Demo Balance");
    }
  }

  const spin = spinSlotReels();
  const winAmount = betAmount * spin.multiplier;
  const balanceAfter = balanceBefore - betAmount + winAmount;

  if (userId) {
    db().prepare("UPDATE DemoBalance SET balance = ?, updatedAt = ? WHERE userId = ?").run(balanceAfter, nowIso(), userId);
  }

  return {
    mode: "DEMO" as const,
    betAmount,
    winAmount,
    multiplier: spin.multiplier,
    winType: spin.winType,
    grid: spin.grid,
    centerLine: spin.centerLine,
    balanceAfter,
  };
}

export interface SeamlessCallbackPayload {
  action: "balance" | "bet" | "win" | "refund";
  userId: string;
  sessionToken: string;
  roundId: string;
  providerTxId: string;
  amount?: number;
}

export function signProviderPayload(body: string): string {
  return hmacSha256(config.PROVIDER_MOCK_SECRET, body);
}

export function verifyProviderSignature(rawBody: string, signatureHeader: string | undefined): boolean {
  if (!signatureHeader) return false;
  return timingSafeEqualHex(signProviderPayload(rawBody), signatureHeader);
}

export async function launchGameSession(gameSlug: string, userId: string | null, mode: "demo" | "real") {
  const game = db()
    .prepare(
      `SELECT g.*, gp.slug AS providerSlug, gp.name AS providerName, gp.adapter
       FROM Game g LEFT JOIN GameProvider gp ON gp.id = g.providerId WHERE g.slug = ?`,
    )
    .get(gameSlug) as { id: string; slug: string; name: string; isActive: number } | undefined;
  if (!game || !game.isActive) throw new ApiError(404, "GAME_NOT_FOUND", "Game not found");
  if (mode === "real" && !userId) throw new ApiError(401, "AUTH_REQUIRED", "Login required for real-money play");

  const id = newId();
  const token = randomToken(16);
  db()
    .prepare("INSERT INTO GameSession (id, gameId, userId, mode, token) VALUES (?, ?, ?, ?, ?)")
    .run(id, game.id, userId, mode, token);
  return { sessionId: id, token, game, mode };
}

export async function handleSeamlessCallback(payload: SeamlessCallbackPayload) {
  const session = db()
    .prepare("SELECT * FROM GameSession WHERE token = ?")
    .get(payload.sessionToken) as { id: string; userId: string | null; mode: string } | undefined;
  if (!session || session.userId !== payload.userId) {
    throw new ApiError(401, "INVALID_SESSION", "Invalid provider game session");
  }
  if (session.mode === "demo") {
    throw new ApiError(400, "DEMO_NO_LEDGER", "Demo sessions never hit real-money callbacks");
  }

  if (payload.action === "balance") {
    const w = await getWallet(payload.userId);
    return { balance: w.balance - w.lockedBalance, currency: w.currency };
  }

  const amount = payload.amount ?? 0;
  assertSantim(amount, "amount");

  const existingBet = db().prepare("SELECT id FROM GameBet WHERE providerTxId = ?").get(payload.providerTxId) as
    | { id: string }
    | undefined;
  if (existingBet) {
    const w = await getWallet(payload.userId);
    return { status: "ok", replayed: true, balance: w.balance - w.lockedBalance, txId: existingBet.id };
  }

  const round = db().prepare("SELECT id FROM GameRound WHERE id = ?").get(payload.roundId);
  if (!round) {
    db()
      .prepare("INSERT INTO GameRound (id, sessionId, status) VALUES (?, ?, 'active')")
      .run(payload.roundId, session.id);
  }

  const betId = newId();
  if (payload.action === "bet") {
    await postTransaction({
      type: "bet",
      idempotencyKey: `provider-bet:${payload.providerTxId}`,
      referenceType: "game_round",
      referenceId: payload.roundId,
      createdBy: payload.userId,
      entries: [
        { accountCode: userAccountCode(payload.userId), direction: "DEBIT", amount },
        { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount },
      ],
    });
    db()
      .prepare("INSERT INTO GameBet (id, userId, roundId, betAmount, providerTxId) VALUES (?, ?, ?, ?, ?)")
      .run(betId, payload.userId, payload.roundId, amount, payload.providerTxId);
  } else if (payload.action === "win") {
    if (amount > 0) {
      await postTransaction({
        type: "win",
        idempotencyKey: `provider-win:${payload.providerTxId}`,
        referenceType: "game_round",
        referenceId: payload.roundId,
        createdBy: payload.userId,
        entries: [
          { accountCode: HOUSE_REVENUE, direction: "DEBIT", amount },
          { accountCode: userAccountCode(payload.userId), direction: "CREDIT", amount },
        ],
      });
    }
    db()
      .prepare("INSERT INTO GameBet (id, userId, roundId, betAmount, winAmount, providerTxId) VALUES (?, ?, ?, 0, ?, ?)")
      .run(betId, payload.userId, payload.roundId, amount, payload.providerTxId);
    db().prepare("UPDATE GameRound SET status = 'finished' WHERE id = ?").run(payload.roundId);
  } else {
    await postTransaction({
      type: "refund",
      idempotencyKey: `provider-refund:${payload.providerTxId}`,
      referenceType: "game_round",
      referenceId: payload.roundId,
      createdBy: payload.userId,
      entries: [
        { accountCode: HOUSE_REVENUE, direction: "DEBIT", amount },
        { accountCode: userAccountCode(payload.userId), direction: "CREDIT", amount },
      ],
    });
    db()
      .prepare("INSERT INTO GameBet (id, userId, roundId, betAmount, winAmount, providerTxId) VALUES (?, ?, ?, 0, ?, ?)")
      .run(betId, payload.userId, payload.roundId, amount, payload.providerTxId);
  }

  const w = await getWallet(payload.userId);
  return { status: "ok", replayed: false, balance: w.balance - w.lockedBalance, txId: betId };
}
