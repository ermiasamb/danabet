import { db, forUpdate, newId, nowIso, tx } from "../../db";
import { ApiError } from "../../utils/http";
import { hmacSha256, randomToken, sha256Hex } from "../../utils/crypto";
import { HOUSE_REVENUE, postTransaction, roundPoolCode, userAccountCode } from "../wallet/ledger.service";
import { DEFAULT_SETTINGS } from "../settings/settings.service";

export const LUCKY50_TOTAL_SLOTS = 50;
export const LUCKY50_DRAW_DELAY_MS = 4500;

export async function getLucky50Config() {
  const readKey = async <T>(key: string): Promise<T> => {
    const row = await db().prepare("SELECT value FROM Setting WHERE `key` = ?").get<{ value: string }>(key);
    return row ? (JSON.parse(row.value) as T) : (DEFAULT_SETTINGS[key] as T);
  };
  return {
    enabled: Boolean((await readKey<boolean>("lucky50.enabled")) ?? true),
    drawDelayMs: Number((await readKey<number>("lucky50.draw_delay_ms")) ?? LUCKY50_DRAW_DELAY_MS),
    rulesText:
      (await readKey<string>("lucky50.rules_text")) ||
      "Pick 1 to 50 cards. Draw starts at 50/50 sold: 1st gets 60%, 2nd gets 20%, House retains 20%.",
    rngAlgorithm: "Node.js CSPRNG + HMAC-SHA256 Fisher-Yates Commit-Reveal",
  };
}

export interface Lucky50TemplateRow {
  id: string;
  name: string;
  ticketPrice: number;
  firstBps: number;
  secondBps: number;
  houseBps: number;
  maxCardsPerPlayer: number;
  isActive: number;
}

export interface Lucky50RoundRow {
  id: string;
  templateId: string;
  status: "lobby" | "drawing" | "settled";
  serverSeedHash: string;
  serverSeed: string | null;
  firstNumber: number | null;
  secondNumber: number | null;
  pool: number;
  soldCount: number;
  drawStartedAt: string | null;
  settledAt: string | null;
  createdAt: string;
}

export async function createLucky50Round(templateId: string): Promise<Lucky50RoundRow> {
  const tpl = await db().prepare("SELECT * FROM Lucky50RoomTemplate WHERE id = ?").get<Lucky50TemplateRow>(templateId);
  if (!tpl) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Lucky 50 room not found");

  const existing = await db()
    .prepare("SELECT * FROM Lucky50Round WHERE templateId = ? AND status IN ('lobby', 'drawing') LIMIT 1")
    .get<Lucky50RoundRow>(templateId);
  if (existing) return existing;

  const id = newId();
  const serverSeed = randomToken(24);
  const serverSeedHash = sha256Hex(serverSeed);
  await db()
    .prepare(
      `INSERT INTO Lucky50Round (id, templateId, status, serverSeedHash, serverSeed, pool, soldCount)
       VALUES (?, ?, 'lobby', ?, ?, 0, 0)`,
    )
    .run(id, templateId, serverSeedHash, serverSeed);

  return (await db().prepare("SELECT * FROM Lucky50Round WHERE id = ?").get<Lucky50RoundRow>(id))!;
}

export async function ensureLucky50Rounds() {
  const templates = await db()
    .prepare("SELECT id FROM Lucky50RoomTemplate WHERE isActive = 1 ORDER BY ticketPrice ASC")
    .all<{ id: string }>();
  for (const t of templates) {
    await createLucky50Round(t.id);
  }
}

function deriveWinningNumbers(serverSeed: string, roundId: string): { firstNumber: number; secondNumber: number } {
  const pool = Array.from({ length: LUCKY50_TOTAL_SLOTS }, (_, i) => i + 1);
  for (let i = 0; i < 2; i++) {
    const hex = hmacSha256(serverSeed, `${roundId}:pick:${i}`).slice(0, 8);
    const r = parseInt(hex, 16) % (pool.length - i);
    const swapIdx = i + r;
    const tmp = pool[i];
    pool[i] = pool[swapIdx];
    pool[swapIdx] = tmp;
  }
  return { firstNumber: pool[0], secondNumber: pool[1] };
}

export async function getRoomsOverview(userId: string | null) {
  await ensureLucky50Rounds();
  const templates = await db()
    .prepare("SELECT * FROM Lucky50RoomTemplate WHERE isActive = 1 ORDER BY ticketPrice ASC")
    .all<Lucky50TemplateRow>();

  const recentThresholdIso = new Date(Date.now() - 12_000).toISOString();

  const rooms = [];
  for (const tpl of templates) {
    const drawing = await db()
      .prepare("SELECT * FROM Lucky50Round WHERE templateId = ? AND status = 'drawing' ORDER BY createdAt DESC LIMIT 1")
      .get<Lucky50RoundRow>(tpl.id);

    const recentSettled = !drawing
      ? await db()
          .prepare(
            `SELECT * FROM Lucky50Round
             WHERE templateId = ? AND status = 'settled'
               AND settledAt IS NOT NULL AND settledAt >= ?
             ORDER BY settledAt DESC LIMIT 1`,
          )
          .get<Lucky50RoundRow>(tpl.id, recentThresholdIso)
      : undefined;

    const lobby =
      drawing ??
      recentSettled ??
      (await db()
        .prepare("SELECT * FROM Lucky50Round WHERE templateId = ? AND status = 'lobby' ORDER BY createdAt DESC LIMIT 1")
        .get<Lucky50RoundRow>(tpl.id)) ??
      (await createLucky50Round(tpl.id));

    const tickets = await db()
      .prepare("SELECT cardNumber, userId, `rank`, prize FROM Lucky50Ticket WHERE roundId = ? ORDER BY cardNumber ASC")
      .all<{ cardNumber: number; userId: string; rank: number; prize: number }>(lobby.id);

    const takenNumbers = tickets.map((x) => x.cardNumber);
    const myTickets = userId ? tickets.filter((x) => x.userId === userId) : [];

    const totalPoolIfFull = LUCKY50_TOTAL_SLOTS * tpl.ticketPrice;
    rooms.push({
      template: {
        id: tpl.id,
        name: tpl.name,
        ticketPrice: tpl.ticketPrice,
        firstBps: tpl.firstBps,
        secondBps: tpl.secondBps,
        houseBps: tpl.houseBps,
        totalSlots: LUCKY50_TOTAL_SLOTS,
        totalPoolIfFull,
        firstPrizeIfFull: Math.floor((totalPoolIfFull * tpl.firstBps) / 10000),
        secondPrizeIfFull: Math.floor((totalPoolIfFull * tpl.secondBps) / 10000),
      },
      round: {
        id: lobby.id,
        status: lobby.status,
        pool: lobby.pool,
        soldCount: lobby.soldCount,
        remainingCount: LUCKY50_TOTAL_SLOTS - lobby.soldCount,
        firstNumber: lobby.firstNumber,
        secondNumber: lobby.secondNumber,
        drawStartedAt: lobby.drawStartedAt,
        settledAt: lobby.settledAt,
        serverSeedHash: lobby.serverSeedHash,
        serverSeed: lobby.status === "settled" ? lobby.serverSeed : null,
        takenNumbers,
        myNumbers: myTickets.map((m) => m.cardNumber),
        myWonAmount: myTickets.reduce((s, m) => s + (m.prize || 0), 0),
        winners: tickets
          .filter((t) => t.rank > 0)
          .sort((a, b) => a.rank - b.rank)
          .map((t) => ({ cardNumber: t.cardNumber, rank: t.rank, prize: t.prize, isMine: userId === t.userId })),
      },
    });
  }

  const myHistory = userId
    ? await db()
        .prepare(
          `SELECT t.id, t.roundId, t.cardNumber, t.\`rank\` AS \`rank\`, t.prize, t.createdAt,
                  r.status AS roundStatus, r.firstNumber, r.secondNumber, r.pool,
                  tpl.name AS roomName, tpl.ticketPrice
           FROM Lucky50Ticket t
           JOIN Lucky50Round r ON r.id = t.roundId
           JOIN Lucky50RoomTemplate tpl ON tpl.id = r.templateId
           WHERE t.userId = ?
           ORDER BY t.createdAt DESC LIMIT 50`,
        )
        .all<Record<string, unknown>>(userId)
    : [];

  const config = await getLucky50Config();
  return { rooms, myHistory, config };
}

export async function buyCards(
  roundId: string,
  userId: string,
  rawCardNumbers: number[],
  idempotencyKey: string,
) {
  const cfg = await getLucky50Config();
  if (!cfg.enabled) {
    throw new ApiError(403, "GAME_PAUSED", "Lucky 50 is temporarily paused by administrator");
  }
  const uniqueCards = Array.from(new Set(rawCardNumbers.map((n) => Math.trunc(n))));
  if (uniqueCards.length === 0 || uniqueCards.length > LUCKY50_TOTAL_SLOTS) {
    throw new ApiError(400, "INVALID_CARDS", "Select between 1 and 50 numbers");
  }
  for (const num of uniqueCards) {
    if (!Number.isInteger(num) || num < 1 || num > LUCKY50_TOTAL_SLOTS) {
      throw new ApiError(400, "INVALID_CARD_NUMBER", `Card number must be between 1 and ${LUCKY50_TOTAL_SLOTS}`);
    }
  }

  return tx(async (conn) => {
    const round = await conn.prepare(forUpdate("SELECT * FROM Lucky50Round WHERE id = ?")).get<Lucky50RoundRow>(roundId);
    if (!round) throw new ApiError(404, "ROUND_NOT_FOUND", "Lucky 50 round not found");
    if (round.status !== "lobby") {
      throw new ApiError(400, "ROUND_NOT_OPEN", "This round is already drawing or settled");
    }

    const tpl = await conn.prepare("SELECT * FROM Lucky50RoomTemplate WHERE id = ?").get<Lucky50TemplateRow>(round.templateId);
    if (!tpl) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Room template missing");
    if (!tpl.isActive) throw new ApiError(403, "ROOM_PAUSED", "This Lucky 50 room is paused by administrator");

    const existingMine = (await conn
      .prepare("SELECT COUNT(*) AS cnt FROM Lucky50Ticket WHERE roundId = ? AND userId = ?")
      .get<{ cnt: number }>(roundId, userId))!;
    if (Number(existingMine.cnt) + uniqueCards.length > tpl.maxCardsPerPlayer) {
      throw new ApiError(400, "MAX_CARDS_EXCEEDED", `Maximum ${tpl.maxCardsPerPlayer} numbers allowed per player`);
    }

    const placeholders = uniqueCards.map(() => "?").join(",");
    const conflicts = await conn
      .prepare(`SELECT cardNumber FROM Lucky50Ticket WHERE roundId = ? AND cardNumber IN (${placeholders})`)
      .all<{ cardNumber: number }>(roundId, ...uniqueCards);
    if (conflicts.length > 0) {
      throw new ApiError(
        409,
        "CARDS_ALREADY_TAKEN",
        `Number(s) ${conflicts.map((c) => `#${c.cardNumber}`).join(", ")} already sold`,
      );
    }

    const cost = uniqueCards.length * tpl.ticketPrice;
    const w = await conn
      .prepare(forUpdate("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?"))
      .get<{ balance: number; lockedBalance: number }>(userId);
    if (!w || w.balance - w.lockedBalance < cost) {
      throw new ApiError(400, "INSUFFICIENT_BALANCE", "Insufficient spendable ETB balance");
    }

    await postTransaction({
      type: "LUCKY50_BET",
      referenceType: "lucky50",
      referenceId: roundId,
      idempotencyKey,
      entries: [
        { accountCode: userAccountCode(userId), direction: "DEBIT", amount: cost },
        { accountCode: roundPoolCode(`lucky50:${roundId}`), direction: "CREDIT", amount: cost },
      ],
    });

    const insertStmt = conn.prepare(
      "INSERT INTO Lucky50Ticket (id, roundId, userId, cardNumber, `rank`, prize) VALUES (?, ?, ?, ?, 0, 0)",
    );
    for (const num of uniqueCards) {
      await insertStmt.run(newId(), roundId, userId, num);
    }

    const newSold = round.soldCount + uniqueCards.length;
    const newPool = round.pool + cost;
    const fullNow = newSold >= LUCKY50_TOTAL_SLOTS;

    if (fullNow) {
      await conn
        .prepare(
          "UPDATE Lucky50Round SET soldCount = ?, pool = ?, status = 'drawing', drawStartedAt = ?, updatedAt = ? WHERE id = ?",
        )
        .run(newSold, newPool, nowIso(), nowIso(), roundId);
    } else {
      await conn
        .prepare("UPDATE Lucky50Round SET soldCount = ?, pool = ?, updatedAt = ? WHERE id = ?")
        .run(newSold, newPool, nowIso(), roundId);
    }

    const allTaken = await conn
      .prepare("SELECT cardNumber FROM Lucky50Ticket WHERE roundId = ? ORDER BY cardNumber ASC")
      .all<{ cardNumber: number }>(roundId);

    const updatedW = (await conn
      .prepare("SELECT balance, lockedBalance FROM Wallet WHERE userId = ?")
      .get<{ balance: number; lockedBalance: number }>(userId))!;

    return {
      roundId,
      templateId: round.templateId,
      boughtNumbers: uniqueCards,
      cost,
      soldCount: newSold,
      pool: newPool,
      status: fullNow ? "drawing" : "lobby",
      takenNumbers: allTaken.map((r) => r.cardNumber),
      balanceAfter: updatedW.balance - updatedW.lockedBalance,
    };
  });
}

export async function settleRound(roundId: string) {
  return tx(async (conn) => {
    const round = await conn.prepare(forUpdate("SELECT * FROM Lucky50Round WHERE id = ?")).get<Lucky50RoundRow>(roundId);
    if (!round) throw new ApiError(404, "ROUND_NOT_FOUND", "Round not found");
    if (round.status === "settled") return null;
    if (round.soldCount < LUCKY50_TOTAL_SLOTS) {
      throw new ApiError(400, "POOL_NOT_FULL", "Drawing starts only when all 50 numbers are sold");
    }

    const tpl = await conn.prepare("SELECT * FROM Lucky50RoomTemplate WHERE id = ?").get<Lucky50TemplateRow>(round.templateId);
    if (!tpl) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Template missing");

    const seed = round.serverSeed || randomToken(24);
    const { firstNumber, secondNumber } = deriveWinningNumbers(seed, round.id);

    const t1 = await conn
      .prepare("SELECT * FROM Lucky50Ticket WHERE roundId = ? AND cardNumber = ?")
      .get<{ id: string; userId: string; cardNumber: number }>(round.id, firstNumber);
    const t2 = await conn
      .prepare("SELECT * FROM Lucky50Ticket WHERE roundId = ? AND cardNumber = ?")
      .get<{ id: string; userId: string; cardNumber: number }>(round.id, secondNumber);

    if (!t1 || !t2) {
      throw new ApiError(500, "TICKET_MISSING", "Winning ticket missing from full pool");
    }

    const firstPrize = Math.floor((round.pool * tpl.firstBps) / 10000);
    const secondPrize = Math.floor((round.pool * tpl.secondBps) / 10000);
    const houseCut = round.pool - firstPrize - secondPrize;

    await conn.prepare("UPDATE Lucky50Ticket SET `rank` = 1, prize = ? WHERE id = ?").run(firstPrize, t1.id);
    await conn.prepare("UPDATE Lucky50Ticket SET `rank` = 2, prize = ? WHERE id = ?").run(secondPrize, t2.id);

    await postTransaction({
      type: "LUCKY50_SETTLE",
      referenceType: "lucky50",
      referenceId: round.id,
      idempotencyKey: `lucky50-settle-${round.id}`,
      metadata: { firstNumber, secondNumber, firstPrize, secondPrize, houseCut },
      entries: [
        { accountCode: roundPoolCode(`lucky50:${round.id}`), direction: "DEBIT", amount: round.pool },
        { accountCode: userAccountCode(t1.userId), direction: "CREDIT", amount: firstPrize },
        { accountCode: userAccountCode(t2.userId), direction: "CREDIT", amount: secondPrize },
        { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount: houseCut },
      ],
    });

    const settledAt = nowIso();
    await conn
      .prepare(
        `UPDATE Lucky50Round
         SET status = 'settled', firstNumber = ?, secondNumber = ?, settledAt = ?, updatedAt = ?
         WHERE id = ?`,
      )
      .run(firstNumber, secondNumber, settledAt, settledAt, round.id);

    return {
      roundId: round.id,
      templateId: round.templateId,
      roomName: tpl.name,
      pool: round.pool,
      firstNumber,
      secondNumber,
      firstPrize,
      secondPrize,
      houseCut,
      winners: [
        { rank: 1, cardNumber: firstNumber, userId: t1.userId, prize: firstPrize },
        { rank: 2, cardNumber: secondNumber, userId: t2.userId, prize: secondPrize },
      ],
      serverSeed: seed,
      settledAt,
    };
  });
}

export async function tickLucky50(emitLucky50: (templateId: string, event: string, payload: unknown) => void) {
  await ensureLucky50Rounds();
  const cfg = await getLucky50Config();
  const drawing = await db()
    .prepare("SELECT * FROM Lucky50Round WHERE status = 'drawing'")
    .all<Lucky50RoundRow>();

  const now = Date.now();
  for (const r of drawing) {
    const startedMs = r.drawStartedAt ? new Date(r.drawStartedAt).getTime() : now;
    if (now - startedMs >= cfg.drawDelayMs) {
      const settled = await settleRound(r.id);
      if (settled) {
        emitLucky50(r.templateId, "lucky50:settled", settled);
        const nextRound = await createLucky50Round(r.templateId);
        emitLucky50(r.templateId, "lucky50:round_created", {
          roundId: nextRound.id,
          templateId: r.templateId,
        });
      }
    }
  }
}
