import type { Request, Response, NextFunction } from "express";
import { db, dbDriver, newId } from "../db";
import { ApiError } from "../utils/http";

export async function requireIdempotencyKey(req: Request, res: Response, next: NextFunction) {
  try {
    const key = req.headers["idempotency-key"] as string | undefined;
    if (!key) throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key header is required");
    if (key.length < 8 || key.length > 128) {
      throw new ApiError(400, "IDEMPOTENCY_KEY_INVALID", "Idempotency-Key must be 8-128 chars");
    }
    const existing = await db()
      .prepare("SELECT response FROM IdempotencyKey WHERE `key` = ?")
      .get<{ response: string | null }>(key);
    if (existing?.response) {
      res.setHeader("Idempotency-Replayed", "true");
      res.status(200).json(JSON.parse(existing.response));
      return;
    }
    (req as Request & { idempotencyKey?: string }).idempotencyKey = key;
    next();
  } catch (err) {
    next(err);
  }
}

export async function saveIdempotencyResponse(req: Request, body: unknown) {
  const key = (req as Request & { idempotencyKey?: string }).idempotencyKey;
  if (!key) return;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const payload = JSON.stringify(body);
  const endpoint = `${req.method} ${req.path}`;
  if (dbDriver() === "mysql") {
    await db()
      .prepare(
        `INSERT INTO IdempotencyKey (id, \`key\`, userId, endpoint, response, expiresAt)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE response = VALUES(response)`,
      )
      .run(newId(), key, req.auth?.sub ?? null, endpoint, payload, expiresAt);
  } else {
    await db()
      .prepare(
        `INSERT INTO IdempotencyKey (id, \`key\`, userId, endpoint, response, expiresAt)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(\`key\`) DO UPDATE SET response = excluded.response`,
      )
      .run(newId(), key, req.auth?.sub ?? null, endpoint, payload, expiresAt);
  }
}
