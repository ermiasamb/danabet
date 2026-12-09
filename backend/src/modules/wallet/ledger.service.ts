import { db, newId, nowIso, tx } from "../../db";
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

function ensureAccount(code: string, type: string, name: string): { id: string; code: string } {
  const existing = db().prepare("SELECT id, code FROM LedgerAccount WHERE code = ?").get(code) as
    | { id: string; code: string }
    | undefined;
  if (existing) return existing;
  const id = newId();
  db()
    .prepare("INSERT OR IGNORE INTO LedgerAccount (id, code, type, name) VALUES (?, ?, ?, ?)")
    .run(id, code, type, name);
  return db().prepare("SELECT id, code FROM LedgerAccount WHERE code = ?").get(code) as { id: string; code: string };
}

export async function ensureUserWallet(userId: string): Promise<WalletRow> {
  const conn = db();
  const existing = conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as WalletRow | undefined;
  if (!existing) {
    conn
      .prepare("INSERT OR IGNORE INTO Wallet (id, userId, currency, balance, lockedBalance, version) VALUES (?, ?, 'ETB', 0, 0, 0)")
      .run(newId(), userId);
  }
  ensureAccount(userAccountCode(userId), "user", `User ${userId}`);
  return conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as unknown as WalletRow;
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

  return tx((conn) => {
    const dup = conn.prepare("SELECT * FROM LedgerTransaction WHERE idempotencyKey = ?").get(input.idempotencyKey) as
      | { id: string; type: string; idempotencyKey: string }
      | undefined;
    if (dup) {
      const entries = conn.prepare("SELECT * FROM LedgerEntry WHERE transactionId = ?").all(dup.id);
      return { ...dup, entries };
    }

    if (input.unlockBeforeDebit) {
      const w = conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(input.unlockBeforeDebit.userId) as WalletRow | undefined;
      if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
      if (w.lockedBalance < input.unlockBeforeDebit.amount) {
        throw new ApiError(400, "LOCK_MISMATCH", "Locked balance mismatch");
      }
      conn
        .prepare("UPDATE Wallet SET lockedBalance = lockedBalance - ?, version = version + 1, updatedAt = ? WHERE userId = ?")
        .run(input.unlockBeforeDebit.amount, nowIso(), input.unlockBeforeDebit.userId);
    }

    ensureAccount(HOUSE_REVENUE, "house", "House Revenue");
    ensureAccount(COMPANY_BANK, "company", "Company Bank");
    ensureAccount(BONUS_LIABILITY, "bonus", "Bonus Liability");
    for (const e of input.entries) {
      const type = e.accountCode.startsWith("USER:")
        ? "user"
        : e.accountCode.startsWith("AGENT_FLOAT:")
          ? "agent"
          : e.accountCode.startsWith("ROUND_POOL:")
            ? "pool"
            : "house";
      ensureAccount(e.accountCode, type, e.accountCode);
    }

    const txId = newId();
    conn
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
      const account = conn.prepare("SELECT id FROM LedgerAccount WHERE code = ?").get(entry.accountCode) as { id: string };
      const agg = conn
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS bal
           FROM LedgerEntry WHERE accountId = ?`,
        )
        .get(account.id) as { bal: number };

      const delta = entry.direction === "CREDIT" ? entry.amount : -entry.amount;
      const balanceAfter = agg.bal + delta;

      if (entry.accountCode.startsWith("USER:") && balanceAfter < 0) {
        throw new ApiError(400, "INSUFFICIENT_FUNDS", "Insufficient funds");
      }

      conn
        .prepare(
          `INSERT INTO LedgerEntry (id, transactionId, accountId, direction, amount, balanceAfter)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(newId(), txId, account.id, entry.direction, entry.amount, balanceAfter);

      if (entry.accountCode.startsWith("USER:")) {
        const userId = entry.accountCode.slice("USER:".length);
        const wallet = conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as WalletRow | undefined;
        if (!wallet) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
        const newBalance = wallet.balance + delta;
        if (newBalance < 0 || newBalance < wallet.lockedBalance) {
          throw new ApiError(400, "INSUFFICIENT_FUNDS", "Insufficient spendable funds");
        }
        conn
          .prepare("UPDATE Wallet SET balance = ?, version = version + 1, updatedAt = ? WHERE userId = ?")
          .run(newBalance, nowIso(), userId);
      }
    }

    const created = conn.prepare("SELECT * FROM LedgerTransaction WHERE id = ?").get(txId) as Record<string, unknown>;
    const entries = conn.prepare("SELECT * FROM LedgerEntry WHERE transactionId = ?").all(txId);
    return { ...created, entries };
  });
}

export async function lockFunds(userId: string, amount: number) {
  assertSantim(amount, "amount");
  if (amount <= 0) throw new ApiError(400, "INVALID_AMOUNT", "Amount must be positive");
  return tx((conn) => {
    const w = conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as WalletRow | undefined;
    if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
    if (w.balance - w.lockedBalance < amount) {
      throw new ApiError(400, "INSUFFICIENT_FUNDS", "Insufficient spendable funds");
    }
    conn
      .prepare("UPDATE Wallet SET lockedBalance = lockedBalance + ?, version = version + 1, updatedAt = ? WHERE userId = ?")
      .run(amount, nowIso(), userId);
    return conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as unknown as WalletRow;
  });
}

export async function releaseLock(userId: string, amount: number) {
  return tx((conn) => {
    const w = conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as WalletRow | undefined;
    if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
    if (w.lockedBalance < amount) throw new ApiError(400, "LOCK_MISMATCH", "Locked balance mismatch");
    conn
      .prepare("UPDATE Wallet SET lockedBalance = lockedBalance - ?, version = version + 1, updatedAt = ? WHERE userId = ?")
      .run(amount, nowIso(), userId);
    return conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as unknown as WalletRow;
  });
}

export async function consumeLock(userId: string, amount: number) {
  return tx((conn) => {
    const w = conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as WalletRow | undefined;
    if (!w) throw new ApiError(404, "WALLET_NOT_FOUND", "Wallet not found");
    if (w.lockedBalance < amount || w.balance < amount) {
      throw new ApiError(400, "LOCK_MISMATCH", "Locked balance mismatch");
    }
    conn
      .prepare(
        "UPDATE Wallet SET balance = balance - ?, lockedBalance = lockedBalance - ?, version = version + 1, updatedAt = ? WHERE userId = ?",
      )
      .run(amount, amount, nowIso(), userId);
    return conn.prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as unknown as WalletRow;
  });
}

export async function verifyZeroSum() {
  const row = db()
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS total,
              (SELECT COUNT(*) FROM LedgerAccount) AS accounts
       FROM LedgerEntry`,
    )
    .get() as { total: number; accounts: number };
  return { total: row.total, balanced: row.total === 0, accounts: row.accounts };
}

export async function verifyWalletDrift(userId: string) {
  const wallet = db().prepare("SELECT * FROM Wallet WHERE userId = ?").get(userId) as WalletRow | undefined;
  if (!wallet) return { drift: 0, ok: true };
  const account = db().prepare("SELECT id FROM LedgerAccount WHERE code = ?").get(userAccountCode(userId)) as
    | { id: string }
    | undefined;
  if (!account) return { projected: 0, cached: wallet.balance, drift: wallet.balance, ok: wallet.balance === 0 };
  const agg = db()
    .prepare("SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS bal FROM LedgerEntry WHERE accountId = ?")
    .get(account.id) as { bal: number };
  return { projected: agg.bal, cached: wallet.balance, drift: wallet.balance - agg.bal, ok: wallet.balance === agg.bal };
}
