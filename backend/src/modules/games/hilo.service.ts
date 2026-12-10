import { db, newId, nowIso, tx } from "../../db";
import { ApiError } from "../../utils/http";
import { hmacSha256, randomToken, sha256Hex } from "../../utils/crypto";
import { assertSantim } from "../../utils/money";
import { getWallet, HOUSE_REVENUE, postTransaction, userAccountCode } from "../wallet/ledger.service";

export type HiLoSuit = "S" | "H" | "D" | "C";
export type HiLoMode = "demo" | "real";
export type HiLoChoice = "high" | "low" | "skip";

export interface HiLoCard {
  rank: number; // 2..14 (11=J, 12=Q, 13=K, 14=A)
  label: string;
  suit: HiLoSuit;
}

export interface HiLoOdds {
  highMultiplier: number | null;
  lowMultiplier: number | null;
  equalMultiplier: number;
  highChancePct: number;
  lowChancePct: number;
  equalChancePct: number;
}

const SUITS: HiLoSuit[] = ["S", "H", "D", "C"];
const MAX_SKIPS = 3;

export function rankToLabel(rank: number): string {
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  if (rank === 14) return "A";
  return String(rank);
}

export function getHiLoOdds(rank: number): HiLoOdds {
  const nHigh = Math.max(0, 14 - rank);
  const nLow = Math.max(0, rank - 2);
  // Equal pays 1.00x (1/13 chance). Target ~96% RTP across high/low outcomes:
  // EV = (n/13)*M + (1/13)*1.0 = 0.96 => M = 11.48 / n, floored at 1.02x for 2/A edges.
  const highMultiplier = nHigh > 0 ? Math.max(1.02, Number((11.48 / nHigh).toFixed(2))) : null;
  const lowMultiplier = nLow > 0 ? Math.max(1.02, Number((11.48 / nLow).toFixed(2))) : null;

  return {
    highMultiplier,
    lowMultiplier,
    equalMultiplier: 1.0,
    highChancePct: Number(((nHigh / 13) * 100).toFixed(1)),
    lowChancePct: Number(((nLow / 13) * 100).toFixed(1)),
    equalChancePct: Number(((1 / 13) * 100).toFixed(1)),
  };
}

function deterministicCard(serverSeed: string, tag: string, initialNoEdge = false): HiLoCard {
  const hex = hmacSha256(serverSeed, tag);
  const v1 = parseInt(hex.slice(0, 8), 16);
  const v2 = parseInt(hex.slice(8, 16), 16);
  // Initial card drawn from 3..K (11 ranks) so both HIGH and LOW are open on deal
  const rank = initialNoEdge ? 3 + (v1 % 11) : 2 + (v1 % 13);
  const suit = SUITS[v2 % 4];
  return { rank, label: rankToLabel(rank), suit };
}

function ensureDemoBalance(userId: string): number {
  const existing = db().prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get(userId) as
    | { balance: number }
    | undefined;
  if (existing) return existing.balance;
  db().prepare("INSERT INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), userId);
  return 100000;
}

interface SessionRow {
  id: string;
  userId: string | null;
  mode: HiLoMode;
  betAmount: number;
  currentRank: number;
  currentSuit: HiLoSuit;
  stepIndex: number;
  skipsUsed: number;
  multiplierBps: number;
  serverSeedHash: string;
  serverSeed: string;
  history: string;
  status: "active" | "cashed_out" | "lost";
  payoutAmount: number;
  createdAt: string;
  settledAt: string | null;
}

function serializeSession(row: SessionRow, balanceAfter?: number) {
  const currentCard: HiLoCard = {
    rank: row.currentRank,
    label: rankToLabel(row.currentRank),
    suit: row.currentSuit,
  };
  const payoutPreview = Math.floor((row.betAmount * row.multiplierBps) / 10000);
  return {
    id: row.id,
    mode: row.mode,
    betAmount: row.betAmount,
    status: row.status,
    currentCard,
    odds: getHiLoOdds(row.currentRank),
    stepIndex: row.stepIndex,
    skipsUsed: row.skipsUsed,
    skipsRemaining: Math.max(0, MAX_SKIPS - row.skipsUsed),
    multiplier: Number((row.multiplierBps / 10000).toFixed(2)),
    payoutPreview,
    payoutAmount: row.payoutAmount,
    canCashout: row.status === "active" && row.stepIndex >= 1,
    history: JSON.parse(row.history) as Array<Record<string, unknown>>,
    serverSeedHash: row.serverSeedHash,
    serverSeed: row.status !== "active" ? row.serverSeed : null,
    ...(balanceAfter !== undefined ? { balanceAfter } : {}),
  };
}

export async function startSession(
  userId: string | null,
  mode: HiLoMode,
  betAmount: number,
  idempotencyKey?: string,
) {
  assertSantim(betAmount, "betAmount");
  if (betAmount < 1000 || betAmount > 100000) {
    throw new ApiError(400, "INVALID_BET", "Bet must be between 10.00 ETB and 1,000.00 ETB");
  }
  if (mode === "real" && !userId) {
    throw new ApiError(401, "AUTH_REQUIRED", "Sign in to play Hi-Lo with real ETB");
  }

  const sessionId = newId();
  const serverSeed = randomToken(24);
  const serverSeedHash = sha256Hex(serverSeed);
  const anchor = deterministicCard(serverSeed, `${sessionId}:init`, true);
  const history = [{ type: "deal", card: anchor }];

  const result = tx((conn) => {
    let balanceAfter: number | undefined;

    if (mode === "real" && userId) {
      const existingActive = conn
        .prepare("SELECT id FROM HiLoSession WHERE userId = ? AND mode = 'real' AND status = 'active' LIMIT 1")
        .get(userId) as { id: string } | undefined;
      if (existingActive) {
        throw new ApiError(409, "ACTIVE_SESSION_EXISTS", "Finish or cash out your active Hi-Lo round first");
      }
      const w = conn.prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?").get(userId) as
        | { balance: number; lockedBalance: number }
        | undefined;
      if (!w || w.balance - w.lockedBalance < betAmount) {
        throw new ApiError(400, "INSUFFICIENT_BALANCE", "Insufficient spendable ETB balance");
      }
      postTransaction({
        type: "HILO_BET",
        referenceType: "hilo",
        referenceId: sessionId,
        idempotencyKey: idempotencyKey || `hilo-bet-${sessionId}`,
        entries: [
          { accountCode: userAccountCode(userId), direction: "DEBIT", amount: betAmount },
          { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount: betAmount },
        ],
      });
      const updatedW = conn.prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?").get(userId) as {
        balance: number;
        lockedBalance: number;
      };
      balanceAfter = updatedW.balance - updatedW.lockedBalance;
    } else if (userId) {
      const bal = ensureDemoBalance(userId);
      if (bal < betAmount) {
        throw new ApiError(400, "INSUFFICIENT_DEMO_BALANCE", "Insufficient demo balance — tap Reset Demo");
      }
      conn
        .prepare("UPDATE DemoBalance SET balance = balance - ?, updatedAt = ? WHERE userId = ?")
        .run(betAmount, nowIso(), userId);
      const updated = conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get(userId) as { balance: number };
      balanceAfter = updated.balance;
    }

    conn
      .prepare(
        `INSERT INTO HiLoSession
         (id, userId, mode, betAmount, currentRank, currentSuit, stepIndex, skipsUsed, multiplierBps, serverSeedHash, serverSeed, history, status)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 10000, ?, ?, ?, 'active')`,
      )
      .run(
        sessionId,
        userId,
        mode,
        betAmount,
        anchor.rank,
        anchor.suit,
        serverSeedHash,
        serverSeed,
        JSON.stringify(history),
      );

    const row = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(sessionId) as unknown as SessionRow;
    return serializeSession(row, balanceAfter);
  });

  return result;
}

export async function playStep(sessionId: string, userId: string | null, choice: HiLoChoice) {
  return tx((conn) => {
    const row = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(sessionId) as unknown as SessionRow | undefined;
    if (!row) throw new ApiError(404, "SESSION_NOT_FOUND", "Hi-Lo session not found");
    if (row.userId && row.userId !== userId) {
      throw new ApiError(403, "FORBIDDEN", "Session belongs to another player");
    }
    if (row.status !== "active") {
      throw new ApiError(400, "SESSION_CLOSED", "This Hi-Lo round is already settled");
    }

    const history = JSON.parse(row.history) as Array<Record<string, unknown>>;

    if (choice === "skip") {
      if (row.skipsUsed >= MAX_SKIPS) {
        throw new ApiError(400, "SKIP_LIMIT", `Maximum ${MAX_SKIPS} skips allowed per round`);
      }
      const nextSkip = row.skipsUsed + 1;
      const nextCard = deterministicCard(row.serverSeed, `${row.id}:step:${row.stepIndex}:skip:${nextSkip}`, false);
      history.push({ type: "skip", card: nextCard });
      conn
        .prepare("UPDATE HiLoSession SET currentRank = ?, currentSuit = ?, skipsUsed = ?, history = ? WHERE id = ?")
        .run(nextCard.rank, nextCard.suit, nextSkip, JSON.stringify(history), row.id);
      const updated = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(row.id) as unknown as SessionRow;
      return { ...serializeSession(updated), stepOutcome: "skip" as const, drawnCard: nextCard };
    }

    const odds = getHiLoOdds(row.currentRank);
    if (choice === "high" && odds.highMultiplier === null) {
      throw new ApiError(400, "INVALID_CHOICE", "Cannot choose Higher on Ace — choose Lower or Skip");
    }
    if (choice === "low" && odds.lowMultiplier === null) {
      throw new ApiError(400, "INVALID_CHOICE", "Cannot choose Lower on 2 — choose Higher or Skip");
    }

    const nextCard = deterministicCard(row.serverSeed, `${row.id}:step:${row.stepIndex}:guess:${row.skipsUsed}`, false);
    const isEqual = nextCard.rank === row.currentRank;
    const isWin =
      (choice === "high" && nextCard.rank > row.currentRank) ||
      (choice === "low" && nextCard.rank < row.currentRank);

    if (isEqual) {
      // Equal is a 1x win (multiplies current streak by 1.00x and keeps round active!)
      const nextStep = row.stepIndex + 1;
      history.push({ type: "equal", choice, multiplier: 1.0, card: nextCard });
      conn
        .prepare("UPDATE HiLoSession SET currentRank = ?, currentSuit = ?, stepIndex = ?, history = ? WHERE id = ?")
        .run(nextCard.rank, nextCard.suit, nextStep, JSON.stringify(history), row.id);
      const updated = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(row.id) as unknown as SessionRow;
      return { ...serializeSession(updated), stepOutcome: "equal" as const, stepMultiplier: 1.0, drawnCard: nextCard };
    }

    if (isWin) {
      const stepMult = choice === "high" ? odds.highMultiplier! : odds.lowMultiplier!;
      const nextMultiplierBps = Math.round(row.multiplierBps * stepMult);
      const nextStep = row.stepIndex + 1;
      history.push({ type: "win", choice, multiplier: stepMult, card: nextCard });
      conn
        .prepare(
          "UPDATE HiLoSession SET currentRank = ?, currentSuit = ?, stepIndex = ?, multiplierBps = ?, history = ? WHERE id = ?",
        )
        .run(nextCard.rank, nextCard.suit, nextStep, nextMultiplierBps, JSON.stringify(history), row.id);
      const updated = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(row.id) as unknown as SessionRow;
      return { ...serializeSession(updated), stepOutcome: "win" as const, stepMultiplier: stepMult, drawnCard: nextCard };
    }

    // Loss
    history.push({ type: "loss", choice, multiplier: 0, card: nextCard });
    conn
      .prepare(
        "UPDATE HiLoSession SET currentRank = ?, currentSuit = ?, stepIndex = ?, status = 'lost', payoutAmount = 0, history = ?, settledAt = ? WHERE id = ?",
      )
      .run(nextCard.rank, nextCard.suit, row.stepIndex + 1, JSON.stringify(history), nowIso(), row.id);
    const updated = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(row.id) as unknown as SessionRow;
    return { ...serializeSession(updated), stepOutcome: "loss" as const, stepMultiplier: 0, drawnCard: nextCard };
  });
}

export async function cashoutSession(sessionId: string, userId: string | null) {
  return tx((conn) => {
    const row = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(sessionId) as unknown as SessionRow | undefined;
    if (!row) throw new ApiError(404, "SESSION_NOT_FOUND", "Hi-Lo session not found");
    if (row.userId && row.userId !== userId) {
      throw new ApiError(403, "FORBIDDEN", "Session belongs to another player");
    }
    if (row.status !== "active") {
      throw new ApiError(400, "SESSION_CLOSED", "Hi-Lo session already settled");
    }
    if (row.stepIndex < 1) {
      throw new ApiError(400, "NO_GUESS_YET", "Make at least one High/Low guess before cashing out");
    }

    const payout = Math.floor((row.betAmount * row.multiplierBps) / 10000);
    let balanceAfter: number | undefined;

    if (row.mode === "real" && row.userId) {
      postTransaction({
        type: "HILO_WIN",
        referenceType: "hilo",
        referenceId: row.id,
        idempotencyKey: `hilo-cashout-${row.id}`,
        entries: [
          { accountCode: HOUSE_REVENUE, direction: "DEBIT", amount: payout },
          { accountCode: userAccountCode(row.userId), direction: "CREDIT", amount: payout },
        ],
      });
      const w = getWalletSync(conn, row.userId);
      balanceAfter = w.balance - w.lockedBalance;
    } else if (row.userId) {
      ensureDemoBalance(row.userId);
      conn
        .prepare("UPDATE DemoBalance SET balance = balance + ?, updatedAt = ? WHERE userId = ?")
        .run(payout, nowIso(), row.userId);
      const d = conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get(row.userId) as { balance: number };
      balanceAfter = d.balance;
    }

    conn
      .prepare("UPDATE HiLoSession SET status = 'cashed_out', payoutAmount = ?, settledAt = ? WHERE id = ?")
      .run(payout, nowIso(), row.id);

    const updated = conn.prepare("SELECT * FROM HiLoSession WHERE id = ?").get(row.id) as unknown as SessionRow;
    return serializeSession(updated, balanceAfter);
  });
}

function getWalletSync(conn: ReturnType<typeof db>, userId: string) {
  return conn.prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?").get(userId) as {
    balance: number;
    lockedBalance: number;
  };
}

export async function getActiveSession(userId: string, mode?: HiLoMode) {
  const row = mode
    ? (db()
        .prepare("SELECT * FROM HiLoSession WHERE userId = ? AND mode = ? AND status = 'active' ORDER BY createdAt DESC LIMIT 1")
        .get(userId, mode) as unknown as SessionRow | undefined)
    : (db()
        .prepare("SELECT * FROM HiLoSession WHERE userId = ? AND status = 'active' ORDER BY createdAt DESC LIMIT 1")
        .get(userId) as unknown as SessionRow | undefined);
  if (!row) return null;
  if (row.mode === "real") {
    const w = await getWallet(userId);
    return serializeSession(row, w.balance - w.lockedBalance);
  }
  return serializeSession(row, ensureDemoBalance(userId));
}

export async function getRecentHistory(userId: string, limit = 15) {
  const rows = db()
    .prepare("SELECT * FROM HiLoSession WHERE userId = ? AND status != 'active' ORDER BY settledAt DESC LIMIT ?")
    .all(userId, limit) as unknown as SessionRow[];
  return rows.map((r) => serializeSession(r));
}
