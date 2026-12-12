import { db, forUpdate, newId, nowIso, tx, type DbConn } from "../../db";
import { ApiError } from "../../utils/http";
import { hmacSha256, randomToken, sha256Hex } from "../../utils/crypto";
import { assertSantim } from "../../utils/money";
import { getWallet, HOUSE_REVENUE, postTransaction, userAccountCode } from "../wallet/ledger.service";
import { getSetting } from "../settings/settings.service";

export type MinesMode = "demo" | "real";
export const MINES_GRID_SIZE = 25;

export interface MinesConfig {
  enabled: boolean;
  targetRtpBps: number;
  minBetSantim: number;
  maxBetSantim: number;
  minMines: number;
  maxMines: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
  rngAlgorithm: string;
}

interface MinesSessionRow {
  id: string;
  userId: string | null;
  mode: MinesMode;
  betAmount: number;
  mineCount: number;
  minePositions: string;
  revealedTiles: string;
  multiplierBps: number;
  serverSeedHash: string;
  serverSeed: string;
  status: "active" | "cashed_out" | "lost";
  payoutAmount: number;
  createdAt: string;
  settledAt: string | null;
}

export async function getMinesConfig(): Promise<MinesConfig> {
  const [enabled, targetRtpBps, minBetSantim, maxBetSantim, minMines, maxMines, allowDemo, allowReal, rulesText] =
    await Promise.all([
      getSetting<boolean>("mines.enabled"),
      getSetting<number>("mines.target_rtp_bps"),
      getSetting<number>("mines.min_bet_santim"),
      getSetting<number>("mines.max_bet_santim"),
      getSetting<number>("mines.min_mines"),
      getSetting<number>("mines.max_mines"),
      getSetting<boolean>("mines.allow_demo"),
      getSetting<boolean>("mines.allow_real"),
      getSetting<string>("mines.rules_text"),
    ]);
  return {
    enabled: Boolean(enabled ?? true),
    targetRtpBps: Math.min(9900, Math.max(8000, Number(targetRtpBps ?? 9650))),
    minBetSantim: Number(minBetSantim ?? 500),
    maxBetSantim: Number(maxBetSantim ?? 100000),
    minMines: Math.max(1, Number(minMines ?? 1)),
    maxMines: Math.min(24, Number(maxMines ?? 24)),
    allowDemo: Boolean(allowDemo ?? true),
    allowReal: Boolean(allowReal ?? true),
    rulesText:
      rulesText ||
      "Pick 1 to 24 mines on the 5x5 grid. Every safe gold gem increases your multiplier. Cash out anytime!",
    rngAlgorithm: "Node.js CSPRNG + HMAC-SHA256 Fisher-Yates Mine Placement",
  };
}

export function computeMinesMultiplierBps(safePicked: number, mineCount: number, targetRtpBps: number): number {
  if (safePicked <= 0) return 10000;
  let winProb = 1;
  for (let i = 0; i < safePicked; i++) {
    winProb *= (MINES_GRID_SIZE - mineCount - i) / (MINES_GRID_SIZE - i);
  }
  const rtp = Math.min(0.99, Math.max(0.8, targetRtpBps / 10000));
  const raw = rtp / Math.max(1e-12, winProb);
  return Math.max(10100, Math.floor(raw * 100) * 100);
}

function generateMinePositions(serverSeed: string, sessionId: string, mineCount: number): number[] {
  const tiles = Array.from({ length: MINES_GRID_SIZE }, (_, i) => i);
  for (let i = 0; i < mineCount; i++) {
    const hex = hmacSha256(serverSeed, `${sessionId}:mine:${i}`).slice(0, 8);
    const j = i + (parseInt(hex, 16) % (tiles.length - i));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  return tiles.slice(0, mineCount).sort((a, b) => a - b);
}

async function ensureDemoBalance(conn: DbConn, userId: string): Promise<number> {
  const existing = await conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(userId);
  if (existing) return Number(existing.balance);
  await conn.prepare("INSERT OR IGNORE INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), userId);
  return 100000;
}

function serializeMinesSession(row: MinesSessionRow, cfg: MinesConfig, balanceAfter?: number) {
  const revealed = JSON.parse(row.revealedTiles) as number[];
  const mines = JSON.parse(row.minePositions) as number[];
  const nextMultiplierBps =
    row.status === "active" && revealed.length < MINES_GRID_SIZE - row.mineCount
      ? computeMinesMultiplierBps(revealed.length + 1, row.mineCount, cfg.targetRtpBps)
      : row.multiplierBps;
  const payoutPreview = Math.floor((Number(row.betAmount) * Number(row.multiplierBps)) / 10000);

  return {
    id: row.id,
    mode: row.mode,
    betAmount: Number(row.betAmount),
    mineCount: row.mineCount,
    revealedTiles: revealed,
    minePositions: row.status !== "active" ? mines : null,
    multiplier: Number((Number(row.multiplierBps) / 10000).toFixed(2)),
    nextMultiplier: Number((nextMultiplierBps / 10000).toFixed(2)),
    payoutPreview,
    payoutAmount: Number(row.payoutAmount),
    status: row.status,
    canCashout: row.status === "active" && revealed.length >= 1,
    serverSeedHash: row.serverSeedHash,
    serverSeed: row.status !== "active" ? row.serverSeed : null,
    ...(balanceAfter !== undefined ? { balanceAfter } : {}),
  };
}

export async function startSession(
  userId: string | null,
  mode: MinesMode,
  betAmount: number,
  mineCount: number,
  idempotencyKey?: string,
) {
  const cfg = await getMinesConfig();
  if (!cfg.enabled) throw new ApiError(403, "GAME_PAUSED", "Mines is temporarily paused by administrator");
  if (mode === "demo" && !cfg.allowDemo) throw new ApiError(403, "MODE_DISABLED", "Mines Demo play is disabled");
  if (mode === "real" && !cfg.allowReal) throw new ApiError(403, "MODE_DISABLED", "Mines Real ETB play is disabled");
  if (mode === "real" && !userId) throw new ApiError(401, "AUTH_REQUIRED", "Sign in to play Mines with real ETB");

  assertSantim(betAmount, "betAmount");
  if (betAmount < cfg.minBetSantim || betAmount > cfg.maxBetSantim) {
    throw new ApiError(
      400,
      "INVALID_BET",
      `Bet must be between ${(cfg.minBetSantim / 100).toFixed(2)} and ${(cfg.maxBetSantim / 100).toFixed(2)} ETB`,
    );
  }
  if (!Number.isInteger(mineCount) || mineCount < cfg.minMines || mineCount > cfg.maxMines) {
    throw new ApiError(400, "INVALID_MINE_COUNT", `Mines must be between ${cfg.minMines} and ${cfg.maxMines}`);
  }

  const sessionId = newId();
  const serverSeed = randomToken(24);
  const serverSeedHash = sha256Hex(serverSeed);
  const minePositions = generateMinePositions(serverSeed, sessionId, mineCount);

  return tx(async (conn) => {
    let balanceAfter: number | undefined;

    if (mode === "real" && userId) {
      const existingActive = await conn
        .prepare("SELECT id FROM MinesSession WHERE userId = ? AND mode = 'real' AND status = 'active' LIMIT 1")
        .get<{ id: string }>(userId);
      if (existingActive) {
        throw new ApiError(409, "ACTIVE_SESSION_EXISTS", "Finish or cash out your active Mines game first");
      }
      const w = await conn
        .prepare(forUpdate("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?"))
        .get<{ balance: number; lockedBalance: number }>(userId);
      if (!w || w.balance - w.lockedBalance < betAmount) {
        throw new ApiError(400, "INSUFFICIENT_BALANCE", "Insufficient spendable ETB balance");
      }
      await postTransaction({
        type: "MINES_BET",
        referenceType: "mines",
        referenceId: sessionId,
        idempotencyKey: idempotencyKey || `mines-bet-${sessionId}`,
        entries: [
          { accountCode: userAccountCode(userId), direction: "DEBIT", amount: betAmount },
          { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount: betAmount },
        ],
      });
      const updatedW = (await conn
        .prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?")
        .get<{ balance: number; lockedBalance: number }>(userId))!;
      balanceAfter = updatedW.balance - updatedW.lockedBalance;
    } else if (userId) {
      const bal = await ensureDemoBalance(conn, userId);
      if (bal < betAmount) {
        throw new ApiError(400, "INSUFFICIENT_DEMO_BALANCE", "Insufficient demo balance — tap Reset Demo");
      }
      await conn
        .prepare("UPDATE DemoBalance SET balance = balance - ?, updatedAt = ? WHERE userId = ?")
        .run(betAmount, nowIso(), userId);
      const updated = (await conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(userId))!;
      balanceAfter = updated.balance;
    }

    await conn
      .prepare(
        `INSERT INTO MinesSession
         (id, userId, mode, betAmount, mineCount, minePositions, revealedTiles, multiplierBps, serverSeedHash, serverSeed, status)
         VALUES (?, ?, ?, ?, ?, ?, '[]', 10000, ?, ?, 'active')`,
      )
      .run(sessionId, userId, mode, betAmount, mineCount, JSON.stringify(minePositions), serverSeedHash, serverSeed);

    const row = (await conn.prepare("SELECT * FROM MinesSession WHERE id = ?").get<MinesSessionRow>(sessionId))!;
    return serializeMinesSession(row, cfg, balanceAfter);
  });
}

async function payoutMinesInTx(conn: DbConn, row: MinesSessionRow, payout: number): Promise<number | undefined> {
  if (row.mode === "real" && row.userId) {
    await postTransaction({
      type: "MINES_WIN",
      referenceType: "mines",
      referenceId: row.id,
      idempotencyKey: `mines-win-${row.id}`,
      entries: [
        { accountCode: HOUSE_REVENUE, direction: "DEBIT", amount: payout },
        { accountCode: userAccountCode(row.userId), direction: "CREDIT", amount: payout },
      ],
    });
    const w = (await conn
      .prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?")
      .get<{ balance: number; lockedBalance: number }>(row.userId))!;
    return w.balance - w.lockedBalance;
  }
  if (row.userId) {
    await ensureDemoBalance(conn, row.userId);
    await conn
      .prepare("UPDATE DemoBalance SET balance = balance + ?, updatedAt = ? WHERE userId = ?")
      .run(payout, nowIso(), row.userId);
    const d = (await conn.prepare("SELECT balance FROM DemoBalance WHERE userId = ?").get<{ balance: number }>(row.userId))!;
    return d.balance;
  }
  return undefined;
}

export async function revealTile(sessionId: string, userId: string | null, tileIndex: number) {
  if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= MINES_GRID_SIZE) {
    throw new ApiError(400, "INVALID_TILE", "Tile index must be 0..24");
  }
  const cfg = await getMinesConfig();
  return tx(async (conn) => {
    const row = await conn.prepare(forUpdate("SELECT * FROM MinesSession WHERE id = ?")).get<MinesSessionRow>(sessionId);
    if (!row) throw new ApiError(404, "SESSION_NOT_FOUND", "Mines session not found");
    if (row.userId && row.userId !== userId) throw new ApiError(403, "FORBIDDEN", "Session belongs to another player");
    if (row.status !== "active") throw new ApiError(400, "SESSION_CLOSED", "Mines game already settled");

    const revealed = JSON.parse(row.revealedTiles) as number[];
    if (revealed.includes(tileIndex)) {
      throw new ApiError(400, "TILE_ALREADY_REVEALED", "Tile already revealed");
    }

    const mines = JSON.parse(row.minePositions) as number[];
    const nextRevealed = [...revealed, tileIndex];

    if (mines.includes(tileIndex)) {
      await conn
        .prepare("UPDATE MinesSession SET revealedTiles = ?, multiplierBps = 0, status = 'lost', payoutAmount = 0, settledAt = ? WHERE id = ?")
        .run(JSON.stringify(nextRevealed), nowIso(), row.id);
      const updated = (await conn.prepare("SELECT * FROM MinesSession WHERE id = ?").get<MinesSessionRow>(row.id))!;
      return { ...serializeMinesSession(updated, cfg), outcome: "mine" as const, tileIndex };
    }

    const nextMultBps = computeMinesMultiplierBps(nextRevealed.length, row.mineCount, cfg.targetRtpBps);
    const totalSafe = MINES_GRID_SIZE - row.mineCount;

    if (nextRevealed.length >= totalSafe) {
      const payout = Math.floor((Number(row.betAmount) * nextMultBps) / 10000);
      const balanceAfter = await payoutMinesInTx(conn, row, payout);
      await conn
        .prepare(
          "UPDATE MinesSession SET revealedTiles = ?, multiplierBps = ?, status = 'cashed_out', payoutAmount = ?, settledAt = ? WHERE id = ?",
        )
        .run(JSON.stringify(nextRevealed), nextMultBps, payout, nowIso(), row.id);
      const updated = (await conn.prepare("SELECT * FROM MinesSession WHERE id = ?").get<MinesSessionRow>(row.id))!;
      return { ...serializeMinesSession(updated, cfg, balanceAfter), outcome: "cleared" as const, tileIndex };
    }

    await conn
      .prepare("UPDATE MinesSession SET revealedTiles = ?, multiplierBps = ? WHERE id = ?")
      .run(JSON.stringify(nextRevealed), nextMultBps, row.id);
    const updated = (await conn.prepare("SELECT * FROM MinesSession WHERE id = ?").get<MinesSessionRow>(row.id))!;
    return { ...serializeMinesSession(updated, cfg), outcome: "safe" as const, tileIndex };
  });
}

export async function cashoutSession(sessionId: string, userId: string | null) {
  const cfg = await getMinesConfig();
  return tx(async (conn) => {
    const row = await conn.prepare(forUpdate("SELECT * FROM MinesSession WHERE id = ?")).get<MinesSessionRow>(sessionId);
    if (!row) throw new ApiError(404, "SESSION_NOT_FOUND", "Mines session not found");
    if (row.userId && row.userId !== userId) throw new ApiError(403, "FORBIDDEN", "Session belongs to another player");
    if (row.status !== "active") throw new ApiError(400, "SESSION_CLOSED", "Mines session already settled");

    const revealed = JSON.parse(row.revealedTiles) as number[];
    if (revealed.length < 1) {
      throw new ApiError(400, "NO_TILES_REVEALED", "Reveal at least 1 safe tile before cashing out");
    }

    const payout = Math.floor((Number(row.betAmount) * Number(row.multiplierBps)) / 10000);
    const balanceAfter = await payoutMinesInTx(conn, row, payout);
    await conn
      .prepare("UPDATE MinesSession SET status = 'cashed_out', payoutAmount = ?, settledAt = ? WHERE id = ?")
      .run(payout, nowIso(), row.id);

    const updated = (await conn.prepare("SELECT * FROM MinesSession WHERE id = ?").get<MinesSessionRow>(row.id))!;
    return serializeMinesSession(updated, cfg, balanceAfter);
  });
}

export async function getActiveSession(userId: string, mode?: MinesMode) {
  const cfg = await getMinesConfig();
  const row = mode
    ? await db()
        .prepare("SELECT * FROM MinesSession WHERE userId = ? AND mode = ? AND status = 'active' ORDER BY createdAt DESC LIMIT 1")
        .get<MinesSessionRow>(userId, mode)
    : await db()
        .prepare("SELECT * FROM MinesSession WHERE userId = ? AND status = 'active' ORDER BY createdAt DESC LIMIT 1")
        .get<MinesSessionRow>(userId);
  if (!row) return null;
  if (row.mode === "real") {
    const w = await getWallet(userId);
    return serializeMinesSession(row, cfg, w.balance - w.lockedBalance);
  }
  return serializeMinesSession(row, cfg, await ensureDemoBalance(db(), userId));
}

export async function getRecentHistory(userId: string, limit = 15) {
  const cfg = await getMinesConfig();
  const rows = await db()
    .prepare("SELECT * FROM MinesSession WHERE userId = ? AND status != 'active' ORDER BY settledAt DESC LIMIT ?")
    .all<MinesSessionRow>(userId, limit);
  return rows.map((r) => serializeMinesSession(r, cfg));
}
