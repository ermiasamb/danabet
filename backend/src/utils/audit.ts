import crypto from "node:crypto";
import type { Request } from "express";
import { db, newId, nowIso } from "../db";

export type ActorType = "user" | "staff" | "system";

function computeAuditHash(payload: {
  prevHash: string;
  id: string;
  actorType: string;
  actorId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: string | null;
  after: string | null;
  createdAt: string;
}): string {
  const canonical = [
    payload.prevHash,
    payload.id,
    payload.actorType,
    payload.actorId ?? "",
    payload.action,
    payload.entityType ?? "",
    payload.entityId ?? "",
    payload.before ?? "",
    payload.after ?? "",
    payload.createdAt,
  ].join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export async function audit(params: {
  actorType: ActorType;
  actorId?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  req?: Request;
}) {
  const req = params.req as (Request & { requestId?: string }) | undefined;
  try {
    const conn = db();
    const id = newId();
    const createdAt = nowIso();
    const beforeStr = params.before !== undefined ? JSON.stringify(params.before) : null;
    const afterStr = params.after !== undefined ? JSON.stringify(params.after) : null;
    const last = conn
      .prepare("SELECT entryHash FROM AuditLog WHERE entryHash IS NOT NULL ORDER BY rowid DESC LIMIT 1")
      .get() as { entryHash: string } | undefined;
    const prevHash = last?.entryHash ?? "GENESIS";
    const entryHash = computeAuditHash({
      prevHash,
      id,
      actorType: params.actorType,
      actorId: params.actorId ?? null,
      action: params.action,
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
      before: beforeStr,
      after: afterStr,
      createdAt,
    });

    conn
      .prepare(
        `INSERT INTO AuditLog (id, actorType, actorId, action, entityType, entityId, before, after, ip, userAgent, requestId, prevHash, entryHash, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        params.actorType,
        params.actorId ?? null,
        params.action,
        params.entityType ?? null,
        params.entityId ?? null,
        beforeStr,
        afterStr,
        req?.ip ?? null,
        (req?.headers["user-agent"] as string) ?? null,
        req?.requestId ?? null,
        prevHash,
        entryHash,
        createdAt,
      );
  } catch (e) {
    console.error("audit failed", e);
  }
}

export function verifyAuditChain(limit = 5000): {
  valid: boolean;
  checked: number;
  legacyUnchained: number;
  brokenAtId?: string;
  reason?: string;
} {
  const rows = db()
    .prepare(
      `SELECT id, actorType, actorId, action, entityType, entityId, before, after, prevHash, entryHash, createdAt
       FROM AuditLog ORDER BY rowid ASC LIMIT ?`,
    )
    .all(limit) as Array<{
    id: string;
    actorType: string;
    actorId: string | null;
    action: string;
    entityType: string | null;
    entityId: string | null;
    before: string | null;
    after: string | null;
    prevHash: string | null;
    entryHash: string | null;
    createdAt: string;
  }>;

  let expectedPrev = "GENESIS";
  let checked = 0;
  let legacyUnchained = 0;

  for (const r of rows) {
    if (!r.entryHash) {
      legacyUnchained++;
      continue;
    }
    if (r.prevHash !== expectedPrev) {
      return { valid: false, checked, legacyUnchained, brokenAtId: r.id, reason: "prevHash chain mismatch" };
    }
    const recomputed = computeAuditHash({
      prevHash: r.prevHash,
      id: r.id,
      actorType: r.actorType,
      actorId: r.actorId,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
      createdAt: r.createdAt,
    });
    if (recomputed !== r.entryHash) {
      return { valid: false, checked, legacyUnchained, brokenAtId: r.id, reason: "entryHash payload mismatch" };
    }
    expectedPrev = r.entryHash;
    checked++;
  }
  return { valid: true, checked, legacyUnchained };
}
