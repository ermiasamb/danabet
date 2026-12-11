import type { NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { config } from "../config";
import { db, newId } from "../db";
import { ApiError } from "../utils/http";

export function getClientIp(req: Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  const xReal = req.headers["x-real-ip"];
  if (typeof xReal === "string" && xReal.trim()) {
    return xReal.trim();
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

const isTestEnv = config.APP_ENV === "test";

export const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 5000 : 1200,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => getClientIp(req),
  message: { error: { code: "RATE_LIMITED", message: "Too many requests — please slow down." } },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 500 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `auth:${getClientIp(req)}`,
  message: { error: { code: "AUTH_RATE_LIMITED", message: "Too many authentication attempts. Try again in 15 minutes." } },
});

export const walletMutationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTestEnv ? 500 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `mut:${req.auth?.sub || getClientIp(req)}`,
  message: { error: { code: "ACTION_RATE_LIMITED", message: "Too many rapid transactions — please wait a moment." } },
});

export const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTestEnv ? 1000 : 240,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `admin:${req.auth?.sub || getClientIp(req)}`,
  message: { error: { code: "ADMIN_RATE_LIMITED", message: "Admin API rate limit exceeded." } },
});

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeValue(val: unknown, depth = 0): unknown {
  if (depth > 12) throw new ApiError(400, "PAYLOAD_TOO_DEEP", "Request payload nesting limit exceeded");
  if (typeof val === "string") {
    if (val.includes("\u0000")) {
      throw new ApiError(400, "INVALID_INPUT", "Null bytes are not permitted in request input");
    }
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValue(item, depth + 1));
  }
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = sanitizeValue(v, depth + 1);
    }
    return out;
  }
  return val;
}

export function sanitizeInputMiddleware(req: Request, _res: Response, next: NextFunction) {
  try {
    if (req.body && typeof req.body === "object") {
      req.body = sanitizeValue(req.body);
    }
    if (req.query && typeof req.query === "object") {
      req.query = sanitizeValue(req.query) as Request["query"];
    }
    if (req.params && typeof req.params === "object") {
      req.params = sanitizeValue(req.params) as Request["params"];
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function antiTamperHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
}

// Brute-force login tracker + RiskEvent emitter
const failedLogins = new Map<string, { count: number; lockedUntil: number }>();

export function assertNotBruteForceLocked(key: string) {
  if (isTestEnv) return;
  const rec = failedLogins.get(key);
  if (!rec) return;
  if (rec.lockedUntil > Date.now()) {
    const waitSec = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
    throw new ApiError(429, "ACCOUNT_COOLDOWN", `Too many failed login attempts. Wait ${waitSec}s before retrying.`);
  }
  if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
    failedLogins.delete(key);
  }
}

export function recordAuthFailure(key: string, ip: string, targetLabel: string) {
  if (isTestEnv) return;
  const cur = failedLogins.get(key) ?? { count: 0, lockedUntil: 0 };
  cur.count += 1;
  if (cur.count >= 8) {
    cur.lockedUntil = Date.now() + 5 * 60 * 1000;
    try {
      db()
        .prepare("INSERT INTO RiskEvent (id, userId, type, severity, details) VALUES (?, NULL, ?, 'high', ?)")
        .run(newId(), "AUTH_BRUTE_FORCE", JSON.stringify({ target: targetLabel, ip, attempts: cur.count }));
    } catch {
      /* ignore */
    }
  }
  failedLogins.set(key, cur);
}

export function clearAuthFailures(key: string) {
  failedLogins.delete(key);
}
