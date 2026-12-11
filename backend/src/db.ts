import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const nodeRequire = createRequire(__filename);
const { DatabaseSync } = nodeRequire("node:" + "sqlite") as {
  DatabaseSync: new (path: string) => DatabaseSyncType;
};

let _db: DatabaseSyncType | null = null;
let _inTx = false;

function resolveDbPath(): string {
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  if (url === ":memory:" || url === "file::memory:") return ":memory:";
  const stripped = url.startsWith("file:") ? url.slice(5) : url;
  return path.isAbsolute(stripped) ? stripped : path.resolve(process.cwd(), stripped);
}

export function initDb(customPath?: string): DatabaseSyncType {
  if (_db && !customPath) return _db;
  if (_db && customPath) {
    try { _db.close(); } catch { /* ignore */ }
    _db = null;
  }
  const dbPath = customPath ?? resolveDbPath();
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  const localSchema = path.resolve(__dirname, "schema.sql");
  const schemaPath = fs.existsSync(localSchema) ? localSchema : path.resolve(process.cwd(), "src/schema.sql");
  const hasBingoCard = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='BingoCard'").get();
  if (hasBingoCard) {
    const cols = db.prepare("PRAGMA table_info(BingoCard)").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "cardNumber")) {
      db.exec("ALTER TABLE BingoCard ADD COLUMN cardNumber INTEGER");
    }
  }
  const hasAuditLog = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='AuditLog'").get();
  if (hasAuditLog) {
    const cols = db.prepare("PRAGMA table_info(AuditLog)").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "prevHash")) {
      db.exec("ALTER TABLE AuditLog ADD COLUMN prevHash TEXT");
    }
    if (!cols.some((c) => c.name === "entryHash")) {
      db.exec("ALTER TABLE AuditLog ADD COLUMN entryHash TEXT");
    }
  }
  const sql = fs.readFileSync(schemaPath, "utf8");
  db.exec(sql);
  if (dbPath !== ":memory:") {
    try { db.exec("PRAGMA mmap_size = 268435456;"); } catch { /* ignore */ }
  }
  _db = db;
  return db;
}

export function runDbMaintenance(): { purgedIdemp: number; purgedOtp: number } {
  const conn = db();
  const now = nowIso();
  const idempRes = conn.prepare("DELETE FROM IdempotencyKey WHERE expiresAt < ?").run(now);
  const otpRes = conn.prepare("DELETE FROM OtpCode WHERE expiresAt < ?").run(now);
  try {
    conn.exec("PRAGMA optimize;");
  } catch {
    /* ignore */
  }
  return {
    purgedIdemp: Number(idempRes.changes ?? 0),
    purgedOtp: Number(otpRes.changes ?? 0),
  };
}

export function db(): DatabaseSyncType {
  return _db ?? initDb();
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Serialized ACID transaction using BEGIN IMMEDIATE (prevents concurrent write races).
 * Supports nested calls cleanly by reusing the active transaction.
 */
export function tx<T>(fn: (conn: DatabaseSyncType) => T): T {
  const conn = db();
  if (_inTx) return fn(conn);
  conn.exec("BEGIN IMMEDIATE");
  _inTx = true;
  try {
    const res = fn(conn);
    conn.exec("COMMIT");
    return res;
  } catch (err) {
    try { conn.exec("ROLLBACK"); } catch { /* ignore */ }
    throw err;
  } finally {
    _inTx = false;
  }
}
