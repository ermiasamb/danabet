import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { db, dbDriver, newId, nowIso } from "../db";
import { ApiError, asyncHandler } from "../utils/http";
import { audit } from "../utils/audit";
import { appCache } from "../utils/cache";
import { requireAuth, requirePermission, requireRole, verifyAccessToken } from "../middleware/auth";
import { requireIdempotencyKey, saveIdempotencyResponse } from "../middleware/idempotency";
import {
  assertNotBruteForceLocked,
  authLimiter,
  clearAuthFailures,
  getClientIp,
  recordAuthFailure,
  walletMutationLimiter,
} from "../middleware/security";
import * as authSvc from "../modules/auth/auth.service";
import * as ledgerSvc from "../modules/wallet/ledger.service";
import * as paymentsSvc from "../modules/payments/payments.service";
import * as bingoSvc from "../modules/bingo/bingo.service";
import * as slotSvc from "../modules/games/slot.service";
import * as hiloSvc from "../modules/games/hilo.service";
import * as crashSvc from "../modules/games/crash.service";
import * as minesSvc from "../modules/games/mines.service";
import * as kenoSvc from "../modules/games/keno.service";
import * as lucky50Svc from "../modules/pick50/lucky50.service";
import * as settingsSvc from "../modules/settings/settings.service";
import { createAdminRouter } from "./admin";

async function sendCachedJson<T>(
  req: import("express").Request,
  res: import("express").Response,
  cacheKey: string,
  ttlMs: number,
  compute: () => Promise<T> | T,
) {
  let hit = appCache.get<T>(cacheKey);
  if (!hit) {
    const val = await compute();
    const etag = appCache.set(cacheKey, val, ttlMs);
    hit = { value: val, etag };
  }
  res.setHeader("ETag", hit.etag);
  res.setHeader("Cache-Control", `public, max-age=${Math.max(1, Math.floor(ttlMs / 1000))}, stale-while-revalidate=15`);
  if (req.headers["if-none-match"] === hit.etag) {
    return res.status(304).end();
  }
  return res.json(hit.value);
}

function extractOptionalUserId(req: { headers: Record<string, unknown>; cookies?: Record<string, string> }): string | null {
  const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : undefined;
  const altHeader = typeof req.headers["x-access-token"] === "string" ? req.headers["x-access-token"] : undefined;
  const cookieToken = req.cookies?.danabet_access;
  const rawTok = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : altHeader || cookieToken;
  if (!rawTok) return null;
  try {
    return verifyAccessToken(rawTok).sub;
  } catch {
    return null;
  }
}

export function createApiRouter(
  emitBingo: (roomId: string, event: string, payload: unknown) => void,
  emitLucky50: (templateId: string, event: string, payload: unknown) => void = () => {},
  emitCrash: (templateId: string, event: string, payload: unknown) => void = () => {},
  emitKeno: (templateId: string, event: string, payload: unknown) => void = () => {},
) {
  const router = Router();

  router.get("/health", asyncHandler(async (_req, res) => {
    await db().prepare("SELECT 1 AS ok").get();
    res.json({ ok: true, service: "danabet-api", db: dbDriver(), role: config.APP_ROLE, time: new Date().toISOString() });
  }));

  router.get("/ready", asyncHandler(async (_req, res) => {
    await db().prepare("SELECT 1 AS ok").get();
    const zeroSum = await ledgerSvc.verifyZeroSum();
    const mem = process.memoryUsage();
    res.status(zeroSum.balanced ? 200 : 503).json({
      ready: zeroSum.balanced,
      service: "danabet-api",
      db: dbDriver(),
      role: config.APP_ROLE,
      pid: process.pid,
      uptimeSec: Math.round(process.uptime()),
      ledgerBalanced: zeroSum.balanced,
      cache: appCache.stats(),
      memoryMb: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      },
      time: new Date().toISOString(),
    });
  }));

  router.get("/config/public", asyncHandler(async (req, res) => {
    await sendCachedJson(req, res, "public:config", 15_000, async () => {
      const all = await settingsSvc.getAllSettings();
      return {
        currency: "ETB",
        locales: ["en", "am"],
        compliance: {
          ageGate18Plus: all["compliance.age_gate_18_plus"],
          kycWithdrawalThresholdSantim: all["compliance.kyc_withdrawal_threshold_santim"],
          dailyDepositLimitSantim: all["compliance.daily_deposit_limit_santim"],
          dailyWithdrawalLimitSantim: all["compliance.daily_withdrawal_limit_santim"],
          responsibleGamblingEnabled: all["compliance.responsible_gambling_enabled"],
        },
        payments: {
          providers: ["telebirr", "cbe", "awash", "abyssinia", "dashen"],
          minDepositSantim: all["payments.min_deposit_santim"],
          maxDepositSantim: all["payments.max_deposit_santim"],
          minWithdrawalSantim: all["payments.min_withdrawal_santim"],
          maxWithdrawalSantim: all["payments.max_withdrawal_santim"],
        },
      };
    });
  }));

  // ---------- Player Auth ----------
  router.post("/auth/otp/send", authLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      phone: z.string().min(9),
      purpose: z.enum(["register", "login", "reset", "verify"]).default("register"),
    }).parse(req.body);
    res.json(await authSvc.sendOtp(body.phone, body.purpose));
  }));

  router.post("/auth/otp/verify", authLimiter, asyncHandler(async (req, res) => {
    const body = z.object({ phone: z.string(), purpose: z.string(), code: z.string().length(6) }).parse(req.body);
    await authSvc.verifyOtp(body.phone, body.purpose, body.code);
    res.json({ verified: true });
  }));

  const setAuthCookie = (req: import("express").Request, res: import("express").Response, token: string) => {
    const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.cookie("danabet_access", token, {
      httpOnly: true,
      sameSite: isHttps ? "none" : "lax",
      secure: Boolean(isHttps),
      path: "/",
      maxAge: 24 * 60 * 60 * 1000,
    });
  };

  router.post("/auth/register", authLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      phone: z.string().min(9),
      password: z.string().min(6),
      language: z.enum(["en", "am"]).optional(),
      ageConfirmed: z.boolean().optional(),
      referralCode: z.string().optional(),
    }).parse(req.body);
    const result = await authSvc.registerPlayer(body);
    setAuthCookie(req, res, result.accessToken);
    await audit({ actorType: "user", actorId: result.user.id, action: "user.register", entityType: "user", entityId: result.user.id, req });
    res.status(201).json(result);
  }));

  router.post("/auth/login", authLimiter, asyncHandler(async (req, res) => {
    const body = z.object({ phone: z.string().min(9), password: z.string().min(1) }).parse(req.body);
    const ip = getClientIp(req);
    const lockKey = `player:${ip}:${body.phone.trim()}`;
    assertNotBruteForceLocked(lockKey);
    try {
      const result = await authSvc.loginPlayer(body.phone, body.password);
      clearAuthFailures(lockKey);
      setAuthCookie(req, res, result.accessToken);
      await audit({ actorType: "user", actorId: result.user.id, action: "user.login", entityType: "user", entityId: result.user.id, req });
      res.json(result);
    } catch (err) {
      recordAuthFailure(lockKey, ip, body.phone.trim());
      throw err;
    }
  }));

  router.post("/auth/logout", asyncHandler(async (_req, res) => {
    res.clearCookie("danabet_access", { path: "/" });
    res.json({ ok: true });
  }));

  // ---------- Staff Auth & 2FA ----------
  router.post("/staff/login", authLimiter, asyncHandler(async (req, res) => {
    const body = z.object({ email: z.string().email(), password: z.string().min(1), totpCode: z.string().optional() }).parse(req.body);
    const ip = getClientIp(req);
    const lockKey = `staff:${ip}:${body.email.toLowerCase().trim()}`;
    assertNotBruteForceLocked(lockKey);
    try {
      const result = await authSvc.loginStaff(body.email, body.password, body.totpCode, ip);
      clearAuthFailures(lockKey);
      setAuthCookie(req, res, result.accessToken);
      await audit({ actorType: "staff", actorId: result.staff.id, action: "staff.login", entityType: "staff", entityId: result.staff.id, req });
      res.json(result);
    } catch (err) {
      recordAuthFailure(lockKey, ip, body.email.toLowerCase().trim());
      throw err;
    }
  }));

  router.post("/staff/2fa/setup", requireAuth, requireRole("super_admin", "admin", "finance", "agent", "support"), asyncHandler(async (req, res) => {
    res.json(await authSvc.setupStaffTotp(req.auth!.sub));
  }));

  router.post("/staff/2fa/enable", requireAuth, requireRole("super_admin", "admin", "finance", "agent", "support"), asyncHandler(async (req, res) => {
    const body = z.object({ code: z.string().length(6) }).parse(req.body);
    const result = await authSvc.enableStaffTotp(req.auth!.sub, body.code);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "staff.2fa.enable", req });
    res.json(result);
  }));

  // ---------- User Profile & Compliance ----------
  router.get("/me", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const user = await db()
      .prepare("SELECT id, phone, email, status, kycLevel, language, referralCode, createdAt FROM User WHERE id = ?")
      .get(req.auth!.sub);
    if (!user) throw new ApiError(404, "USER_NOT_FOUND", "User not found");
    const wallet = await ledgerSvc.getWallet(req.auth!.sub);
    const demoBalance = await slotSvc.getOrCreateDemoBalance(req.auth!.sub);
    res.json({
      user,
      wallet: {
        currency: wallet.currency,
        balance: wallet.balance,
        lockedBalance: wallet.lockedBalance,
        spendable: wallet.balance - wallet.lockedBalance,
      },
      demoBalance,
    });
  }));

  router.patch("/me/language", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const body = z.object({ language: z.enum(["en", "am"]) }).parse(req.body);
    await db().prepare("UPDATE User SET language = ?, updatedAt = ? WHERE id = ?").run(body.language, nowIso(), req.auth!.sub);
    res.json({ language: body.language });
  }));

  router.post("/me/kyc", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const body = z.object({ type: z.enum(["national_id", "passport", "selfie"]), reference: z.string().min(3) }).parse(req.body);
    const id = newId();
    await db()
      .prepare("INSERT INTO KycDocument (id, userId, type, storageKey, status) VALUES (?, ?, ?, ?, 'pending')")
      .run(id, req.auth!.sub, body.type, body.reference);
    const doc = await db().prepare("SELECT * FROM KycDocument WHERE id = ?").get(id);
    await audit({ actorType: "user", actorId: req.auth!.sub, action: "kyc.submit", entityType: "kyc", entityId: id, req });
    res.status(201).json(doc);
  }));

  router.post("/me/self-exclude", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const body = z.object({ days: z.number().int().min(1).max(365), reason: z.string().optional() }).parse(req.body);
    const until = new Date(Date.now() + body.days * 86400 * 1000).toISOString();
    const id = newId();
    await db()
      .prepare("INSERT INTO SelfExclusion (id, userId, until, reason) VALUES (?, ?, ?, ?)")
      .run(id, req.auth!.sub, until, body.reason ?? null);
    await db().prepare("UPDATE User SET status = 'self_excluded', updatedAt = ? WHERE id = ?").run(nowIso(), req.auth!.sub);
    await audit({ actorType: "user", actorId: req.auth!.sub, action: "user.self_exclude", after: { days: body.days, until }, req });
    res.status(201).json({ id, until });
  }));

  // ---------- Wallet ----------
  router.get("/wallet", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const w = await ledgerSvc.getWallet(req.auth!.sub);
    res.json({ currency: w.currency, balance: w.balance, lockedBalance: w.lockedBalance, spendable: w.balance - w.lockedBalance });
  }));

  router.get("/wallet/transactions", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const acc = await db()
      .prepare("SELECT id FROM LedgerAccount WHERE code = ?")
      .get<{ id: string }>(ledgerSvc.userAccountCode(req.auth!.sub));
    if (!acc) return res.json({ items: [] });
    const items = await db()
      .prepare(
        `SELECT le.id, lt.type, le.direction, le.amount, le.balanceAfter, lt.referenceType, lt.referenceId, le.createdAt
         FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId
         WHERE le.accountId = ? ORDER BY le.createdAt DESC LIMIT 50`,
      )
      .all(acc.id);
    res.json({ items });
  }));

  // ---------- Deposits & Withdrawals ----------
  router.post("/deposits", requireAuth, requireRole("player"), walletMutationLimiter, requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z.object({
      provider: z.enum(["telebirr", "cbe", "awash", "abyssinia", "dashen"]),
      claimedAmount: z.number().int().positive(),
    }).parse(req.body);
    const dep = await paymentsSvc.createDepositRequest(req.auth!.sub, body.provider, body.claimedAmount);
    await saveIdempotencyResponse(req, dep);
    await audit({ actorType: "user", actorId: req.auth!.sub, action: "deposit.create", entityType: "deposit", entityId: String(dep.id), after: dep, req });
    res.status(201).json(dep);
  }));

  router.post("/deposits/:id/proof", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const body = z.object({ bankReference: z.string().min(3), receiptKey: z.string().optional() }).parse(req.body);
    const updated = await paymentsSvc.submitDepositProof(req.params.id, req.auth!.sub, body.bankReference, body.receiptKey);
    await audit({ actorType: "user", actorId: req.auth!.sub, action: "deposit.proof", entityType: "deposit", entityId: req.params.id, req });
    res.json(updated);
  }));

  router.get("/deposits", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const items = await db()
      .prepare(
        `SELECT d.*, apa.provider, apa.accountNumber, apa.accountName
         FROM DepositRequest d LEFT JOIN AgentPaymentAccount apa ON apa.id = d.paymentAccountId
         WHERE d.userId = ? ORDER BY d.createdAt DESC LIMIT 30`,
      )
      .all(req.auth!.sub);
    res.json({ items });
  }));

  router.post("/withdrawals", requireAuth, requireRole("player"), walletMutationLimiter, requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z.object({
      amount: z.number().int().positive(),
      destinationProvider: z.enum(["telebirr", "cbe", "awash", "abyssinia", "dashen"]),
      destinationAccount: z.string().min(4),
      destinationName: z.string().min(2),
    }).parse(req.body);
    const key = (req as typeof req & { idempotencyKey: string }).idempotencyKey;
    const wr = (await paymentsSvc.createWithdrawalRequest({ userId: req.auth!.sub, ...body, idempotencyKey: key })) as { id: string };
    await saveIdempotencyResponse(req, wr);
    await audit({ actorType: "user", actorId: req.auth!.sub, action: "withdrawal.create", entityType: "withdrawal", entityId: wr.id, after: wr, req });
    res.status(201).json(wr);
  }));

  router.get("/withdrawals", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const items = await db()
      .prepare("SELECT * FROM WithdrawalRequest WHERE userId = ? ORDER BY createdAt DESC LIMIT 30")
      .all(req.auth!.sub);
    res.json({ items });
  }));

  // ---------- Agent Portal ----------
  router.get("/agent/queue", requireAuth, requirePermission("deposit.verify"), asyncHandler(async (req, res) => {
    const agent = await db()
      .prepare("SELECT * FROM Agent WHERE staffUserId = ?")
      .get<{ id: string; displayName: string; currentUnsettledAmount: number }>(req.auth!.sub);
    if (!agent) throw new ApiError(404, "AGENT_NOT_FOUND", "Agent profile not found");
    const paymentAccounts = await db().prepare("SELECT * FROM AgentPaymentAccount WHERE agentId = ?").all(agent.id);
    const deposits = await db()
      .prepare(
        `SELECT d.*, u.phone AS userPhone, apa.provider
         FROM DepositRequest d JOIN User u ON u.id = d.userId
         LEFT JOIN AgentPaymentAccount apa ON apa.id = d.paymentAccountId
         WHERE d.agentId = ? AND d.status IN ('awaiting_payment', 'awaiting_verification')
         ORDER BY d.createdAt ASC`,
      )
      .all(agent.id);
    const withdrawals = await db()
      .prepare(
        `SELECT w.*, u.phone AS userPhone FROM WithdrawalRequest w JOIN User u ON u.id = w.userId
         WHERE w.assignedAgentId = ? AND w.status = 'assigned' ORDER BY w.createdAt ASC`,
      )
      .all(agent.id);
    const summary = await paymentsSvc.computeAgentSettlementSummary(
      agent.id,
      new Date(Date.now() - 30 * 86400 * 1000),
      new Date(),
    );
    res.json({ agent: { ...agent, paymentAccounts }, deposits, withdrawals, summary });
  }));

  router.post("/agent/deposits/:id/verify", requireAuth, requirePermission("deposit.verify"), requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z.object({
      action: z.enum(["confirm", "reject"]),
      verifiedAmount: z.number().int().positive().optional(),
      rejectReason: z.string().optional(),
    }).parse(req.body);
    const agent = await db().prepare("SELECT id FROM Agent WHERE staffUserId = ?").get<{ id: string }>(req.auth!.sub);
    const updated = (await paymentsSvc.verifyDeposit({
      depositId: req.params.id,
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      agentId: agent?.id ?? null,
      ...body,
    })) as { id: string };
    await saveIdempotencyResponse(req, updated);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: `deposit.${body.action}`, entityType: "deposit", entityId: updated.id, after: updated, req });
    res.json(updated);
  }));

  router.post("/agent/withdrawals/:id/payout", requireAuth, requirePermission("withdrawal.payout"), requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z.object({ payoutReference: z.string().min(3), payoutProofKey: z.string().optional() }).parse(req.body);
    const agent = await db().prepare("SELECT id FROM Agent WHERE staffUserId = ?").get<{ id: string }>(req.auth!.sub);
    const updated = (await paymentsSvc.markWithdrawalPaid({
      withdrawalId: req.params.id,
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      agentId: agent?.id ?? null,
      ...body,
    })) as { id: string };
    await saveIdempotencyResponse(req, updated);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "withdrawal.paid", entityType: "withdrawal", entityId: updated.id, after: updated, req });
    res.json(updated);
  }));

  // ---------- Bingo Rooms & Gameplay ----------
  router.get("/bingo/rooms", asyncHandler(async (req, res) => {
    const templates = await db()
      .prepare("SELECT * FROM BingoRoomTemplate WHERE isActive = 1 ORDER BY ticketPrice ASC")
      .all<{
        id: string;
        name: string;
        ticketPrice: number;
        stages: string;
      }>();
    const recentSettledIso = new Date(Date.now() - 12_000).toISOString();
    const rounds = await db()
      .prepare(
        `SELECT r.*, t.name AS templateName FROM BingoRound r
         JOIN BingoRoomTemplate t ON t.id = r.templateId
         WHERE r.status IN ('lobby', 'drawing')
            OR (r.status = 'settled' AND r.updatedAt >= ?)
         ORDER BY r.createdAt DESC`,
      )
      .all<{
        id: string;
        templateId: string;
        templateName: string;
        status: string;
        settingsSnapshot: string;
        serverSeedHash: string;
        drawnNumbers: string;
        currentBall: number | null;
        pool: number;
        playerCount: number;
        startsAt: string | null;
      }>(recentSettledIso);

    let userId: string | null = null;
    const authHeader = req.headers.authorization;
    const altHeader = req.headers["x-access-token"] as string | undefined;
    const cookieToken = (req as typeof req & { cookies?: Record<string, string> }).cookies?.danabet_access;
    const rawTok = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : altHeader || cookieToken;
    if (rawTok) {
      try { userId = verifyAccessToken(rawTok).sub; } catch { /* ignore */ }
    }

    const roundIds = rounds.map((r) => r.id);
    const allCardsInRooms =
      roundIds.length > 0
        ? await db()
            .prepare(
              `SELECT roundId, cardNumber FROM BingoCard WHERE roundId IN (${roundIds.map(() => "?").join(",")})`,
            )
            .all<{ roundId: string; cardNumber: number | null }>(...roundIds)
        : [];

    const activeCardsSinceIso = new Date(Date.now() - 10 * 60_000).toISOString();
    const myCards = userId
      ? await db()
          .prepare(
            `SELECT bc.*, bw.prize AS wonAmount, r.status AS roundStatus, r.pool AS roundPool, t.name AS templateName, r.settingsSnapshot
             FROM BingoCard bc
             JOIN BingoRound r ON r.id = bc.roundId
             JOIN BingoRoomTemplate t ON t.id = r.templateId
             LEFT JOIN BingoWinner bw ON bw.cardId = bc.id
             WHERE bc.userId = ? AND (r.status IN ('lobby', 'drawing') OR r.updatedAt >= ?)
             ORDER BY bc.createdAt DESC`,
          )
          .all<{
            id: string;
            roundId: string;
            cardNumber: number | null;
            numbers: string;
            isWinner: number;
            winningStage: string | null;
            wonAmount: number | null;
            roundStatus: string;
            roundPool: number;
            templateName: string;
            settingsSnapshot: string;
            createdAt: string;
          }>(userId, activeCardsSinceIso)
      : [];

    res.json({
      templates: templates.map((t) => ({ ...t, stages: JSON.parse(t.stages) })),
      rounds: rounds.map((r) => {
        const roomCards = allCardsInRooms.filter((c) => c.roundId === r.id);
        return {
          id: r.id,
          templateId: r.templateId,
          templateName: r.templateName,
          status: r.status,
          settings: JSON.parse(r.settingsSnapshot),
          serverSeedHash: r.serverSeedHash,
          drawnNumbers: JSON.parse(r.drawnNumbers),
          currentBall: r.currentBall,
          pool: r.pool,
          playerCount: r.playerCount,
          startsAt: r.startsAt,
          totalSlots: bingoSvc.TOTAL_CARD_SLOTS,
          cardsSold: roomCards.length,
          takenCardNumbers: roomCards.map((c) => c.cardNumber).filter((n): n is number => typeof n === "number"),
          myCards: myCards
            .filter((c) => c.roundId === r.id)
            .map((c) => ({
              id: c.id,
              roundId: c.roundId,
              cardNumber: c.cardNumber,
              numbers: JSON.parse(c.numbers),
              isWinner: Boolean(c.isWinner),
              winningStage: c.winningStage,
              wonAmount: c.wonAmount ?? 0,
              createdAt: c.createdAt,
            })),
        };
      }),
      activeCards: myCards.map((c) => ({
        id: c.id,
        roundId: c.roundId,
        cardNumber: c.cardNumber,
        numbers: JSON.parse(c.numbers),
        isWinner: Boolean(c.isWinner),
        winningStage: c.winningStage,
        wonAmount: c.wonAmount ?? 0,
        roundStatus: c.roundStatus,
        roundPool: c.roundPool,
        templateName: c.templateName,
        stake: (JSON.parse(c.settingsSnapshot) as { ticketPrice: number }).ticketPrice,
        createdAt: c.createdAt,
      })),
    });
  }));

  router.get("/bingo/rounds/:id/preview/:cardNumber", asyncHandler(async (req, res) => {
    const cardNumber = Number(req.params.cardNumber);
    if (!Number.isInteger(cardNumber) || cardNumber < 1 || cardNumber > bingoSvc.TOTAL_CARD_SLOTS) {
      throw new ApiError(400, "INVALID_SLOT", `Card number must be 1-${bingoSvc.TOTAL_CARD_SLOTS}`);
    }
    const existing = await db()
      .prepare("SELECT id FROM BingoCard WHERE roundId = ? AND cardNumber = ?")
      .get(req.params.id, cardNumber);
    res.json({
      roundId: req.params.id,
      cardNumber,
      taken: Boolean(existing),
      numbers: bingoSvc.generateCardForSlot(req.params.id, cardNumber),
    });
  }));

  router.get("/bingo/rounds/:id", asyncHandler(async (req, res) => {
    const r = await db()
      .prepare(
        `SELECT r.*, t.name AS templateName FROM BingoRound r JOIN BingoRoomTemplate t ON t.id = r.templateId WHERE r.id = ?`,
      )
      .get<{
        id: string;
        templateName: string;
        status: string;
        settingsSnapshot: string;
        serverSeedHash: string;
        serverSeed: string | null;
        drawnNumbers: string;
        currentBall: number | null;
        pool: number;
        playerCount: number;
      }>(req.params.id);
    if (!r) throw new ApiError(404, "ROUND_NOT_FOUND", "Round not found");
    const winners = await db().prepare("SELECT * FROM BingoWinner WHERE roundId = ?").all(r.id);
    res.json({
      id: r.id,
      templateName: r.templateName,
      status: r.status,
      settings: JSON.parse(r.settingsSnapshot),
      serverSeedHash: r.serverSeedHash,
      serverSeed: ["settled", "finished", "cancelled"].includes(r.status) ? r.serverSeed : null,
      drawnNumbers: JSON.parse(r.drawnNumbers),
      currentBall: r.currentBall,
      pool: r.pool,
      playerCount: r.playerCount,
      winners,
    });
  }));

  router.post("/bingo/rounds/:id/cards", requireAuth, requireRole("player"), walletMutationLimiter, requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z
      .object({
        count: z.number().int().min(1).max(10).optional(),
        cardNumbers: z.array(z.number().int().min(1).max(100)).min(1).max(10).optional(),
      })
      .refine((v) => v.count !== undefined || (v.cardNumbers && v.cardNumbers.length > 0), {
        message: "Either count or cardNumbers must be provided",
      })
      .parse(req.body);
    const key = (req as typeof req & { idempotencyKey: string }).idempotencyKey;
    const cards = await bingoSvc.buyCards(req.params.id, req.auth!.sub, body.count ?? 1, key, body.cardNumbers);
    const updatedRound = (await db()
      .prepare("SELECT pool, playerCount FROM BingoRound WHERE id = ?")
      .get<{ pool: number; playerCount: number }>(req.params.id))!;
    const takenRows = await db()
      .prepare("SELECT cardNumber FROM BingoCard WHERE roundId = ? AND cardNumber IS NOT NULL")
      .all<{ cardNumber: number }>(req.params.id);
    emitBingo(req.params.id, "round:updated", {
      roundId: req.params.id,
      pool: updatedRound.pool,
      playerCount: updatedRound.playerCount,
      cardsSold: takenRows.length,
      takenCardNumbers: takenRows.map((x) => x.cardNumber),
    });
    const resp = {
      cards: cards.map((c) => ({ ...c, numbers: JSON.parse(c.numbers) })),
      roundPool: updatedRound.pool,
      playerCount: updatedRound.playerCount,
    };
    await saveIdempotencyResponse(req, resp);
    res.status(201).json(resp);
  }));

  // ---------- Casino / Demo Slot / Provider Callbacks ----------
  router.get("/games", asyncHandler(async (req, res) => {
    await sendCachedJson(req, res, "public:games", 15_000, async () => {
      const items = await db()
        .prepare(
          `SELECT g.*, gp.slug AS providerSlug, gp.name AS providerName, gp.adapter
           FROM Game g LEFT JOIN GameProvider gp ON gp.id = g.providerId WHERE g.isActive = 1`,
        )
        .all();
      return { items, theoreticalSlotRtp: slotSvc.computeTheoreticalRtp() };
    });
  }));

  router.get("/games/slot/config", asyncHandler(async (req, res) => {
    await sendCachedJson(req, res, "public:slot:config", 10_000, () => slotSvc.getSlotConfig());
  }));

  router.post("/games/demo-slot/spin", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({ betAmount: z.number().int().positive().max(10_000_000) }).parse(req.body);
    let userId: string | null = null;
    const authHeader = req.headers.authorization;
    const altHeader = req.headers["x-access-token"] as string | undefined;
    const cookieToken = (req as typeof req & { cookies?: Record<string, string> }).cookies?.danabet_access;
    const rawTok = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : altHeader || cookieToken;
    if (rawTok) {
      try { userId = verifyAccessToken(rawTok).sub; } catch { /* guest */ }
    }
    res.json(await slotSvc.spinDemoSlot(userId, body.betAmount));
  }));

  router.post("/games/demo-slot/reset", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const balance = await slotSvc.refillDemoBalance(req.auth!.sub);
    res.json({ mode: "DEMO", balance });
  }));

  // ---------- High or Low (Hi-Lo) ----------
  router.get("/games/hilo/config", asyncHandler(async (req, res) => {
    await sendCachedJson(req, res, "public:hilo:config", 10_000, () => hiloSvc.getHiLoConfig());
  }));

  router.get("/games/hilo/active", asyncHandler(async (req, res) => {
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    if (!userId) return res.json({ session: null });
    const mode = req.query.mode === "real" ? "real" : req.query.mode === "demo" ? "demo" : undefined;
    const session = await hiloSvc.getActiveSession(userId, mode);
    res.json({ session });
  }));

  router.get("/games/hilo/history", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const items = await hiloSvc.getRecentHistory(req.auth!.sub);
    res.json({ items });
  }));

  router.post("/games/hilo/start", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      mode: z.enum(["demo", "real"]).default("demo"),
      betAmount: z.number().int().positive().max(10_000_000),
    }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    const idemp = typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : undefined;
    const session = await hiloSvc.startSession(userId, body.mode, body.betAmount, idemp);
    res.status(201).json(session);
  }));

  router.post("/games/hilo/step", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      sessionId: z.string().min(1),
      choice: z.enum(["high", "low", "skip"]),
    }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    res.json(await hiloSvc.playStep(body.sessionId, userId, body.choice));
  }));

  router.post("/games/hilo/cashout", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({ sessionId: z.string().min(1) }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    res.json(await hiloSvc.cashoutSession(body.sessionId, userId));
  }));

  // ---------- Lucky 50 (Pick 1-50 Full-Pool Rooms, 60% / 20% / 20%) ----------
  router.get("/lucky50/rooms", asyncHandler(async (req, res) => {
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    res.json(await lucky50Svc.getRoomsOverview(userId));
  }));

  router.post("/lucky50/rounds/:id/buy", requireAuth, requireRole("player"), walletMutationLimiter, requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z.object({
      cardNumbers: z.array(z.number().int().min(1).max(50)).min(1).max(50),
    }).parse(req.body);
    const key = (req as typeof req & { idempotencyKey: string }).idempotencyKey;
    const result = await lucky50Svc.buyCards(req.params.id, req.auth!.sub, body.cardNumbers, key);
    emitLucky50(result.templateId, "lucky50:updated", {
      roundId: result.roundId,
      templateId: result.templateId,
      soldCount: result.soldCount,
      pool: result.pool,
      status: result.status,
      takenNumbers: result.takenNumbers,
    });
    if (result.status === "drawing") {
      emitLucky50(result.templateId, "lucky50:drawing", {
        roundId: result.roundId,
        templateId: result.templateId,
        pool: result.pool,
      });
    }
    await saveIdempotencyResponse(req, result);
    res.status(201).json(result);
  }));

  // ---------- Addis Jet (Crash Multi-Room) ----------
  router.get("/crash/rooms", asyncHandler(async (req, res) => {
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    res.json(await crashSvc.getRoomsOverview(userId));
  }));

  router.post("/crash/bet", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      roundId: z.string().min(1),
      mode: z.enum(["demo", "real"]).default("demo"),
      betAmount: z.number().int().positive().max(10_000_000),
      autoCashout: z.number().min(1.01).max(1000).nullable().optional(),
    }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    const idemp = typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : undefined;
    const bet = await crashSvc.placeBet({
      roundId: body.roundId,
      userId,
      mode: body.mode,
      betAmount: body.betAmount,
      autoCashout: body.autoCashout ?? null,
      idempotencyKey: idemp,
    });
    emitCrash(bet.templateId, "crash:bet_placed", bet);
    res.status(201).json(bet);
  }));

  router.post("/crash/cashout", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({ betId: z.string().min(1) }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    const result = await crashSvc.cashoutBet(body.betId, userId);
    const round = await db().prepare("SELECT templateId FROM CrashRound WHERE id = ?").get<{ templateId: string }>(result.roundId);
    if (round) emitCrash(round.templateId, "crash:cashed_out", { ...result, templateId: round.templateId });
    res.json(result);
  }));

  // ---------- Mines (5x5 Grid) ----------
  router.get("/games/mines/config", asyncHandler(async (_req, res) => {
    res.json(await minesSvc.getMinesConfig());
  }));

  router.get("/games/mines/active", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    const mode = req.query.mode === "real" || req.query.mode === "demo" ? req.query.mode : undefined;
    res.json({ session: await minesSvc.getActiveSession(req.auth!.sub, mode) });
  }));

  router.get("/games/mines/history", requireAuth, requireRole("player"), asyncHandler(async (req, res) => {
    res.json({ items: await minesSvc.getRecentHistory(req.auth!.sub) });
  }));

  router.post("/games/mines/start", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      mode: z.enum(["demo", "real"]).default("demo"),
      betAmount: z.number().int().positive().max(10_000_000),
      mineCount: z.number().int().min(1).max(24),
    }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    const idemp = typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : undefined;
    res.status(201).json(await minesSvc.startSession(userId, body.mode, body.betAmount, body.mineCount, idemp));
  }));

  router.post("/games/mines/reveal", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      sessionId: z.string().min(1),
      tileIndex: z.number().int().min(0).max(24),
    }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    res.json(await minesSvc.revealTile(body.sessionId, userId, body.tileIndex));
  }));

  router.post("/games/mines/cashout", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({ sessionId: z.string().min(1) }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    res.json(await minesSvc.cashoutSession(body.sessionId, userId));
  }));

  // ---------- Quick Draw Keno (1-80 Multi-Room) ----------
  router.get("/keno/rooms", asyncHandler(async (req, res) => {
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    res.json(await kenoSvc.getRoomsOverview(userId));
  }));

  router.post("/keno/tickets", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      roundId: z.string().min(1),
      mode: z.enum(["demo", "real"]).default("demo"),
      betAmount: z.number().int().positive().max(10_000_000),
      picks: z.array(z.number().int().min(1).max(80)).min(1).max(10),
    }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    const idemp = typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : undefined;
    const ticket = await kenoSvc.placeTicket({
      roundId: body.roundId,
      userId,
      mode: body.mode,
      betAmount: body.betAmount,
      picks: body.picks,
      idempotencyKey: idemp,
    });
    emitKeno(ticket.templateId, "keno:ticket_placed", {
      roundId: ticket.roundId,
      templateId: ticket.templateId,
    });
    res.status(201).json(ticket);
  }));

  router.post("/keno/instant", walletMutationLimiter, asyncHandler(async (req, res) => {
    const body = z.object({
      templateId: z.string().optional(),
      mode: z.enum(["demo", "real"]).default("demo"),
      betAmount: z.number().int().positive().max(10_000_000),
      picks: z.array(z.number().int().min(1).max(80)).min(1).max(10),
    }).parse(req.body);
    const userId = extractOptionalUserId(req as unknown as { headers: Record<string, unknown>; cookies?: Record<string, string> });
    const idemp = typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : undefined;
    const result = await kenoSvc.playInstantDraw({
      templateId: body.templateId,
      userId,
      mode: body.mode,
      betAmount: body.betAmount,
      picks: body.picks,
      idempotencyKey: idemp,
    });
    res.status(201).json(result);
  }));

  router.post("/games/:slug/session", asyncHandler(async (req, res) => {
    const body = z.object({ mode: z.enum(["demo", "real"]).default("demo") }).parse(req.body);
    let userId: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      try { userId = verifyAccessToken(authHeader.slice(7)).sub; } catch { /* ignore */ }
    }
    res.status(201).json(await slotSvc.launchGameSession(req.params.slug, userId, body.mode));
  }));

  router.post("/provider/mock/callback", asyncHandler(async (req, res) => {
    const sig = req.headers["x-provider-signature"] as string | undefined;
    const raw = JSON.stringify(req.body);
    if (!slotSvc.verifyProviderSignature(raw, sig)) {
      throw new ApiError(401, "INVALID_SIGNATURE", "Invalid provider HMAC signature");
    }
    const payload = z.object({
      action: z.enum(["balance", "bet", "win", "refund"]),
      userId: z.string(),
      sessionToken: z.string(),
      roundId: z.string(),
      providerTxId: z.string(),
      amount: z.number().int().nonnegative().optional(),
    }).parse(req.body);
    res.json(await slotSvc.handleSeamlessCallback(payload));
  }));

  // ---------- Admin & Staff Operations (RBAC-enforced) ----------
  router.use("/admin", createAdminRouter());

  return router;
}
