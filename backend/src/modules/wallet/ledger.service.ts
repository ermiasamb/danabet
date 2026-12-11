import { db, forUpdate, newId, nowIso, tx, type DbConn } from "../../db";
import { ApiError } from "../../utils/http";
import { assertSantim } from "../../utils/money";

export type LedgerDirection = "DEBIT" | "CREDIT";

export interface LedgerEntryInput {
  accountCode: string;
  direction: LedgerDirection;
  amount: number;
}

export interface PostTransactionInput {
  type: string;
  idempotencyKey: string;
  referenceType?: string;
  referenceId?: string;
  metadata?: Record<string, unknown>;
  createdBy?: string;
  unlockBeforeDebit?: { userId: string; amount: number };
  entries: LedgerEntryInput[];
}

export interface WalletRow {
  id: string;
  userId: string;
  currency: string;
  balance: number;
  lockedBalance: number;
  version: number;
}

export function userAccountCode(userId: string): string {
  return `USER:${userId}`;
}
export function agentFloatCode(agentId: string): string {
  return `AGENT_FLOAT:${agentId}`;
}
export function roundPoolCode(roundId: string): string {
  return `ROUND_POOL:${roundId}`;
}
export const HOUSE_REVENUE = "HOUSE_REVENUE";
export const COMPANY_BANK = "COMPANY_BANK";
export const BONUS_LIABILITY = "BONUS_LIABILITY";

async function ensureAccount(conn: DbConn, code: string, type: string, name: string): Promise<{ id: string; code: string }> {
  const existing = await conn.prepare("SELECT id, code FROM LedgerAccount WHERE code = ?").get<{ id: string; code: string }>(code);
  if (existing) return existing;
  const id = newId();
  await conn
    .prepare("INSERT OR IGNORE INTO LedgerAccount (id, code, type, name) VALUES (?, ?, ?, ?)")
    .run(id, code, type, name);
  return (await conn.prepare("SELECT id, code FROM LedgerAccount WHERE code = ?").get<{ id: string; code: string }>(code))!;
}

export async function ensureUserWallet(userId: string): Promise<WalletRow> {
  const conn = db();
  const existing = await conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get<WalletRow>(userId);
  if (!existing) {
    await conn
      .prepare("INSERT OR IGNORE INTO Wallet (id, userId, currency, balance, lockedBalance, version) VALUES (?, ?, 'ETB', 0, 0, 0)")
      .run(newId(), userId);
  }
  await ensureAccount(conn, userAccountCode(userId), "user", `User ${userId}`);
  return (await conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get<WalletRow>(userId))!;
}

export async function getWallet(userId: string): Promise<WalletRow> {
  return ensureUserWallet(userId);
}

export async function getSpendable(userId: string): Promise<number> {
  const w = await getWallet(userId);
  return w.balance - w.lockedBalance;
}

export async function postTransaction(input: PostTransactionInput) {
  assertSantim(
    input.entries.reduce((s, e) => s + e.amount, 0),
    "total",
  );
  if (input.entries.length < 2) {
    throw new ApiError(400, "LEDGER_UNBALANCED", "Transaction needs at least 2 entries");
  }
  const debits = input.entries.filter((e) => e.direction === "DEBIT").reduce((s, e) => s + e.amount, 0);
  const credits = input.entries.filter((e) => e.direction === "CREDIT").reduce((s, e) => s + e.amount, 0);
  if (debits !== credits) {
    throw new ApiError(400, "LEDGER_UNBALANCED", `Debits (${debits}) must equal credits (${credits})`);
  }
  for (const e of input.entries) {
    if (!Number.isInteger(e.amount) || e.amount <= 0) {
      throw new ApiError(400, "LEDGER_INVALID_AMOUNT", "Entry amount must be a positive integer (santim)");
    }
  }

  return tx(async (conn) => {
    const dup = await conn
      .prepare("SELECT * FROM LedgerTransaction WHERE idempotencyKey = ?")
      .get<{ id: string; type: string; idempotencyKey: string }>(input.idempotencyKey);
    if (dup) {
      const entries = await conn.prepare("SELECT * FROM LedgerEntry WHERE transactionId = ?").all(dup.id);
      return { ...dup, entries };
    }

    if (input.unlockBeforeDebit) {
      const w = await conn
        .prepare(forUpdate("SELECT * FROM Wallet WHERE userId = ?"))
        .get<WalletRow>(input.unlockBeforeDebit.userId);
      if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
      if (w.lockedBalance < input.unlockBeforeDebit.amount) {
        throw new ApiError(400, "LOCK_MISMATCH", "Locked balance mismatch");
      }
      await conn
        .prepare("UPDATE Wallet SET lockedBalance = lockedBalance - ?, version = version + 1, updatedAt = ? WHERE userId = ?")
        .run(input.unlockBeforeDebit.amount, nowIso(), input.unlockBeforeDebit.userId);
    }

    await ensureAccount(conn, HOUSE_REVENUE, "house", "House Revenue");
    await ensureAccount(conn, COMPANY_BANK, "company", "Company Bank");
    await ensureAccount(conn, BONUS_LIABILITY, "bonus", "Bonus Liability");
    for (const e of input.entries) {
      const type = e.accountCode.startsWith("USER:")
        ? "user"
        : e.accountCode.startsWith("AGENT_FLOAT:")
          ? "agent"
          : e.accountCode.startsWith("ROUND_POOL:")
            ? "pool"
            : "house";
      await ensureAccount(conn, e.accountCode, type, e.accountCode);
    }

    const txId = newId();
    await conn
      .prepare(
        `INSERT INTO LedgerTransaction (id, type, referenceType, referenceId, idempotencyKey, metadata, createdBy)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        txId,
        input.type,
        input.referenceType ?? null,
        input.referenceId ?? null,
        input.idempotencyKey,
        input.metadata ? JSON.stringify(input.metadata) : null,
        input.createdBy ?? null,
      );

    for (const entry of input.entries) {
      const account = (await conn.prepare("SELECT id FROM LedgerAccount WHERE code = ?").get<{ id: string }>(entry.accountCode))!;
      const agg = (await conn
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS bal
           FROM LedgerEntry WHERE accountId = ?`,
        )
        .get<{ bal: number }>(account.id))!;

      const delta = entry.direction === "CREDIT" ? entry.amount : -entry.amount;
      const balanceAfter = Number(agg.bal) + delta;

      if (entry.accountCode.startsWith("USER:") && balanceAfter < 0) {
        throw new ApiError(400, "INSUFFICIENT_FUNDS", "Insufficient funds");
      }

      await conn
        .prepare(
          `INSERT INTO LedgerEntry (id, transactionId, accountId, direction, amount, balanceAfter)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(newId(), txId, account.id, entry.direction, entry.amount, balanceAfter);

      if (entry.accountCode.startsWith("USER:")) {
        const userId = entry.accountCode.slice("USER:".length);
        const wallet = await conn.prepare(forUpdate("SELECT * FROM Wallet WHERE userId = ?")).get<WalletRow>(userId);
        if (!wallet) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
        const newBalance = Number(wallet.balance) + delta;
        if (newBalance < 0 || newBalance < Number(wallet.lockedBalance)) {
          throw new ApiError(400, "INSUFFICIENT_FUNDS", "Insufficient spendable funds");
        }
        await conn
          .prepare("UPDATE Wallet SET balance = ?, version = version + 1, updatedAt = ? WHERE userId = ?")
          .run(newBalance, nowIso(), userId);
      }
    }

    const created = (await conn.prepare("SELECT * FROM LedgerTransaction WHERE id = ?").get<Record<string, unknown>>(txId))!;
    const entries = await conn.prepare("SELECT * FROM LedgerEntry WHERE transactionId = ?").all(txId);
    return { ...created, entries };
  });
}

export async function lockFunds(userId: string, amount: number) {
  assertSantim(amount, "amount");
  if (amount <= 0) throw new ApiError(400, "INVALID_AMOUNT", "Amount must be positive");
  return tx(async (conn) => {
    const w = await conn.prepare(forUpdate("SELECT * FROM Wallet WHERE userId = ?")).get<WalletRow>(userId);
    if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
    if (w.balance - w.lockedBalance < amount) {
      throw new ApiError(400, "INSUFFICIENT_FUNDS", "Insufficient spendable funds");
    }
    await conn
      .prepare("UPDATE Wallet SET lockedBalance = lockedBalance + ?, version = version + 1, updatedAt = ? WHERE userId = ?")
      .run(amount, nowIso(), userId);
    return (await conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get<WalletRow>(userId))!;
  });
}

export async function releaseLock(userId: string, amount: number) {
  return tx(async (conn) => {
    const w = await conn.prepare(forUpdate("SELECT * FROM Wallet WHERE userId = ?")).get<WalletRow>(userId);
    if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
    if (w.lockedBalance < amount) throw new ApiError(400, "LOCK_MISMATCH", "Locked balance mismatch");
    await conn
      .prepare("UPDATE Wallet SET lockedBalance = lockedBalance - ?, version = version + 1, updatedAt = ? WHERE userId = ?")
      .run(amount, nowIso(), userId);
    return (await conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get<WalletRow>(userId))!;
  });
}

export async function consumeLock(userId: string, amount: number) {
  return tx(async (conn) => {
    const w = await conn.prepare(forUpdate("SELECT * FROM Wallet WHERE userId = ?")).get<WalletRow>(userId);
    if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
    if (w.lockedBalance < amount || w.balance < amount) {
      throw new ApiError(400, "LOCK_MISMATCH", "Locked balance mismatch");
    }
    await conn
      .prepare(
        "UPDATE Wallet SET balance = balance - ?, lockedBalance = lockedBalance - ?, version = version + 1, updatedAt = ? WHERE userId = ?",
      )
      .run(amount, amount, nowIso(), userId);
    return (await conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get<WalletRow>(userId))!;
  });
}

export async function verifyZeroSum() {
  const row = (await db()
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS total,
              (SELECT COUNT(*) FROM LedgerAccount) AS accounts
       FROM LedgerEntry`,
    )
    .get<{ total: number; accounts: number }>())!;
  return { total: Number(row.total), balanced: Number(row.total) === 0, accounts: Number(row.accounts) };
}

export async function verifyWalletDrift(userId: string) {
  const wallet = await db().prepare("SELECT * FROM Wallet WHERE userId = ?").get<WalletRow>(userId);
  if (!wallet) return { drift: 0, ok: true };
  const account = await db()
    .prepare("SELECT id FROM LedgerAccount WHERE code = ?")
    .get<{ id: string }>(userAccountCode(userId));
  if (!account) return { projected: 0, cached: wallet.balance, drift: wallet.balance, ok: wallet.balance === 0 };
  const agg = (await db()
    .prepare("SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS bal FROM LedgerEntry WHERE accountId = ?")
    .get<{ bal: number }>(account.id))!;
  const bal = Number(agg.bal);
  return { projected: bal, cached: wallet.balance, drift: wallet.balance - bal, ok: wallet.balance === bal };
}
