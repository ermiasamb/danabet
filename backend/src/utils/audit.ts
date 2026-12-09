import type { Request } from "express";
import { db, newId } from "../db";

export type ActorType = "user" | "staff" | "system";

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
    db()
      .prepare(
        `INSERT INTO AuditLog (id, actorType, actorId, action, entityType, entityId, before, after, ip, userAgent, requestId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newId(),
        params.actorType,
        params.actorId ?? null,
        params.action,
        params.entityType ?? null,
        params.entityId ?? null,
        params.before !== undefined ? JSON.stringify(params.before) : null,
        params.after !== undefined ? JSON.stringify(params.after) : null,
        req?.ip ?? null,
        (req?.headers["user-agent"] as string) ?? null,
        req?.requestId ?? null,
      );
  } catch (e) {
    console.error("audit failed", e);
  }
}
