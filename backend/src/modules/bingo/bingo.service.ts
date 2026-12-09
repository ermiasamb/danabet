import crypto from "node:crypto";
import { db, newId, nowIso } from "../../db";
import { ApiError } from "../../utils/http";
import { secureShuffle, sha256Hex } from "../../utils/crypto";
import { bpsOf, splitPrize } from "../../utils/money";
import { postTransaction, roundPoolCode, userAccountCode, HOUSE_REVENUE } from "../wallet/ledger.service";

export interface BingoStage {
  name: string;
  bps: number;
}

export function validateStages(stages: BingoStage[]): void {
  const total = stages.reduce((s, x) => s + x.bps, 0);
  if (total !== 10000) {
    throw new ApiError(400, "STAGES_INVALID", `Stage bps must sum to 10000, got ${total}`);
  }
  if (stages.length === 0) throw new ApiError(400, "STAGES_INVALID", "At least one stage required");
}

export const TOTAL_CARD_SLOTS = 100;

export function generateCardForSlot(roundId: string, cardNumber: number): (number | null)[][] {
  const ranges = [
    [1, 15],
    [16, 30],
    [31, 45],
    [46, 60],
    [61, 75],
  ];
  const grid: (number | null)[][] = Array.from({ length: 5 }, () => Array(5).fill(null));
  for (let col = 0; col < 5; col++) {
    const [lo, hi] = ranges[col];
    const pool: number[] = [];
    for (let n = lo; n <= hi; n++) pool.push(n);
    for (let i = pool.length - 1; i > 0; i--) {
      const h = crypto.createHmac("sha256", `${roundId}:slot:${cardNumber}`).update(`${col}:${i}`).digest();
      const j = h.readUInt32BE(0) % (i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let idx = 0;
    for (let row = 0; row < 5; row++) {
      grid[row][col] = col === 2 && row === 2 ? null : pool[idx++];
    }
  }
  return grid;
}

export function generateCard(): (number | null)[][] {
  const ranges = [
    [1, 15],
    [16, 30],
    [31, 45],
    [46, 60],
    [61, 75],
  ];
  const grid: (number | null)[][] = Array.from({ length: 5 }, () => Array(5).fill(null));
  for (let col = 0; col < 5; col++) {
    const [lo, hi] = ranges[col];
    const pool: number[] = [];
    for (let n = lo; n <= hi; n++) pool.push(n);
    const shuffled = secureShuffle(pool);
    let idx = 0;
    for (let row = 0; row < 5; row++) {
      grid[row][col] = col === 2 && row === 2 ? null : shuffled[idx++];
    }
  }
  return grid;
}

export function hasLine(grid: (number | null)[][], drawn: Set<number>): boolean {
  const marked = (n: number | null) => n === null || drawn.has(n);
  for (let r = 0; r < 5; r++) if (grid[r].every(marked)) return true;
  for (let c = 0; c < 5; c++) if (grid.every((row) => marked(row[c]))) return true;
  if ([0, 1, 2, 3, 4].every((i) => marked(grid[i][i]))) return true;
  if ([0, 1, 2, 3, 4].every((i) => marked(grid[i][4 - i]))) return true;
  return false;
}

export function hasFullHouse(grid: (number | null)[][], drawn: Set<number>): boolean {
  for (const row of grid) for (const n of row) if (n !== null && !drawn.has(n)) return false;
  return true;
}

export function checkWin(grid: (number | null)[][], drawn: Set<number>, stage: string): boolean {
  if (stage === "LINE") return hasLine(grid, drawn);
  if (stage === "FULL_HOUSE") return hasFullHouse(grid, drawn);
  return false;
}

export function computeSettlement(params: {
  cardsSold: number;
  ticketPrice: number;
  houseBps: number;
  stages: BingoStage[];
  winnersPerStage: Record<string, number>;
}) {
  const gross = params.cardsSold * params.ticketPrice;
  const houseFee = bpsOf(gross, params.houseBps);
  const net = gross - houseFee;
  const stagePrizes: Record<string, { prize: number; perWinner: number; remainder: number }> = {};
  for (const stage of params.stages) {
    const prize = bpsOf(net, stage.bps);
    const winners = params.winnersPerStage[stage.name] ?? 0;
    const { perWinner, remainder } = splitPrize(prize, winners);
    stagePrizes[stage.name] = { prize, perWinner, remainder };
  }
  return { gross, houseFee, net, stagePrizes };
}

export function createServerSeed(): { seed: string; hash: string } {
  const seed = crypto.randomBytes(32).toString("hex");
  return { seed, hash: sha256Hex(seed) };
}

export function createDrawOrder(seed: string): number[] {
  const arr = Array.from({ length: 75 }, (_, i) => i + 1);
  for (let i = arr.length - 1; i > 0; i--) {
    const h = crypto.createHmac("sha256", seed).update(`draw:${i}`).digest();
    const j = h.readUInt32BE(0) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface TemplateRow {
  id: string;
  name: string;
  ticketPrice: number;
  houseBps: number;
  minPlayers: number;
  maxCardsPerPlayer: number;
  lobbyCountdownSec: number;
  drawIntervalSec: number;
  stages: string;
  tieMode: string;
  guaranteedPrize: number;
  isActive: number;
}

interface RoundRow {
  id: string;
  templateId: string;
  status: string;
  settingsSnapshot: string;
  serverSeedHash: string;
  serverSeed: string | null;
  drawnNumbers: string;
  currentBall: number | null;
  pool: number;
  playerCount: number;
  startsAt: string | null;
  endsAt: string | null;
}

export async function createRound(templateId: string) {
  const template = db().prepare("SELECT * FROM BingoRoomTemplate WHERE id = ?").get(templateId) as TemplateRow | undefined;
  if (!template || !template.isActive) {
    throw new ApiError(404, "ROOM_NOT_FOUND", "Room template not found or inactive");
  }
  const stages: BingoStage[] = JSON.parse(template.stages);
  validateStages(stages);
  const { seed, hash } = createServerSeed();
  const snapshot = {
    ticketPrice: template.ticketPrice,
    houseBps: template.houseBps,
    minPlayers: template.minPlayers,
    maxCardsPerPlayer: template.maxCardsPerPlayer,
    drawIntervalSec: template.drawIntervalSec,
    stages,
    tieMode: template.tieMode,
    guaranteedPrize: template.guaranteedPrize,
  };
  const id = newId();
  const startsAt = new Date(Date.now() + template.lobbyCountdownSec * 1000).toISOString();

  db()
    .prepare(
      `INSERT INTO BingoRound
       (id, templateId, status, settingsSnapshot, serverSeedHash, serverSeed, drawnNumbers, pool, playerCount, startsAt)
       VALUES (?, ?, 'lobby', ?, ?, ?, '[]', 0, 0, ?)`,
    )
    .run(id, templateId, JSON.stringify(snapshot), hash, seed, startsAt);

  db()
    .prepare("INSERT OR IGNORE INTO LedgerAccount (id, code, type, name) VALUES (?, ?, 'pool', ?)")
    .run(newId(), roundPoolCode(id), `Round pool ${id}`);

  return db().prepare("SELECT * FROM BingoRound WHERE id = ?").get(id) as unknown as RoundRow;
}

export async function buyCards(
  roundId: string,
  userId: string,
  count: number,
  idempotencyKey: string,
  requestedCardNumbers?: number[],
) {
  const round = db().prepare("SELECT * FROM BingoRound WHERE id = ?").get(roundId) as RoundRow | undefined;
  if (!round) throw new ApiError(404, "ROUND_NOT_FOUND", "Round not found");
  if (round.status !== "lobby") throw new ApiError(400, "ROUND_NOT_LOBBY", "Cards can only be bought in lobby");

  const snapshot = JSON.parse(round.settingsSnapshot) as { ticketPrice: number; maxCardsPerPlayer: number };
  const effectiveCount = requestedCardNumbers && requestedCardNumbers.length > 0 ? requestedCardNumbers.length : count;

  if (effectiveCount < 1 || effectiveCount > snapshot.maxCardsPerPlayer) {
    throw new ApiError(400, "INVALID_COUNT", `Count must be 1-${snapshot.maxCardsPerPlayer}`);
  }
  const cntRow = db()
    .prepare("SELECT COUNT(*) AS cnt FROM BingoCard WHERE roundId = ? AND userId = ?")
    .get(roundId, userId) as { cnt: number };
  if (cntRow.cnt + effectiveCount > snapshot.maxCardsPerPlayer) {
    throw new ApiError(400, "CARD_LIMIT", "Card limit exceeded for this round");
  }

  const existingRows = db()
    .prepare("SELECT cardNumber FROM BingoCard WHERE roundId = ? AND cardNumber IS NOT NULL")
    .all(roundId) as Array<{ cardNumber: number }>;
  const taken = new Set(existingRows.map((r) => r.cardNumber));

  let assignedNumbers: number[] = [];
  if (requestedCardNumbers && requestedCardNumbers.length > 0) {
    const uniqueReq = Array.from(new Set(requestedCardNumbers));
    if (uniqueReq.length !== requestedCardNumbers.length) {
      throw new ApiError(400, "DUPLICATE_SLOT", "Duplicate card slot numbers selected");
    }
    for (const num of uniqueReq) {
      if (!Number.isInteger(num) || num < 1 || num > TOTAL_CARD_SLOTS) {
        throw new ApiError(400, "INVALID_SLOT", `Card number must be between 1 and ${TOTAL_CARD_SLOTS}`);
      }
      if (taken.has(num)) {
        throw new ApiError(409, "SLOT_TAKEN", `Card No #${num} is already taken`);
      }
    }
    assignedNumbers = uniqueReq;
  } else {
    const openSlots: number[] = [];
    for (let s = 1; s <= TOTAL_CARD_SLOTS; s++) {
      if (!taken.has(s)) openSlots.push(s);
    }
    if (openSlots.length < effectiveCount) {
      throw new ApiError(409, "ROOM_FULL", "Not enough open card slots remaining in this round");
    }
    const shuffled = secureShuffle(openSlots);
    assignedNumbers = shuffled.slice(0, effectiveCount);
  }

  const total = snapshot.ticketPrice * effectiveCount;
  await postTransaction({
    type: "ticket",
    idempotencyKey,
    referenceType: "bingo_round",
    referenceId: roundId,
    metadata: { userId, count: effectiveCount, cardNumbers: assignedNumbers, ticketPrice: snapshot.ticketPrice },
    createdBy: userId,
    entries: [
      { accountCode: userAccountCode(userId), direction: "DEBIT", amount: total },
      { accountCode: roundPoolCode(roundId), direction: "CREDIT", amount: total },
    ],
  });

  const cards = [];
  for (const cardNum of assignedNumbers) {
    const grid = generateCardForSlot(roundId, cardNum);
    const id = newId();
    const numbers = JSON.stringify(grid);
    db()
      .prepare("INSERT INTO BingoCard (id, roundId, userId, cardNumber, numbers) VALUES (?, ?, ?, ?, ?)")
      .run(id, roundId, userId, cardNum, numbers);
    cards.push(
      db().prepare("SELECT * FROM BingoCard WHERE id = ?").get(id) as {
        id: string;
        cardNumber: number;
        numbers: string;
        userId: string;
      },
    );
  }

  const players = db()
    .prepare("SELECT COUNT(DISTINCT userId) AS cnt FROM BingoCard WHERE roundId = ?")
    .get(roundId) as { cnt: number };

  db()
    .prepare("UPDATE BingoRound SET pool = pool + ?, playerCount = ?, updatedAt = ? WHERE id = ?")
    .run(total, players.cnt, nowIso(), roundId);

  return cards;
}

export async function startDrawing(roundId: string) {
  const round = db().prepare("SELECT * FROM BingoRound WHERE id = ?").get(roundId) as RoundRow | undefined;
  if (!round) throw new ApiError(404, "ROUND_NOT_FOUND", "Round not found");
  if (round.status !== "lobby") throw new ApiError(400, "INVALID_STATE", "Round is not in lobby");
  const snapshot = JSON.parse(round.settingsSnapshot) as { minPlayers: number };
  if (round.playerCount < snapshot.minPlayers) {
    await cancelAndRefund(roundId);
    throw new ApiError(400, "MIN_PLAYERS_NOT_REACHED", "Minimum players not reached — round cancelled and refunded");
  }
  db()
    .prepare("UPDATE BingoRound SET status = 'drawing', startsAt = ?, updatedAt = ? WHERE id = ?")
    .run(nowIso(), nowIso(), roundId);
}

export async function cancelAndRefund(roundId: string) {
  const round = db().prepare("SELECT * FROM BingoRound WHERE id = ?").get(roundId) as RoundRow | undefined;
  if (!round || round.status === "cancelled") return;
  const snapshot = JSON.parse(round.settingsSnapshot) as { ticketPrice: number };
  const cards = db().prepare("SELECT userId FROM BingoCard WHERE roundId = ?").all(roundId) as { userId: string }[];
  const byUser = new Map<string, number>();
  for (const c of cards) byUser.set(c.userId, (byUser.get(c.userId) ?? 0) + 1);
  for (const [userId, n] of byUser) {
    const amount = n * snapshot.ticketPrice;
    await postTransaction({
      type: "refund",
      idempotencyKey: `refund:${roundId}:${userId}`,
      referenceType: "bingo_round",
      referenceId: roundId,
      metadata: { userId },
      entries: [
        { accountCode: roundPoolCode(roundId), direction: "DEBIT", amount },
        { accountCode: userAccountCode(userId), direction: "CREDIT", amount },
      ],
    });
  }
  db().prepare("UPDATE BingoRound SET status = 'cancelled', pool = 0, updatedAt = ? WHERE id = ?").run(nowIso(), roundId);
}

export async function drawNext(roundId: string, emit?: (event: string, payload: unknown) => void) {
  const round = db().prepare("SELECT * FROM BingoRound WHERE id = ?").get(roundId) as RoundRow | undefined;
  if (!round || round.status !== "drawing") return null;
  const drawn: number[] = JSON.parse(round.drawnNumbers);
  if (drawn.length >= 75) {
    await settleRound(roundId, emit);
    return null;
  }

  const order = createDrawOrder(round.serverSeed ?? "");
  const ball = order[drawn.length];
  const nextDrawn = [...drawn, ball];
  const drawIndex = nextDrawn.length;

  db()
    .prepare("INSERT INTO BingoDraw (id, roundId, drawIndex, ballNumber) VALUES (?, ?, ?, ?)")
    .run(newId(), roundId, drawIndex, ball);
  db()
    .prepare("UPDATE BingoRound SET drawnNumbers = ?, currentBall = ?, updatedAt = ? WHERE id = ?")
    .run(JSON.stringify(nextDrawn), ball, nowIso(), roundId);

  emit?.("number:drawn", { roundId, ball, drawn: nextDrawn, drawIndex, seq: drawIndex });

  const snapshot = JSON.parse(round.settingsSnapshot) as { stages: BingoStage[] };
  const drawnSet = new Set(nextDrawn);
  const cards = db().prepare("SELECT * FROM BingoCard WHERE roundId = ?").all(roundId) as Array<{
    id: string;
    userId: string;
    numbers: string;
    isWinner: number;
    winningStage: string | null;
  }>;

  // Determine which stages haven't been won yet (first draw index where a stage hits wins that stage).
  const alreadyWonStages = new Set(cards.filter((c) => c.isWinner).map((c) => c.winningStage));
  for (const stage of snapshot.stages) {
    if (alreadyWonStages.has(stage.name)) continue;
    for (const card of cards) {
      if (card.isWinner) continue;
      const grid = JSON.parse(card.numbers) as (number | null)[][];
      if (checkWin(grid, drawnSet, stage.name)) {
        db()
          .prepare("UPDATE BingoCard SET isWinner = 1, winningStage = ? WHERE id = ?")
          .run(stage.name, card.id);
        card.isWinner = 1;
        card.winningStage = stage.name;
        emit?.("player:won", { roundId, cardId: card.id, userId: card.userId, stage: stage.name, ball, seq: drawIndex });
      }
    }
  }

  const wonStages = new Set(cards.filter((c) => c.isWinner).map((c) => c.winningStage));
  const allWon = snapshot.stages.every((s) => wonStages.has(s.name));
  if (allWon || nextDrawn.length >= 75) {
    await settleRound(roundId, emit);
  }
  return ball;
}

export async function settleRound(roundId: string, emit?: (event: string, payload: unknown) => void) {
  const round = db().prepare("SELECT * FROM BingoRound WHERE id = ?").get(roundId) as RoundRow | undefined;
  if (!round || round.status === "settled") return;

  const snapshot = JSON.parse(round.settingsSnapshot) as {
    ticketPrice: number;
    houseBps: number;
    stages: BingoStage[];
  };
  const cards = db().prepare("SELECT * FROM BingoCard WHERE roundId = ?").all(roundId) as Array<{
    id: string;
    userId: string;
    isWinner: number;
    winningStage: string | null;
  }>;
  const winners = cards.filter((c) => c.isWinner);
  const winnersPerStage: Record<string, number> = {};
  for (const w of winners) {
    if (w.winningStage) winnersPerStage[w.winningStage] = (winnersPerStage[w.winningStage] ?? 0) + 1;
  }

  const calc = computeSettlement({
    cardsSold: cards.length,
    ticketPrice: snapshot.ticketPrice,
    houseBps: snapshot.houseBps,
    stages: snapshot.stages,
    winnersPerStage,
  });

  for (const stage of snapshot.stages) {
    const stageCalc = calc.stagePrizes[stage.name];
    const stageWinners = winners.filter((w) => w.winningStage === stage.name);
    for (const w of stageWinners) {
      const prize = stageCalc.perWinner;
      if (prize <= 0) continue;
      await postTransaction({
        type: "prize",
        idempotencyKey: `prize:${roundId}:${w.id}`,
        referenceType: "bingo_round",
        referenceId: roundId,
        metadata: { userId: w.userId, stage: stage.name },
        entries: [
          { accountCode: roundPoolCode(roundId), direction: "DEBIT", amount: prize },
          { accountCode: userAccountCode(w.userId), direction: "CREDIT", amount: prize },
        ],
      });
      db()
        .prepare("INSERT INTO BingoWinner (id, roundId, cardId, userId, stage, prize) VALUES (?, ?, ?, ?, ?, ?)")
        .run(newId(), roundId, w.id, w.userId, stage.name, prize);
    }
    if (stageCalc.remainder > 0) {
      await postTransaction({
        type: "commission",
        idempotencyKey: `house-remainder:${roundId}:${stage.name}`,
        referenceType: "bingo_round",
        referenceId: roundId,
        entries: [
          { accountCode: roundPoolCode(roundId), direction: "DEBIT", amount: stageCalc.remainder },
          { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount: stageCalc.remainder },
        ],
      });
    }
  }

  if (calc.houseFee > 0) {
    await postTransaction({
      type: "commission",
      idempotencyKey: `house-fee:${roundId}`,
      referenceType: "bingo_round",
      referenceId: roundId,
      entries: [
        { accountCode: roundPoolCode(roundId), direction: "DEBIT", amount: calc.houseFee },
        { accountCode: HOUSE_REVENUE, direction: "CREDIT", amount: calc.houseFee },
      ],
    });
  }

  db()
    .prepare("UPDATE BingoRound SET status = 'settled', endsAt = ?, pool = 0, updatedAt = ? WHERE id = ?")
    .run(nowIso(), nowIso(), roundId);

  emit?.("round:finished", { roundId, gross: calc.gross, houseFee: calc.houseFee, net: calc.net, winners: winners.length });
}
