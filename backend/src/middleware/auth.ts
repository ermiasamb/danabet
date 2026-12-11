import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { db } from "../db";
import { ApiError } from "../utils/http";

export interface AuthPayload {
  sub: string; // user or staff id
  kind: "user" | "staff";
  role: string; // player | agent | admin | super_admin | finance | support
  phone?: string;
  email?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthPayload;
      requestId?: string;
    }
  }
}

export function signAccessToken(payload: AuthPayload): string {
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, {
    expiresIn: config.JWT_ACCESS_TTL as jwt.SignOptions["expiresIn"],
  });
}

export function signRefreshToken(payload: AuthPayload): string {
  return jwt.sign(payload, config.JWT_REFRESH_SECRET, {
    expiresIn: config.JWT_REFRESH_TTL as jwt.SignOptions["expiresIn"],
  });
}

export function verifyAccessToken(token: string): AuthPayload {
  return jwt.verify(token, config.JWT_ACCESS_SECRET) as AuthPayload;
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const altHeader = req.headers["x-access-token"] as string | undefined;
  const cookieToken = (req as Request & { cookies?: Record<string, string> }).cookies?.danabet_access;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : altHeader || cookieToken;
  if (!token) {
    throw new ApiError(401, "UNAUTHORIZED", "Missing access token");
  }
  try {
    req.auth = verifyAccessToken(token);
    next();
  } catch {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid or expired token");
  }
}

export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) throw new ApiError(401, "UNAUTHORIZED", "Missing access token");
    if (!roles.includes(req.auth.role)) {
      throw new ApiError(403, "FORBIDDEN", `Requires role: ${roles.join(", ")}`);
    }
    next();
  };
}

// Fallback role permissions when DB RBAC rows are absent. Deny by default.
const ROLE_PERMISSIONS: Record<string, string[]> = {
  super_admin: ["*"],
  admin: [
    "dashboard.view",
    "users.view",
    "users.manage",
    "kyc.review",
    "deposits.view",
    "deposit.verify",
    "withdrawals.view",
    "withdrawal.approve",
    "agents.manage",
    "settlement.confirm",
    "ledger.view",
    "bingo.manage",
    "games.manage",
    "reports.view",
    "settings.manage",
    "audit.view",
  ],
  finance: [
    "dashboard.view",
    "deposits.view",
    "withdrawals.view",
    "withdrawal.approve",
    "settlement.confirm",
    "ledger.view",
    "reports.view",
  ],
  agent: ["deposit.verify", "withdrawal.payout", "settlement.submit"],
  support: ["dashboard.view", "users.view", "kyc.review", "deposits.view", "withdrawals.view", "audit.view"],
  player: [],
};

export async function getRolePermissions(roleName: string): Promise<string[]> {
  if (roleName === "super_admin") return ["*"];
  try {
    const rows = await db()
      .prepare(
        `SELECT p.\`key\` AS \`key\` FROM Role r
         JOIN RolePermission rp ON rp.roleId = r.id
         JOIN Permission p ON p.id = rp.permissionId
         WHERE r.name = ?`,
      )
      .all<{ key: string }>(roleName);
    if (rows.length > 0) return rows.map((r) => r.key);
  } catch {
    /* fallback before schema seeded */
  }
  return ROLE_PERMISSIONS[roleName] ?? [];
}

export function requirePermission(permission: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.auth) throw new ApiError(401, "UNAUTHORIZED", "Missing access token");
      const perms = await getRolePermissions(req.auth.role);
      if (!perms.includes("*") && !perms.includes(permission)) {
        throw new ApiError(403, "FORBIDDEN", `Missing permission: ${permission}`);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const id =
    (req.headers["x-request-id"] as string) ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  req.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
}
