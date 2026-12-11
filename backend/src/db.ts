import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import mysql from "mysql2/promise";

const nodeRequire = createRequire(__filename);
const { DatabaseSync } = nodeRequire("node:" + "sqlite") as {
  DatabaseSync: new (path: string) => DatabaseSyncType;
};

export type DbDriver = "sqlite" | "mysql";

export interface PreparedQuery {
  get<T = Record<string, unknown>>(...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(...params: unknown[]): Promise<T[]>;
  run(...params: unknown[]): Promise<{ changes: number }>;
}

export interface DbConn {
  readonly driver: DbDriver;
  prepare(sql: string): PreparedQuery;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

type BindParam = string | number | bigint | Uint8Array | null;

function normalizeParams(params: unknown[]): BindParam[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    if (p instanceof Date) return p.toISOString();
    return p as BindParam;
  });
}

function translateMysqlSql(sql: string): string {
  // Normalize SQLite INSERT OR IGNORE -> MySQL INSERT IGNORE safely
  return sql.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, "INSERT IGNORE INTO");
}

function wrapSqlite(raw: DatabaseSyncType): DbConn {
  return {
    driver: "sqlite",
    prepare(sql: string): PreparedQuery {
      const stmt = raw.prepare(sql);
      return {
        async get<T = Record<string, unknown>>(...params: unknown[]) {
          return stmt.get(...normalizeParams(params)) as T | undefined;
        },
        async all<T = Record<string, unknown>>(...params: unknown[]) {
          return stmt.all(...normalizeParams(params)) as unknown as T[];
        },
        async run(...params: unknown[]) {
          const info = stmt.run(...normalizeParams(params));
          return { changes: Number(info.changes ?? 0) };
        },
      };
    },
    async exec(sql: string) {
      raw.exec(sql);
    },
    async close() {
      raw.close();
    },
  };
}

function wrapMysqlQueryable(
  queryable: mysql.Pool | mysql.PoolConnection,
  onClose?: () => Promise<void>,
): DbConn {
  return {
    driver: "mysql",
    prepare(sql: string): PreparedQuery {
      const mysqlSql = translateMysqlSql(sql);
      return {
        async get<T = Record<string, unknown>>(...params: unknown[]) {
          const [rows] = await queryable.execute(mysqlSql, normalizeParams(params));
          const arr = Array.isArray(rows) ? (rows as T[]) : [];
          return arr[0];
        },
        async all<T = Record<string, unknown>>(...params: unknown[]) {
          const [rows] = await queryable.execute(mysqlSql, normalizeParams(params));
          return Array.isArray(rows) ? (rows as T[]) : [];
        },
        async run(...params: unknown[]) {
          const [res] = await queryable.execute(mysqlSql, normalizeParams(params));
          const header = res as mysql.ResultSetHeader;
          return { changes: Number(header?.affectedRows ?? 0) };
        },
      };
    },
    async exec(sql: string) {
      await queryable.query(sql);
    },
    async close() {
      if (onClose) await onClose();
    },
  };
}

let _driver: DbDriver = "sqlite";
let _sqliteRaw: DatabaseSyncType | null = null;
let _mysqlPool: mysql.Pool | null = null;
let _rootConn: DbConn | null = null;

const txStorage = new AsyncLocalStorage<DbConn>();

function resolveTarget(customUrl?: string): { driver: DbDriver; target: string } {
  const url = customUrl ?? process.env.DATABASE_URL ?? "file:./dev.db";
  if (url.startsWith("mysql://") || url.startsWith("mysql2://")) {
    return { driver: "mysql", target: url.replace(/^mysql2:\/\//, "mysql://") };
  }
  if (url === ":memory:" || url === "file::memory:") {
    return { driver: "sqlite", target: ":memory:" };
  }
  const stripped = url.startsWith("file:") ? url.slice(5) : url;
  return {
    driver: "sqlite",
    target: path.isAbsolute(stripped) ? stripped : path.resolve(process.cwd(), stripped),
  };
}

function findSchemaFile(filename: string): string {
  const local = path.resolve(__dirname, filename);
  if (fs.existsSync(local)) return local;
  return path.resolve(process.cwd(), "src", filename);
}

export async function closeDb(): Promise<void> {
  if (_sqliteRaw) {
    try { _sqliteRaw.close(); } catch { /* ignore */ }
    _sqliteRaw = null;
  }
  if (_mysqlPool) {
    try { await _mysqlPool.end(); } catch { /* ignore */ }
    _mysqlPool = null;
  }
  _rootConn = null;
}

function initSqliteSync(dbPath: string): DbConn {
  if (_sqliteRaw) {
    try { _sqliteRaw.close(); } catch { /* ignore */ }
    _sqliteRaw = null;
  }
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const raw = new DatabaseSync(dbPath);
  const hasBingoCard = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='BingoCard'").get();
  if (hasBingoCard) {
    const cols = raw.prepare("PRAGMA table_info(BingoCard)").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "cardNumber")) {
      raw.exec("ALTER TABLE BingoCard ADD COLUMN cardNumber INTEGER");
    }
  }
  const hasAuditLog = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='AuditLog'").get();
  if (hasAuditLog) {
    const cols = raw.prepare("PRAGMA table_info(AuditLog)").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "prevHash")) {
      raw.exec("ALTER TABLE AuditLog ADD COLUMN prevHash TEXT");
    }
    if (!cols.some((c) => c.name === "entryHash")) {
      raw.exec("ALTER TABLE AuditLog ADD COLUMN entryHash TEXT");
    }
  }
  const sql = fs.readFileSync(findSchemaFile("schema.sql"), "utf8");
  raw.exec(sql);
  if (dbPath !== ":memory:") {
    try { raw.exec("PRAGMA mmap_size = 268435456;"); } catch { /* ignore */ }
  }
  _driver = "sqlite";
  _sqliteRaw = raw;
  _rootConn = wrapSqlite(raw);
  return _rootConn;
}

export async function initDb(customPathOrUrl?: string): Promise<DbConn> {
  if (_rootConn && !customPathOrUrl) return _rootConn;
  if (_rootConn && customPathOrUrl) {
    await closeDb();
  }

  const { driver, target } = resolveTarget(customPathOrUrl);
  if (driver === "sqlite") {
    return initSqliteSync(target);
  }

  // MySQL 8+ async connection pool + schema initialization
  const parsed = new URL(target);
  const poolLimit = Math.max(4, Number(process.env.MYSQL_POOL_SIZE || 20));
  const commonOpts: mysql.PoolOptions = {
    host: parsed.hostname || "127.0.0.1",
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username || "root"),
    password: decodeURIComponent(parsed.password || ""),
    database: parsed.pathname.replace(/^\//, "") || "danabet",
    waitForConnections: true,
    connectionLimit: poolLimit,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    supportBigNumbers: true,
    bigNumberStrings: false,
    timezone: "Z",
    charset: "utf8mb4",
  };

  // Run idempotent DDL on a dedicated connection with multipleStatements enabled + advisory lock for cluster boot safety
  const setupConn = await mysql.createConnection({ ...commonOpts, multipleStatements: true });
  try {
    await setupConn.query("SELECT GET_LOCK('danabet_schema_init', 30)");
    try {
      const sql = fs.readFileSync(findSchemaFile("schema.mysql.sql"), "utf8");
      await setupConn.query(sql);
    } finally {
      await setupConn.query("SELECT RELEASE_LOCK('danabet_schema_init')").catch(() => {});
    }
  } finally {
    await setupConn.end();
  }

  _mysqlPool = mysql.createPool(commonOpts);
  await _mysqlPool.query("SELECT 1");
  _driver = "mysql";
  _rootConn = wrapMysqlQueryable(_mysqlPool, async () => {
    if (_mysqlPool) {
      await _mysqlPool.end();
      _mysqlPool = null;
    }
  });
  return _rootConn;
}

export function db(): DbConn {
  const activeTx = txStorage.getStore();
  if (activeTx) return activeTx;
  if (_rootConn) return _rootConn;
  // Auto-init SQLite synchronously if called before async initDb()
  const { driver, target } = resolveTarget();
  if (driver === "sqlite") {
    return initSqliteSync(target);
  }
  throw new Error("MySQL database not initialized yet — call await initDb() on startup");
}

export function dbDriver(): DbDriver {
  return _driver;
}

export function forUpdate(selectSql: string): string {
  return _driver === "mysql" ? `${selectSql} FOR UPDATE` : selectSql;
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Serialized ACID transaction:
 * - SQLite: BEGIN IMMEDIATE with AsyncLocalStorage nesting reuse.
 * - MySQL: PoolConnection.beginTransaction() with AsyncLocalStorage so all nested db() calls share the same tx connection & row locks.
 */
export async function tx<T>(fn: (conn: DbConn) => Promise<T> | T): Promise<T> {
  const existing = txStorage.getStore();
  if (existing) {
    return fn(existing);
  }

  const root = db();
  if (root.driver === "sqlite") {
    await root.exec("BEGIN IMMEDIATE");
    return txStorage.run(root, async () => {
      try {
        const res = await fn(root);
        await root.exec("COMMIT");
        return res;
      } catch (err) {
        try { await root.exec("ROLLBACK"); } catch { /* ignore */ }
        throw err;
      }
    });
  }

  if (!_mysqlPool) throw new Error("MySQL pool is not initialized");
  const rawConn = await _mysqlPool.getConnection();
  const txConn = wrapMysqlQueryable(rawConn);
  await rawConn.beginTransaction();
  return txStorage.run(txConn, async () => {
    try {
      const res = await fn(txConn);
      await rawConn.commit();
      return res;
    } catch (err) {
      try { await rawConn.rollback(); } catch { /* ignore */ }
      throw err;
    } finally {
      rawConn.release();
    }
  });
}

export async function runDbMaintenance(): Promise<{ purgedIdemp: number; purgedOtp: number }> {
  const conn = db();
  const now = nowIso();
  const idempRes = await conn.prepare("DELETE FROM IdempotencyKey WHERE expiresAt < ?").run(now);
  const otpRes = await conn.prepare("DELETE FROM OtpCode WHERE expiresAt < ?").run(now);
  if (conn.driver === "sqlite") {
    try {
      await conn.exec("PRAGMA optimize;");
    } catch {
      /* ignore */
    }
  }
  return {
    purgedIdemp: idempRes.changes,
    purgedOtp: otpRes.changes,
  };
}
