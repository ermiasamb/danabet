import { db, dbDriver, newId, nowIso } from "../../db";
import { config } from "../../config";
import { ApiError } from "../../utils/http";
import { hmacSha256, secureInt, timingSafeEqualHex, randomToken } from "../../utils/crypto";
import { assertSantim } from "../../utils/money";
import { postTransaction, getWallet, userAccountCode, HOUSE_REVENUE } from "../wallet/ledger.service";
import { DEFAULT_SETTINGS } from "../settings/settings.service";

export async function getSlotConfig() {
  const readKey = async <T>(key: string): Promise<T> => {
    const row = await db().prepare("SELECT value FROM Setting WHERE `key` = ?").get<{ value: string }>(key);
    return row ? (JSON.parse(row.value) as T) : (DEFAULT_SETTINGS[key] as T);
  };
  return {
    enabled: Boolean((await readKey<boolean>("slots.enabled")) ?? true),
    targetRtpBps: Math.min(9646, Math.max(8000, Number((await readKey<number>("slots.target_rtp_bps")) ?? 9646))),
    minBetSantim: Math.max(100, Number((await readKey<number>("slots.min_bet_santim")) ?? 100)),
    maxBetSantim: Math.max(100, Number((await readKey<number>("slots.max_bet_santim")) ?? 50000)),
    nativeTheoreticalRtpBps: 9646,
    rngAlgorithm: "Node.js CSPRNG (crypto.randomInt) on 96-stop weighted reel strip",
  };
}

export type SymbolId =
  | "WHISKY"
  | "BEER"
  | "AREQE"
  | "TEJE"
  | "DRAFT"
  | "TELA"
  | "CIGARETTE"
  | "WEED";

function buildReelStrip(): SymbolId[] {
  const totalLen = 96;
  const arr: SymbolId[] = new Array<SymbolId>(totalLen).fill("TELA");
  const placeEvenly = (sym: SymbolId, count: number, offset: number) => {
    for (let i = 0; i < count; i++) {
      let idx = Math.floor((i * totalLen) / count + offset) % totalLen;
      while (arr[idx] !== "TELA") idx = (idx + 1) % totalLen;
      arr[idx] = sym;
    }
  };
  placeEvenly("WEED", 2, 0);
  placeEvenly("WHISKY", 2, 17);
  placeEvenly("CIGARETTE", 2, 9);
  placeEvenly("BEER", 4, 5);
  placeEvenly("AREQE", 8, 3);
  placeEvenly("TEJE", 15, 2);
  placeEvenly("DRAFT", 27, 1);
  return arr;
}

const REEL_STRIP: SymbolId[] = buildReelStrip();

export const PAYTABLE_3OAK: Record<Exclude<SymbolId, "WEED">, number> = {
  WHISKY: 250,
  BEER: 100,
  AREQE: 50,
  TEJE: 25,
  DRAFT: 10,
  TELA: 5,
  CIGARETTE: 250,
};

export function evaluateLine(line: [SymbolId, SymbolId, SymbolId]): { multiplier: number; winType: string | null } {
  const nonWild = line.filter((s) => s !== "CIGARETTE") as Exclude<SymbolId, "CIGARETTE">[];
  const hasWeed = line.includes("WEED");
  if (!hasWeed) {
    if (nonWild.length === 0) {
      return { multiplier: PAYTABLE_3OAK.CIGARETTE, winType: "3x_CIGARETTE" };
    }
    if (nonWild.every((s) => s === nonWild[0])) {
      const sym = nonWild[0] as Exclude<SymbolId, "WEED">;
      return { multiplier: PAYTABLE_3OAK[sym], winType: `3x_${sym}` };
    }
  }
  const [a, b] = line;
  const pairSym = a === "CIGARETTE" ? b : b === "CIGARETTE" ? a : a === b ? a : null;
  if (pairSym && pairSym !== "WEED") {
    if (pairSym === "WHISKY") return { multiplier: 4, winType: "2x_WHISKY" };
    if (pairSym === "BEER") return { multiplier: 3, winType: "2x_BEER" };
    if (pairSym === "AREQE") return { multiplier: 2, winType: "2x_AREQE" };
    if (pairSym === "CIGARETTE") return { multiplier: 6, winType: "2x_CIGARETTE" };
  }
  return { multiplier: 0, winType: null };
}

export function computeTheoreticalRtp(): number {
  const n = REEL_STRIP.length;
  let totalMult = 0;
  const avgBonus = (30 + 700) / 2;
  for (let s0 = 0; s0 < n; s0++) {
    for (let s1 = 0; s1 < n; s1++) {
      for (let s2 = 0; s2 < n; s2++) {
        const grid: SymbolId[][] = [
          [REEL_STRIP[(s0 - 1 + n) % n], REEL_STRIP[(s1 - 1 + n) % n], REEL_STRIP[(s2 - 1 + n) % n]],
          [REEL_STRIP[s0], REEL_STRIP[s1], REEL_STRIP[s2]],
          [REEL_STRIP[(s0 + 1) % n], REEL_STRIP[(s1 + 1) % n], REEL_STRIP[(s2 + 1) % n]],
        ];
        let mult = evaluateLine([grid[1][0], grid[1][1], grid[1][2]]).multiplier;
        let weedCount = 0;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (grid[r][c] === "WEED") weedCount++;
        if (weedCount >= 3) mult = Math.max(mult, avgBonus);
        else if (weedCount === 2) mult = Math.max(mult, 2);
        totalMult += mult;
      }
    }
  }
  return totalMult / (n ** 3);
}

export function spinSlotReels(): {
  grid: SymbolId[][];
  centerLine: [SymbolId, SymbolId, SymbolId];
  multiplier: number;
  winType: string | null;
  bonusTriggered: boolean;
  bonusMultiplier: number | null;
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
  let { multiplier, winType } = evaluateLine(centerLine);

  let weedCount = 0;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (grid[r][c] === "WEED") weedCount++;
    }
  }

  let bonusTriggered = false;
  let bonusMultiplier: number | null = null;
  if (weedCount >= 3) {
    bonusTriggered = true;
    bonusMultiplier = secureInt(30, 701); // 30x to 700x inclusive random bonus
    if (bonusMultiplier >= multiplier) {
      multiplier = bonusMultiplier;
      winType = "BONUS_WEED";
    }
  } else if (weedCount === 2 && multiplier < 2) {
    multiplier = 2;
    winType = "SCATTER_WEED";
  }

  return { grid, centerLine, multiplier, winType, bonusTriggered, bonusMultiplier };
}

export async function getOrCreateDemoBalance(userId: string): Promise<number> {
  const existing = await db().prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(userId);
  if (existing) return existing.balance;
  await db().prepare("INSERT OR IGNORE INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), userId);
  return 100000;
}

export async function refillDemoBalance(userId: string): Promise<number> {
  if (dbDriver() === "mysql") {
    await db()
      .prepare(
        `INSERT INTO DemoBalance (id, userId, balance, updatedAt) VALUES (?, ?, 100000, ?)
         ON DUPLICATE KEY UPDATE balance = 100000, updatedAt = VALUES(updatedAt)`,
      )
      .run(newId(), userId, nowIso());
  } else {
    await db()
      .prepare(
        `INSERT INTO DemoBalance (id, userId, balance, updatedAt) VALUES (?, ?, 100000, ?)
         ON CONFLICT(userId) DO UPDATE SET balance = 100000, updatedAt = excluded.updatedAt`,
      )
      .run(newId(), userId, nowIso());
  }
  return 100000;
}

export async function spinDemoSlot(userId: string | null, betAmount: number) {
  const cfg = await getSlotConfig();
  if (!cfg.enabled) {
    throw new ApiError(403, "GAME_PAUSED", "Slots is temporarily paused by administrator");
  }
  assertSantim(betAmount, "betAmount");
  if (betAmount < cfg.minBetSantim || betAmount > cfg.maxBetSantim) {
    throw new ApiError(
      400,
      "INVALID_BET",
      `Bet must be between ${(cfg.minBetSantim / 100).toFixed(0)} ETB and ${(cfg.maxBetSantim / 100).toFixed(0)} ETB`,
    );
  }

  let balanceBefore = 100000;
  if (userId) {
    balanceBefore = await getOrCreateDemoBalance(userId);
    if (balanceBefore < betAmount) {
      throw new ApiError(400, "DEMO_INSUFFICIENT_FUNDS", "Demo balance low — tap Reset Demo Balance");
    }
  }

  let spin = spinSlotReels();
  if (spin.multiplier > 0 && cfg.targetRtpBps < cfg.nativeTheoreticalRtpBps) {
    const keepRoll = secureInt(0, cfg.nativeTheoreticalRtpBps);
    if (keepRoll >= cfg.targetRtpBps) {
      for (let tries = 0; tries < 25; tries++) {
        const alt = spinSlotReels();
        if (alt.multiplier === 0) {
          spin = alt;
          break;
        }
      }
    }
  }
  const winAmount = betAmount * spin.multiplier;
  const balanceAfter = balanceBefore - betAmount + winAmount;

  if (userId) {
    await db().prepare("UPDATE DemoBalance SET balance = ?, updatedAt = ? WHERE userId = ?").run(balanceAfter, nowIso(), userId);
  }

  return {
    mode: "DEMO" as const,
    betAmount,
    winAmount,
    multiplier: spin.multiplier,
    winType: spin.winType,
    bonusTriggered: spin.bonusTriggered,
    bonusMultiplier: spin.bonusMultiplier,
    grid: spin.grid,
    centerLine: spin.centerLine,
    balanceAfter,
    config: cfg,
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
  const game = await db()
    .prepare(
      `SELECT g.*, gp.slug AS providerSlug, gp.name AS providerName, gp.adapter
       FROM Game g LEFT JOIN GameProvider gp ON gp.id = g.providerId WHERE g.slug = ?`,
    )
    .get<{ id: string; slug: string; name: string; isActive: number }>(gameSlug);
  if (!game || !game.isActive) throw new ApiError(404, "GAME_NOT_FOUND", "Game not found");
  if (mode === "real" && !userId) throw new ApiError(401, "AUTH_REQUIRED", "Login required for real-money play");

  const id = newId();
  const token = randomToken(16);
  await db()
    .prepare("INSERT INTO GameSession (id, gameId, userId, mode, token) VALUES (?, ?, ?, ?, ?)")
    .run(id, game.id, userId, mode, token);
  return { sessionId: id, token, game, mode };
}

export async function handleSeamlessCallback(payload: SeamlessCallbackPayload) {
  const session = await db()
    .prepare("SELECT * FROM GameSession WHERE token = ?")
    .get<{ id: string; userId: string | null; mode: string }>(payload.sessionToken);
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

  const existingBet = await db().prepare("SELECT id FROM GameBet WHERE providerTxId = ?").get<{ id: string }>(payload.providerTxId);
  if (existingBet) {
    const w = await getWallet(payload.userId);
    return { status: "ok", replayed: true, balance: w.balance - w.lockedBalance, txId: existingBet.id };
  }

  const round = await db().prepare("SELECT id FROM GameRound WHERE id = ?").get(payload.roundId);
  if (!round) {
    await db()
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
    await db()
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
    await db()
      .prepare("INSERT INTO GameBet (id, userId, roundId, betAmount, winAmount, providerTxId) VALUES (?, ?, ?, 0, ?, ?)")
      .run(betId, payload.userId, payload.roundId, amount, payload.providerTxId);
    await db().prepare("UPDATE GameRound SET status = 'finished' WHERE id = ?").run(payload.roundId);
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
    await db()
      .prepare("INSERT INTO GameBet (id, userId, roundId, betAmount, winAmount, providerTxId) VALUES (?, ?, ?, 0, ?, ?)")
      .run(betId, payload.userId, payload.roundId, amount, payload.providerTxId);
  }

  const w = await getWallet(payload.userId);
  return { status: "ok", replayed: false, balance: w.balance - w.lockedBalance, txId: betId };
}
