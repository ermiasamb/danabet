import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { db, newId, nowIso } from "../db";
import { ApiError, asyncHandler } from "../utils/http";
import { audit, verifyAuditChain } from "../utils/audit";
import { appCache } from "../utils/cache";
import { getRolePermissions, requireAuth, requirePermission } from "../middleware/auth";
import { requireIdempotencyKey, saveIdempotencyResponse } from "../middleware/idempotency";
import { adminLimiter } from "../middleware/security";
import * as ledgerSvc from "../modules/wallet/ledger.service";
import * as paymentsSvc from "../modules/payments/payments.service";
import * as bingoSvc from "../modules/bingo/bingo.service";
import * as settingsSvc from "../modules/settings/settings.service";
import * as hiloSvc from "../modules/games/hilo.service";
import * as crashSvc from "../modules/games/crash.service";
import * as minesSvc from "../modules/games/mines.service";
import * as kenoSvc from "../modules/games/keno.service";
import * as lucky50Svc from "../modules/pick50/lucky50.service";
import * as slotSvc from "../modules/games/slot.service";

export function createAdminRouter() {
  const router = Router();
  router.use(requireAuth, adminLimiter);

  // ---------- Executive Dashboard (Filterable + Charts + Breakdown) ----------
  router.get("/overview", requirePermission("dashboard.view"), asyncHandler(async (req, res) => {
    const range = typeof req.query.range === "string" && ["24h", "7d", "30d", "all"].includes(req.query.range) ? req.query.range : "30d";
    const product = typeof req.query.product === "string" && ["all", "bingo", "casino"].includes(req.query.product) ? req.query.product : "all";
    const provider = typeof req.query.provider === "string" && req.query.provider !== "all" ? req.query.provider : null;

    const nowMs = Date.now();
    const cutoffIso =
      range === "24h"
        ? new Date(nowMs - 24 * 3600 * 1000).toISOString()
        : range === "7d"
          ? new Date(nowMs - 7 * 86400 * 1000).toISOString()
          : range === "30d"
            ? new Date(nowMs - 30 * 86400 * 1000).toISOString()
            : "1970-01-01T00:00:00.000Z";

    const users = Number(((await db().prepare("SELECT COUNT(*) AS cnt FROM User").get<{ cnt: number }>())!).cnt);
    const newUsersInRange = Number(
      ((await db().prepare("SELECT COUNT(*) AS cnt FROM User WHERE createdAt >= ?").get<{ cnt: number }>(cutoffIso))!).cnt,
    );
    const activeAgents = Number(
      ((await db().prepare("SELECT COUNT(*) AS cnt FROM Agent WHERE status = 'active'").get<{ cnt: number }>())!).cnt,
    );
    const depositsPending = Number(
      ((await db()
        .prepare("SELECT COUNT(*) AS cnt FROM DepositRequest WHERE status IN ('awaiting_payment', 'awaiting_verification')")
        .get<{ cnt: number }>())!).cnt,
    );
    const withdrawalsPending = Number(
      ((await db().prepare("SELECT COUNT(*) AS cnt FROM WithdrawalRequest WHERE status = 'pending_admin'").get<{ cnt: number }>())!)
        .cnt,
    );
    const kycPending = Number(
      ((await db().prepare("SELECT COUNT(*) AS cnt FROM KycDocument WHERE status = 'pending'").get<{ cnt: number }>())!).cnt,
    );

    const depAgg = (await db()
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(d.verifiedAmount), 0) AS total
         FROM DepositRequest d
         LEFT JOIN AgentPaymentAccount apa ON apa.id = d.paymentAccountId
         WHERE d.status = 'confirmed' AND d.createdAt >= ?
           AND (? IS NULL OR apa.provider = ?)`,
      )
      .get<{ cnt: number; total: number }>(cutoffIso, provider, provider))!;

    const wdAgg = (await db()
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(w.amount), 0) AS total
         FROM WithdrawalRequest w
         WHERE w.status = 'paid' AND w.createdAt >= ?
           AND (? IS NULL OR w.destinationProvider = ?)`,
      )
      .get<{ cnt: number; total: number }>(cutoffIso, provider, provider))!;

    const bingoSales =
      product === "casino"
        ? 0
        : Number(
            ((await db()
              .prepare(
                `SELECT COALESCE(SUM(le.amount), 0) AS total
                 FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId
                 WHERE lt.type IN ('ticket', 'LUCKY50_BET') AND le.direction = 'DEBIT' AND lt.createdAt >= ?`,
              )
              .get<{ total: number }>(cutoffIso))!).total,
          );

    const bingoPrizes =
      product === "casino"
        ? 0
        : Number(
            ((await db()
              .prepare(
                `SELECT COALESCE(SUM(le.amount), 0) AS total
                 FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId
                 WHERE ((lt.type = 'prize' AND le.direction = 'CREDIT')
                     OR (lt.type = 'LUCKY50_SETTLE' AND le.direction = 'CREDIT'))
                   AND lt.createdAt >= ?
                   AND le.accountId NOT IN (SELECT id FROM LedgerAccount WHERE code = ?)`,
              )
              .get<{ total: number }>(cutoffIso, ledgerSvc.HOUSE_REVENUE))!).total,
          );

    const casinoAgg =
      product === "bingo"
        ? { cnt: 0, totalBet: 0, totalWin: 0 }
        : (await db()
            .prepare(
              `SELECT COUNT(*) AS cnt, COALESCE(SUM(betAmount), 0) AS totalBet, COALESCE(SUM(winAmount), 0) AS totalWin
               FROM GameBet WHERE createdAt >= ?`,
            )
            .get<{ cnt: number; totalBet: number; totalWin: number }>(cutoffIso))!;

    const hiloAgg =
      product === "bingo"
        ? { totalBet: 0, totalWin: 0 }
        : (await db()
            .prepare(
              `SELECT COALESCE(SUM(betAmount), 0) AS totalBet, COALESCE(SUM(payoutAmount), 0) AS totalWin
               FROM HiLoSession WHERE mode = 'real' AND createdAt >= ?`,
            )
            .get<{ totalBet: number; totalWin: number }>(cutoffIso))!;

    const crashAgg =
      product === "bingo"
        ? { totalBet: 0, totalWin: 0 }
        : (await db()
            .prepare(
              `SELECT COALESCE(SUM(betAmount), 0) AS totalBet, COALESCE(SUM(payoutAmount), 0) AS totalWin
               FROM CrashBet WHERE mode = 'real' AND createdAt >= ?`,
            )
            .get<{ totalBet: number; totalWin: number }>(cutoffIso))!;

    const minesAgg =
      product === "bingo"
        ? { totalBet: 0, totalWin: 0 }
        : (await db()
            .prepare(
              `SELECT COALESCE(SUM(betAmount), 0) AS totalBet, COALESCE(SUM(payoutAmount), 0) AS totalWin
               FROM MinesSession WHERE mode = 'real' AND createdAt >= ?`,
            )
            .get<{ totalBet: number; totalWin: number }>(cutoffIso))!;

    const kenoAgg =
      product === "bingo"
        ? { totalBet: 0, totalWin: 0 }
        : (await db()
            .prepare(
              `SELECT COALESCE(SUM(betAmount), 0) AS totalBet, COALESCE(SUM(payoutAmount), 0) AS totalWin
               FROM KenoTicket WHERE mode = 'real' AND createdAt >= ?`,
            )
            .get<{ totalBet: number; totalWin: number }>(cutoffIso))!;

    const bingoGgr = bingoSales - bingoPrizes;
    const casinoGgr =
      (Number(casinoAgg.totalBet) - Number(casinoAgg.totalWin)) +
      (Number(hiloAgg.totalBet) - Number(hiloAgg.totalWin)) +
      (Number(crashAgg.totalBet) - Number(crashAgg.totalWin)) +
      (Number(minesAgg.totalBet) - Number(minesAgg.totalWin)) +
      (Number(kenoAgg.totalBet) - Number(kenoAgg.totalWin));
    const totalGgr = bingoGgr + casinoGgr;

    const zeroSum = await ledgerSvc.verifyZeroSum();
    const houseAcc = await db().prepare("SELECT id FROM LedgerAccount WHERE code = ?").get<{ id: string }>(ledgerSvc.HOUSE_REVENUE);
    const houseRevenue = houseAcc
      ? Number(
          ((await db()
            .prepare("SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS bal FROM LedgerEntry WHERE accountId = ?")
            .get<{ bal: number }>(houseAcc.id))!).bal,
        )
      : 0;

    const sliceLen = range === "24h" ? 13 : 10;
    const depSeries = await db()
      .prepare(
        `SELECT SUBSTR(d.createdAt, 1, ?) AS bucket, COALESCE(SUM(d.verifiedAmount), 0) AS total
         FROM DepositRequest d
         LEFT JOIN AgentPaymentAccount apa ON apa.id = d.paymentAccountId
         WHERE d.status = 'confirmed' AND d.createdAt >= ? AND (? IS NULL OR apa.provider = ?)
         GROUP BY bucket ORDER BY bucket ASC`,
      )
      .all<{ bucket: string; total: number }>(sliceLen, cutoffIso, provider, provider);

    const wdSeries = await db()
      .prepare(
        `SELECT SUBSTR(w.createdAt, 1, ?) AS bucket, COALESCE(SUM(w.amount), 0) AS total
         FROM WithdrawalRequest w
         WHERE w.status = 'paid' AND w.createdAt >= ? AND (? IS NULL OR w.destinationProvider = ?)
         GROUP BY bucket ORDER BY bucket ASC`,
      )
      .all<{ bucket: string; total: number }>(sliceLen, cutoffIso, provider, provider);

    const bingoSalesSeries =
      product === "casino"
        ? []
        : await db()
            .prepare(
              `SELECT SUBSTR(lt.createdAt, 1, ?) AS bucket, COALESCE(SUM(le.amount), 0) AS total
               FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId
               WHERE lt.type = 'ticket' AND le.direction = 'DEBIT' AND lt.createdAt >= ?
               GROUP BY bucket`,
            )
            .all<{ bucket: string; total: number }>(sliceLen, cutoffIso);

    const bingoPrizesSeries =
      product === "casino"
        ? []
        : await db()
            .prepare(
              `SELECT SUBSTR(lt.createdAt, 1, ?) AS bucket, COALESCE(SUM(le.amount), 0) AS total
               FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId
               WHERE lt.type = 'prize' AND le.direction = 'CREDIT' AND lt.createdAt >= ?
               GROUP BY bucket`,
            )
            .all<{ bucket: string; total: number }>(sliceLen, cutoffIso);

    const casinoSeries =
      product === "bingo"
        ? []
        : await db()
            .prepare(
              `SELECT SUBSTR(createdAt, 1, ?) AS bucket, COALESCE(SUM(betAmount - winAmount), 0) AS ggr
               FROM GameBet WHERE createdAt >= ? GROUP BY bucket`,
            )
            .all<{ bucket: string; ggr: number }>(sliceLen, cutoffIso);

    const bucketSet = new Set<string>();
    for (const r of depSeries) bucketSet.add(r.bucket);
    for (const r of wdSeries) bucketSet.add(r.bucket);
    for (const r of bingoSalesSeries) bucketSet.add(r.bucket);
    for (const r of casinoSeries) bucketSet.add(r.bucket);
    if (bucketSet.size === 0) {
      bucketSet.add(new Date().toISOString().slice(0, sliceLen));
    }

    const depMap = new Map(depSeries.map((r) => [r.bucket, Number(r.total)]));
    const wdMap = new Map(wdSeries.map((r) => [r.bucket, Number(r.total)]));
    const bSaleMap = new Map(bingoSalesSeries.map((r) => [r.bucket, Number(r.total)]));
    const bPrizeMap = new Map(bingoPrizesSeries.map((r) => [r.bucket, Number(r.total)]));
    const casMap = new Map(casinoSeries.map((r) => [r.bucket, Number(r.ggr)]));

    const timeSeries = Array.from(bucketSet)
      .sort()
      .slice(-14)
      .map((bucket) => {
        const bGgr = (bSaleMap.get(bucket) ?? 0) - (bPrizeMap.get(bucket) ?? 0);
        const cGgr = casMap.get(bucket) ?? 0;
        return {
          bucket: range === "24h" ? `${bucket.slice(11, 13)}:00` : bucket,
          rawBucket: bucket,
          deposits: depMap.get(bucket) ?? 0,
          withdrawals: wdMap.get(bucket) ?? 0,
          bingoGgr: bGgr,
          casinoGgr: cGgr,
          ggr: bGgr + cGgr,
        };
      });

    const channelBreakdown = await db()
      .prepare(
        `SELECT COALESCE(apa.provider, 'direct') AS provider, COUNT(*) AS count, COALESCE(SUM(d.verifiedAmount), 0) AS amount
         FROM DepositRequest d
         LEFT JOIN AgentPaymentAccount apa ON apa.id = d.paymentAccountId
         WHERE d.status = 'confirmed' AND d.createdAt >= ?
         GROUP BY provider ORDER BY amount DESC`,
      )
      .all(cutoffIso);

    const kycBreakdown = await db()
      .prepare(
        `SELECT kycLevel, status, COUNT(*) AS count FROM User GROUP BY kycLevel, status ORDER BY kycLevel ASC`,
      )
      .all();

    const agentPerformance = await db()
      .prepare(
        `SELECT a.id, a.displayName, a.status, a.floatLimit, a.currentUnsettledAmount,
                COALESCE((SELECT SUM(d.verifiedAmount) FROM DepositRequest d WHERE d.agentId = a.id AND d.status = 'confirmed' AND d.createdAt >= ?), 0) AS depositsVolume
         FROM Agent a ORDER BY depositsVolume DESC LIMIT 10`,
      )
      .all(cutoffIso);

    const topPlayers = await db()
      .prepare(
        `SELECT u.id, u.phone, u.kycLevel, u.status, COALESCE(w.balance, 0) AS balance,
                COALESCE((SELECT SUM(gb.betAmount) FROM GameBet gb WHERE gb.userId = u.id AND gb.createdAt >= ?), 0) AS casinoBet,
                COALESCE((SELECT COUNT(*) FROM BingoCard bc WHERE bc.userId = u.id AND bc.createdAt >= ?), 0) AS bingoCards
         FROM User u LEFT JOIN Wallet w ON w.userId = u.id
         ORDER BY (balance + casinoBet) DESC LIMIT 8`,
      )
      .all(cutoffIso, cutoffIso);

    const activeBingoRounds = await db()
      .prepare(
        `SELECT r.id, r.status, r.pool, r.playerCount, t.name AS templateName
         FROM BingoRound r JOIN BingoRoomTemplate t ON t.id = r.templateId
         WHERE r.status IN ('lobby', 'drawing') ORDER BY r.createdAt DESC`,
      )
      .all();

    const settings = await settingsSvc.getAllSettings();
    const recentAudit = await db().prepare("SELECT * FROM AuditLog ORDER BY createdAt DESC LIMIT 20").all();
    const riskEvents = await db().prepare("SELECT * FROM RiskEvent ORDER BY createdAt DESC LIMIT 20").all();

    res.json({
      filters: { range, product, provider: provider ?? "all" },
      users,
      newUsersInRange,
      activeAgents,
      depositsPending,
      withdrawalsPending,
      kycPending,
      confirmedDepositsSum: Number(depAgg.total),
      confirmedDepositsCount: Number(depAgg.cnt),
      paidWithdrawalsSum: Number(wdAgg.total),
      paidWithdrawalsCount: Number(wdAgg.cnt),
      bingoSales,
      bingoPrizes,
      bingoGgr,
      casinoBets: Number(casinoAgg.totalBet),
      casinoWins: Number(casinoAgg.totalWin),
      casinoGgr,
      totalGgr,
      houseRevenue,
      zeroSum,
      timeSeries,
      channelBreakdown,
      kycBreakdown,
      agentPerformance,
      topPlayers,
      activeBingoRounds,
      settings,
      recentAudit,
      riskEvents,
    });
  }));

  // ---------- Dashboard Drill-Down Inspector ----------
  router.get("/drilldown", requirePermission("dashboard.view"), asyncHandler(async (req, res) => {
    const metric = typeof req.query.metric === "string" ? req.query.metric : "deposits";
    const provider = typeof req.query.provider === "string" && req.query.provider !== "all" ? req.query.provider : null;
    const bucket = typeof req.query.bucket === "string" && req.query.bucket.trim() ? req.query.bucket.trim() : null;

    if (metric === "deposits" || metric === "channel") {
      const items = await db()
        .prepare(
          `SELECT d.id, u.phone AS userPhone, COALESCE(apa.provider, 'direct') AS provider, d.claimedAmount, d.verifiedAmount, d.paymentRefCode, d.status, d.createdAt
           FROM DepositRequest d
           JOIN User u ON u.id = d.userId
           LEFT JOIN AgentPaymentAccount apa ON apa.id = d.paymentAccountId
           WHERE (? IS NULL OR COALESCE(apa.provider, 'direct') = ?)
             AND (? IS NULL OR d.createdAt LIKE ?)
           ORDER BY d.createdAt DESC LIMIT 50`,
        )
        .all(provider, provider, bucket, bucket ? `${bucket}%` : null);
      return res.json({ metric, title: provider ? `Deposits · ${provider.toUpperCase()}` : "Deposits Drill-Down", items });
    }

    if (metric === "withdrawals") {
      const items = await db()
        .prepare(
          `SELECT w.id, u.phone AS userPhone, w.amount, w.destinationProvider, w.destinationAccount, w.status, w.createdAt
           FROM WithdrawalRequest w JOIN User u ON u.id = w.userId
           WHERE (? IS NULL OR w.createdAt LIKE ?)
           ORDER BY w.createdAt DESC LIMIT 50`,
        )
        .all(bucket, bucket ? `${bucket}%` : null);
      return res.json({ metric, title: "Withdrawals Drill-Down", items });
    }

    if (metric === "players" || metric === "kyc") {
      const items = await db()
        .prepare(
          `SELECT u.id, u.phone, u.status, u.kycLevel, u.riskScore, COALESCE(w.balance, 0) AS balance, u.createdAt
           FROM User u LEFT JOIN Wallet w ON w.userId = u.id
           ORDER BY u.createdAt DESC LIMIT 50`,
        )
        .all();
      return res.json({ metric, title: "Players & KYC Breakdown", items });
    }

    if (metric === "bingo_ggr") {
      const items = await db()
        .prepare(
          `SELECT r.id, t.name AS templateName, r.status, r.pool, r.playerCount, r.createdAt
           FROM BingoRound r JOIN BingoRoomTemplate t ON t.id = r.templateId
           ORDER BY r.createdAt DESC LIMIT 40`,
        )
        .all();
      return res.json({ metric, title: "Bingo Rounds & Pool Breakdown", items });
    }

    if (metric === "casino_ggr") {
      const items = await db()
        .prepare(
          `SELECT gb.id, u.phone AS userPhone, gb.betAmount, gb.winAmount, (gb.betAmount - gb.winAmount) AS netGgr, gb.outcome, gb.createdAt
           FROM GameBet gb JOIN User u ON u.id = gb.userId
           ORDER BY gb.createdAt DESC LIMIT 50`,
        )
        .all();
      return res.json({ metric, title: "Casino Wager & GGR Breakdown", items });
    }

    const items = await db().prepare("SELECT * FROM RiskEvent ORDER BY createdAt DESC LIMIT 40").all();
    return res.json({ metric, title: "Risk & Security Alerts", items });
  }));

  // ---------- Role-Aware Operational Notifications ----------
  router.get("/notifications", asyncHandler(async (req, res) => {
    const perms = await getRolePermissions(req.auth!.role);
    const has = (p: string) => req.auth!.role === "super_admin" || perms.includes("*") || perms.includes(p);

    const notifications: Array<{
      id: string;
      severity: "info" | "warning" | "critical";
      title: string;
      detail: string;
      section: string;
      createdAt: string;
    }> = [];

    if (has("deposits.view") || req.auth!.role === "agent") {
      const pendingDep = await db()
        .prepare("SELECT id, claimedAmount, paymentRefCode, createdAt FROM DepositRequest WHERE status = 'awaiting_verification' ORDER BY createdAt DESC LIMIT 10")
        .all<{ id: string; claimedAmount: number; paymentRefCode: string | null; createdAt: string }>();
      for (const d of pendingDep) {
        notifications.push({
          id: `dep-${d.id}`,
          severity: "warning",
          title: `Deposit awaiting verification (${d.paymentRefCode || d.id.slice(0, 6)})`,
          detail: `${(d.claimedAmount / 100).toFixed(2)} ETB receipt submitted`,
          section: "finance",
          createdAt: d.createdAt,
        });
      }
    }

    if (has("withdrawals.view")) {
      const pendingWd = await db()
        .prepare("SELECT id, amount, destinationProvider, createdAt FROM WithdrawalRequest WHERE status = 'pending_admin' ORDER BY createdAt DESC LIMIT 10")
        .all<{ id: string; amount: number; destinationProvider: string; createdAt: string }>();
      for (const w of pendingWd) {
        notifications.push({
          id: `wd-${w.id}`,
          severity: "warning",
          title: `Withdrawal approval needed (${w.destinationProvider.toUpperCase()})`,
          detail: `${(w.amount / 100).toFixed(2)} ETB pending admin decision`,
          section: "finance",
          createdAt: w.createdAt,
        });
      }
    }

    if (has("kyc.review")) {
      const pendingKyc = await db()
        .prepare("SELECT k.id, u.phone, k.type, k.createdAt FROM KycDocument k JOIN User u ON u.id = k.userId WHERE k.status = 'pending' ORDER BY k.createdAt DESC LIMIT 8")
        .all<{ id: string; phone: string; type: string; createdAt: string }>();
      for (const k of pendingKyc) {
        notifications.push({
          id: `kyc-${k.id}`,
          severity: "info",
          title: `KYC review pending (${k.phone})`,
          detail: `Document type: ${k.type}`,
          section: "players",
          createdAt: k.createdAt,
        });
      }
    }

    if (has("audit.view")) {
      const risks = await db()
        .prepare("SELECT id, type, severity, createdAt FROM RiskEvent ORDER BY createdAt DESC LIMIT 8")
        .all<{ id: string; type: string; severity: string; createdAt: string }>();
      for (const r of risks) {
        notifications.push({
          id: `risk-${r.id}`,
          severity: r.severity === "high" || r.severity === "critical" ? "critical" : "warning",
          title: `Risk signal: ${r.type}`,
          detail: `Severity: ${r.severity.toUpperCase()}`,
          section: "audit",
          createdAt: r.createdAt,
        });
      }
    }

    if (has("agents.manage")) {
      const highFloat = await db()
        .prepare("SELECT id, displayName, currentUnsettledAmount, floatLimit, updatedAt FROM Agent WHERE floatLimit > 0 AND currentUnsettledAmount >= (floatLimit * 0.75)")
        .all<{ id: string; displayName: string; currentUnsettledAmount: number; floatLimit: number; updatedAt: string }>();
      for (const a of highFloat) {
        notifications.push({
          id: `agent-${a.id}`,
          severity: "critical",
          title: `Agent float threshold reached (${a.displayName})`,
          detail: `${(a.currentUnsettledAmount / 100).toFixed(0)} / ${(a.floatLimit / 100).toFixed(0)} ETB unsettled`,
          section: "agents",
          createdAt: a.updatedAt,
        });
      }
    }

    notifications.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    res.json({ items: notifications.slice(0, 25), unreadCount: notifications.length });
  }));

  // ---------- RBAC: Roles, Permissions & Staff Users (Super Admin) ----------
  router.get("/rbac/roles", requirePermission("rbac.manage"), asyncHandler(async (_req, res) => {
    const roles = await db().prepare("SELECT * FROM Role ORDER BY name ASC").all<{ id: string; name: string; description: string | null }>();
    const permissions = await db()
      .prepare("SELECT * FROM Permission ORDER BY `key` ASC")
      .all<{ id: string; key: string; description: string | null }>();
    const rolePerms = await db()
      .prepare(`SELECT rp.roleId, p.\`key\` AS \`key\` FROM RolePermission rp JOIN Permission p ON p.id = rp.permissionId`)
      .all<{ roleId: string; key: string }>();

    res.json({
      roles: roles.map((r) => ({
        ...r,
        permissions: rolePerms.filter((rp) => rp.roleId === r.id).map((rp) => rp.key),
      })),
      permissions,
    });
  }));

  router.put("/rbac/roles/:roleId/permissions", requirePermission("rbac.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ permissionKeys: z.array(z.string()) }).parse(req.body);
    const role = await db().prepare("SELECT * FROM Role WHERE id = ?").get<{ id: string; name: string }>(req.params.roleId);
    if (!role) throw new ApiError(404, "ROLE_NOT_FOUND", "Role not found");
    if (role.name === "super_admin") {
      throw new ApiError(400, "IMMUTABLE_ROLE", "super_admin permissions cannot be restricted");
    }

    const before = await getRolePermissions(role.name);
    await db().prepare("DELETE FROM RolePermission WHERE roleId = ?").run(role.id);
    for (const key of body.permissionKeys) {
      const perm = await db().prepare("SELECT id FROM Permission WHERE `key` = ?").get<{ id: string }>(key);
      if (perm) {
        await db()
          .prepare("INSERT OR IGNORE INTO RolePermission (id, roleId, permissionId) VALUES (?, ?, ?)")
          .run(newId(), role.id, perm.id);
      }
    }
    await audit({
      actorType: "staff",
      actorId: req.auth!.sub,
      action: "rbac.role.permissions.update",
      entityType: "role",
      entityId: role.id,
      before,
      after: body.permissionKeys,
      req,
    });
    res.json({ roleId: role.id, name: role.name, permissions: body.permissionKeys });
  }));

  router.get("/rbac/staff", requirePermission("rbac.manage"), asyncHandler(async (_req, res) => {
    const staff = await db()
      .prepare(
        `SELECT s.id, s.email, s.role, s.status, s.totpEnabled, s.ipAllowlist, s.lastLoginAt, s.createdAt,
                a.id AS agentId, a.displayName AS agentDisplayName
         FROM StaffUser s LEFT JOIN Agent a ON a.staffUserId = s.id
         ORDER BY s.createdAt DESC`,
      )
      .all();
    res.json({ items: staff });
  }));

  router.post("/rbac/staff", requirePermission("rbac.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      email: z.string().email(),
      password: z.string().min(8),
      role: z.enum(["super_admin", "admin", "finance", "agent", "support"]),
      ipAllowlist: z.string().optional(),
      agentDisplayName: z.string().optional(),
    }).parse(req.body);

    const email = body.email.toLowerCase().trim();
    if (await db().prepare("SELECT id FROM StaffUser WHERE email = ?").get(email)) {
      throw new ApiError(409, "EMAIL_EXISTS", "Staff email already exists");
    }
    const id = newId();
    const hash = await bcrypt.hash(body.password, 10);
    await db()
      .prepare("INSERT INTO StaffUser (id, email, passwordHash, role, status, ipAllowlist) VALUES (?, ?, ?, ?, 'active', ?)")
      .run(id, email, hash, body.role, body.ipAllowlist ?? null);

    if (body.role === "agent") {
      await db()
        .prepare("INSERT INTO Agent (id, staffUserId, displayName, status) VALUES (?, ?, ?, 'active')")
        .run(newId(), id, body.agentDisplayName || email.split("@")[0]);
    }
    await audit({
      actorType: "staff",
      actorId: req.auth!.sub,
      action: "rbac.staff.create",
      entityType: "staff",
      entityId: id,
      after: { email, role: body.role },
      req,
    });
    res.status(201).json({ id, email, role: body.role, status: "active" });
  }));

  router.patch("/rbac/staff/:id", requirePermission("rbac.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      role: z.enum(["super_admin", "admin", "finance", "agent", "support"]).optional(),
      status: z.enum(["active", "suspended"]).optional(),
      ipAllowlist: z.string().nullable().optional(),
      resetTotp: z.boolean().optional(),
    }).parse(req.body);

    const existing = await db()
      .prepare("SELECT id, email, role, status, totpEnabled FROM StaffUser WHERE id = ?")
      .get<{ id: string; email: string; role: string; status: string; totpEnabled: number }>(req.params.id);
    if (!existing) throw new ApiError(404, "STAFF_NOT_FOUND", "Staff user not found");
    if (existing.id === req.auth!.sub && body.status === "suspended") {
      throw new ApiError(400, "CANNOT_SELF_SUSPEND", "Cannot suspend your own account");
    }

    await db()
      .prepare(
        `UPDATE StaffUser SET
           role = COALESCE(?, role),
           status = COALESCE(?, status),
           ipAllowlist = CASE WHEN ? THEN ? ELSE ipAllowlist END,
           totpEnabled = CASE WHEN ? THEN 0 ELSE totpEnabled END,
           totpSecret = CASE WHEN ? THEN NULL ELSE totpSecret END,
           updatedAt = ?
         WHERE id = ?`,
      )
      .run(
        body.role ?? null,
        body.status ?? null,
        body.ipAllowlist !== undefined ? 1 : 0,
        body.ipAllowlist ?? null,
        body.resetTotp ? 1 : 0,
        body.resetTotp ? 1 : 0,
        nowIso(),
        req.params.id,
      );

    await audit({
      actorType: "staff",
      actorId: req.auth!.sub,
      action: "rbac.staff.update",
      entityType: "staff",
      entityId: req.params.id,
      before: existing,
      after: body,
      req,
    });
    res.json({ ok: true });
  }));

  // ---------- Players & KYC ----------
  router.get("/players", requirePermission("users.view"), asyncHandler(async (req, res) => {
    const q = typeof req.query.q === "string" ? `%${req.query.q.trim()}%` : "%";
    const items = await db()
      .prepare(
        `SELECT u.id, u.phone, u.email, u.status, u.kycLevel, u.language, u.referralCode, u.riskScore, u.lastLoginAt, u.createdAt,
                COALESCE(w.balance, 0) AS balance, COALESCE(w.lockedBalance, 0) AS lockedBalance,
                COALESCE(dbal.balance, 0) AS demoBalance
         FROM User u
         LEFT JOIN Wallet w ON w.userId = u.id
         LEFT JOIN DemoBalance dbal ON dbal.userId = u.id
         WHERE u.phone LIKE ? OR COALESCE(u.referralCode, '') LIKE ?
         ORDER BY u.createdAt DESC LIMIT 100`,
      )
      .all(q, q);
    res.json({ items });
  }));

  router.patch("/players/:id", requirePermission("users.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      status: z.enum(["active", "suspended", "self_excluded", "closed"]).optional(),
      kycLevel: z.number().int().min(0).max(2).optional(),
    }).parse(req.body);
    const before = await db().prepare("SELECT id, status, kycLevel FROM User WHERE id = ?").get(req.params.id);
    if (!before) throw new ApiError(404, "USER_NOT_FOUND", "Player not found");

    await db()
      .prepare("UPDATE User SET status = COALESCE(?, status), kycLevel = COALESCE(?, kycLevel), updatedAt = ? WHERE id = ?")
      .run(body.status ?? null, body.kycLevel ?? null, nowIso(), req.params.id);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "player.update", entityType: "user", entityId: req.params.id, before, after: body, req });
    res.json({ ok: true });
  }));

  router.get("/players/:id/ledger", requirePermission("ledger.view"), asyncHandler(async (req, res) => {
    const acc = await db().prepare("SELECT id FROM LedgerAccount WHERE code = ?").get<{ id: string }>(ledgerSvc.userAccountCode(req.params.id));
    if (!acc) return res.json({ items: [], drift: { ok: true, drift: 0 } });
    const items = await db()
      .prepare(
        `SELECT le.id, lt.type, le.direction, le.amount, le.balanceAfter, lt.idempotencyKey, le.createdAt
         FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId
         WHERE le.accountId = ? ORDER BY le.createdAt DESC LIMIT 100`,
      )
      .all(acc.id);
    const drift = await ledgerSvc.verifyWalletDrift(req.params.id);
    res.json({ items, drift });
  }));

  router.get("/kyc", requirePermission("kyc.review"), asyncHandler(async (_req, res) => {
    const items = await db()
      .prepare(
        `SELECT k.*, u.phone AS userPhone, u.kycLevel FROM KycDocument k JOIN User u ON u.id = k.userId ORDER BY k.createdAt DESC LIMIT 100`,
      )
      .all();
    res.json({ items });
  }));

  router.post("/kyc/:id/review", requirePermission("kyc.review"), asyncHandler(async (req, res) => {
    const body = z.object({ action: z.enum(["approve", "reject"]), reason: z.string().optional() }).parse(req.body);
    const status = body.action === "approve" ? "approved" : "rejected";
    await db()
      .prepare("UPDATE KycDocument SET status = ?, reviewerId = ?, reviewedAt = ?, rejectReason = ? WHERE id = ?")
      .run(status, req.auth!.sub, nowIso(), body.reason ?? null, req.params.id);
    const doc = await db().prepare("SELECT * FROM KycDocument WHERE id = ?").get<{ id: string; userId: string }>(req.params.id);
    if (!doc) throw new ApiError(404, "KYC_NOT_FOUND", "KYC document not found");
    if (body.action === "approve") {
      await db().prepare("UPDATE User SET kycLevel = 1, updatedAt = ? WHERE id = ?").run(nowIso(), doc.userId);
    }
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: `kyc.${body.action}`, entityType: "kyc", entityId: doc.id, req });
    res.json(doc);
  }));

  // ---------- Deposits, Withdrawals, Agents & Settlements ----------
  router.get("/deposits", requirePermission("deposits.view"), asyncHandler(async (req, res) => {
    const status = typeof req.query.status === "string" && req.query.status !== "all" ? req.query.status : null;
    const items = await db()
      .prepare(
        `SELECT d.*, u.phone AS userPhone, a.displayName AS agentName, apa.provider, apa.accountNumber
         FROM DepositRequest d
         JOIN User u ON u.id = d.userId
         LEFT JOIN Agent a ON a.id = d.agentId
         LEFT JOIN AgentPaymentAccount apa ON apa.id = d.paymentAccountId
         WHERE (? IS NULL OR d.status = ?)
         ORDER BY d.createdAt DESC LIMIT 100`,
      )
      .all(status, status);
    res.json({ items });
  }));

  router.post("/deposits/:id/verify", requirePermission("deposit.verify"), requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z.object({
      action: z.enum(["confirm", "reject"]),
      verifiedAmount: z.number().int().positive().optional(),
      rejectReason: z.string().optional(),
    }).parse(req.body);
    const updated = (await paymentsSvc.verifyDeposit({
      depositId: req.params.id,
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      ...body,
    })) as { id: string };
    await saveIdempotencyResponse(req, updated);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: `admin.deposit.${body.action}`, entityType: "deposit", entityId: updated.id, after: updated, req });
    res.json(updated);
  }));

  router.get("/withdrawals", requirePermission("withdrawals.view"), asyncHandler(async (_req, res) => {
    const items = await db()
      .prepare(
        `SELECT w.*, u.phone AS userPhone, u.kycLevel, a.displayName AS assignedAgentName
         FROM WithdrawalRequest w
         JOIN User u ON u.id = w.userId
         LEFT JOIN Agent a ON a.id = w.assignedAgentId
         ORDER BY w.createdAt DESC LIMIT 100`,
      )
      .all();
    res.json({ items });
  }));

  router.post("/withdrawals/:id/decision", requirePermission("withdrawal.approve"), requireIdempotencyKey, asyncHandler(async (req, res) => {
    const body = z.object({ action: z.enum(["approve", "reject"]), assignAgentId: z.string().optional() }).parse(req.body);
    const wr = (await paymentsSvc.approveOrRejectWithdrawal({
      withdrawalId: req.params.id,
      adminId: req.auth!.sub,
      ...body,
    })) as { id: string };
    await saveIdempotencyResponse(req, wr);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: `withdrawal.${body.action}`, entityType: "withdrawal", entityId: wr.id, after: wr, req });
    res.json(wr);
  }));

  router.get("/agents", requirePermission("agents.manage"), asyncHandler(async (_req, res) => {
    const agents = await db()
      .prepare(
        `SELECT a.*, s.email AS staffEmail FROM Agent a LEFT JOIN StaffUser s ON s.id = a.staffUserId ORDER BY a.createdAt DESC`,
      )
      .all<{ id: string; displayName: string; status: string; dailyLimit: number; floatLimit: number; currentUnsettledAmount: number }>();

    const start = new Date(Date.now() - 30 * 86400 * 1000);
    const end = new Date();
    const enriched = await Promise.all(
      agents.map(async (ag) => ({
        ...ag,
        paymentAccounts: await db().prepare("SELECT * FROM AgentPaymentAccount WHERE agentId = ?").all(ag.id),
        settlement30d: await paymentsSvc.computeAgentSettlementSummary(ag.id, start, end),
      })),
    );
    const commissionRules = await db().prepare("SELECT * FROM CommissionRule ORDER BY effectiveFrom DESC LIMIT 20").all();
    res.json({ items: enriched, commissionRules });
  }));

  router.post("/agents/:id/accounts", requirePermission("agents.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      provider: z.enum(["telebirr", "cbe", "awash", "abyssinia", "dashen"]),
      accountNumber: z.string().min(5),
      accountName: z.string().min(2),
      minAmount: z.number().int().positive().default(1000),
      maxAmount: z.number().int().positive().default(5000000),
    }).parse(req.body);
    const id = newId();
    await db()
      .prepare(
        `INSERT INTO AgentPaymentAccount (id, agentId, provider, accountNumber, accountName, minAmount, maxAmount)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, req.params.id, body.provider, body.accountNumber, body.accountName, body.minAmount, body.maxAmount);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "agent.account.add", entityType: "agent", entityId: req.params.id, after: body, req });
    res.status(201).json({ id, ...body });
  }));

  router.patch("/agents/:id", requirePermission("agents.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      status: z.enum(["active", "suspended", "offline"]).optional(),
      dailyLimit: z.number().int().positive().optional(),
      floatLimit: z.number().int().positive().optional(),
    }).parse(req.body);
    await db()
      .prepare(
        `UPDATE Agent SET status = COALESCE(?, status), dailyLimit = COALESCE(?, dailyLimit), floatLimit = COALESCE(?, floatLimit), updatedAt = ? WHERE id = ?`,
      )
      .run(body.status ?? null, body.dailyLimit ?? null, body.floatLimit ?? null, nowIso(), req.params.id);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "agent.update", entityType: "agent", entityId: req.params.id, after: body, req });
    res.json({ ok: true });
  }));

  router.post("/commissions", requirePermission("agents.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      scope: z.enum(["global", "agent"]).default("global"),
      agentId: z.string().optional(),
      operation: z.enum(["deposit", "withdrawal"]),
      rateBps: z.number().int().min(0).max(3000),
    }).parse(req.body);
    const id = newId();
    await db()
      .prepare("INSERT INTO CommissionRule (id, scope, agentId, operation, rateBps, createdBy) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, body.scope, body.agentId ?? null, body.operation, body.rateBps, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "commission.rule.create", entityType: "commission", entityId: id, after: body, req });
    res.status(201).json({ id, ...body });
  }));

  // ---------- Double-Entry Ledger Explorer ----------
  router.get("/ledger", requirePermission("ledger.view"), asyncHandler(async (_req, res) => {
    const zeroSum = await ledgerSvc.verifyZeroSum();
    const accounts = await db()
      .prepare(
        `SELECT la.id, la.code, la.type, la.name,
                COALESCE(SUM(CASE WHEN le.direction='CREDIT' THEN le.amount ELSE -le.amount END), 0) AS balance
         FROM LedgerAccount la
         LEFT JOIN LedgerEntry le ON le.accountId = la.id
         GROUP BY la.id, la.code, la.type, la.name
         ORDER BY la.type ASC, la.code ASC LIMIT 100`,
      )
      .all();
    const transactions = await db()
      .prepare(
        `SELECT lt.id, lt.type, lt.referenceType, lt.referenceId, lt.idempotencyKey, lt.createdBy, lt.createdAt,
                (SELECT COUNT(*) FROM LedgerEntry le WHERE le.transactionId = lt.id) AS entryCount,
                (SELECT COALESCE(SUM(le.amount), 0) FROM LedgerEntry le WHERE le.transactionId = lt.id AND le.direction = 'CREDIT') AS volume
         FROM LedgerTransaction lt ORDER BY lt.createdAt DESC LIMIT 60`,
      )
      .all();
    res.json({ zeroSum, accounts, transactions });
  }));

  // ---------- Bingo & Games Management ----------
  router.get("/bingo", requirePermission("bingo.manage"), asyncHandler(async (_req, res) => {
    const templates = await db()
      .prepare("SELECT * FROM BingoRoomTemplate ORDER BY ticketPrice ASC")
      .all<{ id: string; stages: string; isActive: number }>();
    const rounds = await db()
      .prepare(
        `SELECT r.*, t.name AS templateName FROM BingoRound r JOIN BingoRoomTemplate t ON t.id = r.templateId
         ORDER BY r.createdAt DESC LIMIT 30`,
      )
      .all();
    res.json({
      templates: templates.map((t) => ({ ...t, stages: JSON.parse(t.stages), isActive: Boolean(t.isActive) })),
      rounds,
    });
  }));

  router.post("/bingo/templates", requirePermission("bingo.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(2),
      ticketPrice: z.number().int().positive(),
      houseBps: z.number().int().min(0).max(5000).default(1500),
      minPlayers: z.number().int().min(1).default(2),
      maxCardsPerPlayer: z.number().int().min(1).max(20).default(5),
      lobbyCountdownSec: z.number().int().min(10).max(600).default(45),
      drawIntervalSec: z.number().int().min(1).max(30).default(4),
      stages: z.array(z.object({ name: z.string(), bps: z.number().int().positive() })),
    }).parse(req.body);
    bingoSvc.validateStages(body.stages);
    const id = newId();
    await db()
      .prepare(
        `INSERT INTO BingoRoomTemplate
         (id, name, ticketPrice, houseBps, minPlayers, maxCardsPerPlayer, lobbyCountdownSec, drawIntervalSec, stages)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        body.name,
        body.ticketPrice,
        body.houseBps,
        body.minPlayers,
        body.maxCardsPerPlayer,
        body.lobbyCountdownSec,
        body.drawIntervalSec,
        JSON.stringify(body.stages),
      );
    const tpl = await db().prepare("SELECT * FROM BingoRoomTemplate WHERE id = ?").get(id);
    const round = await bingoSvc.createRound(id);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "bingo.template.create", entityType: "bingo_template", entityId: id, req });
    res.status(201).json({ template: tpl, initialRound: round });
  }));

  router.patch("/bingo/templates/:id", requirePermission("bingo.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(2).optional(),
      ticketPrice: z.number().int().positive().optional(),
      isActive: z.boolean().optional(),
      houseBps: z.number().int().min(0).max(5000).optional(),
      minPlayers: z.number().int().min(1).max(20).optional(),
      maxCardsPerPlayer: z.number().int().min(1).max(20).optional(),
      lobbyCountdownSec: z.number().int().min(10).max(600).optional(),
      drawIntervalSec: z.number().int().min(1).max(30).optional(),
    }).parse(req.body);
    await db()
      .prepare(
        `UPDATE BingoRoomTemplate SET
           name = COALESCE(?, name),
           ticketPrice = COALESCE(?, ticketPrice),
           isActive = COALESCE(?, isActive),
           houseBps = COALESCE(?, houseBps),
           minPlayers = COALESCE(?, minPlayers),
           maxCardsPerPlayer = COALESCE(?, maxCardsPerPlayer),
           lobbyCountdownSec = COALESCE(?, lobbyCountdownSec),
           drawIntervalSec = COALESCE(?, drawIntervalSec),
           updatedAt = ?
         WHERE id = ?`,
      )
      .run(
        body.name ?? null,
        body.ticketPrice ?? null,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        body.houseBps ?? null,
        body.minPlayers ?? null,
        body.maxCardsPerPlayer ?? null,
        body.lobbyCountdownSec ?? null,
        body.drawIntervalSec ?? null,
        nowIso(),
        req.params.id,
      );
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "bingo.template.update", entityType: "bingo_template", entityId: req.params.id, after: body, req });
    res.json({ ok: true });
  }));

  // ---------- Lucky 50 Admin Management ----------
  router.get("/lucky50", requirePermission("games.manage"), asyncHandler(async (_req, res) => {
    await lucky50Svc.ensureLucky50Rounds();
    const config = await lucky50Svc.getLucky50Config();
    const templates = await db()
      .prepare("SELECT * FROM Lucky50RoomTemplate ORDER BY ticketPrice ASC")
      .all<Record<string, unknown> & { isActive: number }>();
    const rounds = await db()
      .prepare(
        `SELECT r.*, t.name AS roomName, t.ticketPrice
         FROM Lucky50Round r
         JOIN Lucky50RoomTemplate t ON t.id = r.templateId
         ORDER BY r.createdAt DESC LIMIT 35`,
      )
      .all();
    const kpi = (await db()
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM Lucky50Round WHERE status = 'settled') AS settledRounds,
           (SELECT COUNT(*) FROM Lucky50Ticket) AS totalTicketsSold,
           (SELECT COALESCE(SUM(pool), 0) FROM Lucky50Round WHERE status = 'settled') AS settledVolume,
           (SELECT COALESCE(SUM(prize), 0) FROM Lucky50Ticket WHERE \`rank\` IN (1, 2)) AS totalPrizesPaid`,
      )
      .get<{ settledRounds: number; totalTicketsSold: number; settledVolume: number; totalPrizesPaid: number }>())!;
    res.json({
      config,
      templates: templates.map((t) => ({ ...t, isActive: Boolean(t.isActive) })),
      rounds,
      kpi: {
        settledRounds: Number(kpi.settledRounds),
        totalTicketsSold: Number(kpi.totalTicketsSold),
        settledVolume: Number(kpi.settledVolume),
        totalPrizesPaid: Number(kpi.totalPrizesPaid),
        houseGgr: Number(kpi.settledVolume) - Number(kpi.totalPrizesPaid),
      },
    });
  }));

  router.post("/lucky50/templates", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(2),
      ticketPrice: z.number().int().positive(),
      firstBps: z.number().int().min(1000).max(9000).default(6000),
      secondBps: z.number().int().min(500).max(5000).default(2000),
      houseBps: z.number().int().min(0).max(5000).default(2000),
      maxCardsPerPlayer: z.number().int().min(1).max(50).default(50),
    }).parse(req.body);
    if (body.firstBps + body.secondBps + body.houseBps !== 10000) {
      throw new ApiError(400, "INVALID_SPLIT", "1st + 2nd + House bps must equal 10000 (100%)");
    }
    const id = newId();
    await db()
      .prepare(
        `INSERT INTO Lucky50RoomTemplate
         (id, name, ticketPrice, firstBps, secondBps, houseBps, maxCardsPerPlayer, isActive)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(id, body.name, body.ticketPrice, body.firstBps, body.secondBps, body.houseBps, body.maxCardsPerPlayer);
    await lucky50Svc.ensureLucky50Rounds();
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "lucky50.template.create", entityType: "lucky50_template", entityId: id, after: body, req });
    res.status(201).json(await db().prepare("SELECT * FROM Lucky50RoomTemplate WHERE id = ?").get(id));
  }));

  router.patch("/lucky50/templates/:id", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const existing = await db().prepare("SELECT * FROM Lucky50RoomTemplate WHERE id = ?").get<lucky50Svc.Lucky50TemplateRow>(req.params.id);
    if (!existing) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Lucky 50 room not found");
    const body = z.object({
      name: z.string().min(2).optional(),
      ticketPrice: z.number().int().positive().optional(),
      firstBps: z.number().int().min(1000).max(9000).optional(),
      secondBps: z.number().int().min(500).max(5000).optional(),
      houseBps: z.number().int().min(0).max(5000).optional(),
      maxCardsPerPlayer: z.number().int().min(1).max(50).optional(),
      isActive: z.boolean().optional(),
    }).parse(req.body);
    const f = body.firstBps ?? existing.firstBps;
    const s = body.secondBps ?? existing.secondBps;
    const h = body.houseBps ?? existing.houseBps;
    if (f + s + h !== 10000) {
      throw new ApiError(400, "INVALID_SPLIT", "1st + 2nd + House bps must equal 10000 (100%)");
    }
    await db()
      .prepare(
        `UPDATE Lucky50RoomTemplate SET
           name = COALESCE(?, name),
           ticketPrice = COALESCE(?, ticketPrice),
           firstBps = ?,
           secondBps = ?,
           houseBps = ?,
           maxCardsPerPlayer = COALESCE(?, maxCardsPerPlayer),
           isActive = COALESCE(?, isActive)
         WHERE id = ?`,
      )
      .run(
        body.name ?? null,
        body.ticketPrice ?? null,
        f,
        s,
        h,
        body.maxCardsPerPlayer ?? null,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        req.params.id,
      );
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "lucky50.template.update", entityType: "lucky50_template", entityId: req.params.id, after: body, req });
    res.json({ ok: true });
  }));

  router.put("/lucky50/config", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      enabled: z.boolean().optional(),
      drawDelayMs: z.number().int().min(1500).max(15000).optional(),
      rulesText: z.string().min(10).max(1500).optional(),
    }).parse(req.body);
    if (body.enabled !== undefined) await settingsSvc.setSetting("lucky50.enabled", body.enabled, req.auth!.sub);
    if (body.drawDelayMs !== undefined) await settingsSvc.setSetting("lucky50.draw_delay_ms", body.drawDelayMs, req.auth!.sub);
    if (body.rulesText !== undefined) await settingsSvc.setSetting("lucky50.rules_text", body.rulesText, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "lucky50.config.update", entityType: "setting", entityId: "lucky50", after: body, req });
    res.json(await lucky50Svc.getLucky50Config());
  }));

  // ---------- Hi-Lo Admin Management ----------
  router.get("/hilo", requirePermission("games.manage"), asyncHandler(async (_req, res) => {
    const config = await hiloSvc.getHiLoConfig();
    const kpiReal = (await db()
      .prepare(
        `SELECT COUNT(*) AS sessions, COALESCE(SUM(betAmount), 0) AS wagered, COALESCE(SUM(payoutAmount), 0) AS paid
         FROM HiLoSession WHERE mode = 'real' AND status != 'active'`,
      )
      .get<{ sessions: number; wagered: number; paid: number }>())!;
    const kpiDemo = (await db()
      .prepare(
        `SELECT COUNT(*) AS sessions, COALESCE(SUM(betAmount), 0) AS wagered, COALESCE(SUM(payoutAmount), 0) AS paid
         FROM HiLoSession WHERE mode = 'demo' AND status != 'active'`,
      )
      .get<{ sessions: number; wagered: number; paid: number }>())!;
    const recentSessions = await db()
      .prepare(
        `SELECT h.id, h.userId, u.phone AS userPhone, h.mode, h.betAmount, h.currentRank, h.currentSuit,
                h.stepIndex, h.skipsUsed, h.multiplierBps, h.payoutAmount, h.status, h.createdAt, h.settledAt
         FROM HiLoSession h LEFT JOIN User u ON u.id = h.userId
         ORDER BY h.createdAt DESC LIMIT 30`,
      )
      .all();
    res.json({
      config,
      kpi: {
        real: {
          sessions: Number(kpiReal.sessions),
          wagered: Number(kpiReal.wagered),
          paid: Number(kpiReal.paid),
          ggr: Number(kpiReal.wagered) - Number(kpiReal.paid),
        },
        demo: {
          sessions: Number(kpiDemo.sessions),
          wagered: Number(kpiDemo.wagered),
          paid: Number(kpiDemo.paid),
          ggr: Number(kpiDemo.wagered) - Number(kpiDemo.paid),
        },
      },
      recentSessions,
    });
  }));

  router.put("/hilo/config", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      enabled: z.boolean().optional(),
      targetRtpBps: z.number().int().min(8000).max(9900).optional(),
      equalMultiplierBps: z.number().int().min(5000).max(20000).optional(),
      minBetSantim: z.number().int().min(100).max(1000000).optional(),
      maxBetSantim: z.number().int().min(100).max(5000000).optional(),
      maxSkips: z.number().int().min(0).max(10).optional(),
      allowDemo: z.boolean().optional(),
      allowReal: z.boolean().optional(),
      rulesText: z.string().min(10).max(1500).optional(),
    }).parse(req.body);
    if (body.enabled !== undefined) await settingsSvc.setSetting("hilo.enabled", body.enabled, req.auth!.sub);
    if (body.targetRtpBps !== undefined) await settingsSvc.setSetting("hilo.target_rtp_bps", body.targetRtpBps, req.auth!.sub);
    if (body.equalMultiplierBps !== undefined) await settingsSvc.setSetting("hilo.equal_multiplier_bps", body.equalMultiplierBps, req.auth!.sub);
    if (body.minBetSantim !== undefined) await settingsSvc.setSetting("hilo.min_bet_santim", body.minBetSantim, req.auth!.sub);
    if (body.maxBetSantim !== undefined) await settingsSvc.setSetting("hilo.max_bet_santim", body.maxBetSantim, req.auth!.sub);
    if (body.maxSkips !== undefined) await settingsSvc.setSetting("hilo.max_skips", body.maxSkips, req.auth!.sub);
    if (body.allowDemo !== undefined) await settingsSvc.setSetting("hilo.allow_demo", body.allowDemo, req.auth!.sub);
    if (body.allowReal !== undefined) await settingsSvc.setSetting("hilo.allow_real", body.allowReal, req.auth!.sub);
    if (body.rulesText !== undefined) await settingsSvc.setSetting("hilo.rules_text", body.rulesText, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "hilo.config.update", entityType: "setting", entityId: "hilo", after: body, req });
    res.json(await hiloSvc.getHiLoConfig());
  }));

  // ---------- Slots RNG/RTP Admin Management ----------
  router.get("/slots", requirePermission("games.manage"), asyncHandler(async (_req, res) => {
    res.json({
      config: await slotSvc.getSlotConfig(),
      nativeTheoreticalRtp: slotSvc.computeTheoreticalRtp(),
      paytable3Oak: slotSvc.PAYTABLE_3OAK,
    });
  }));

  router.put("/slots/config", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      enabled: z.boolean().optional(),
      targetRtpBps: z.number().int().min(8000).max(9646).optional(),
      minBetSantim: z.number().int().min(100).max(500000).optional(),
      maxBetSantim: z.number().int().min(100).max(5000000).optional(),
    }).parse(req.body);
    if (body.enabled !== undefined) await settingsSvc.setSetting("slots.enabled", body.enabled, req.auth!.sub);
    if (body.targetRtpBps !== undefined) await settingsSvc.setSetting("slots.target_rtp_bps", body.targetRtpBps, req.auth!.sub);
    if (body.minBetSantim !== undefined) await settingsSvc.setSetting("slots.min_bet_santim", body.minBetSantim, req.auth!.sub);
    if (body.maxBetSantim !== undefined) await settingsSvc.setSetting("slots.max_bet_santim", body.maxBetSantim, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "slots.config.update", entityType: "setting", entityId: "slots", after: body, req });
    res.json(await slotSvc.getSlotConfig());
  }));

  // ---------- Crash (Addis Jet) Admin Management ----------
  router.get("/crash", requirePermission("games.manage"), asyncHandler(async (_req, res) => {
    await crashSvc.ensureCrashRounds();
    const config = await crashSvc.getCrashConfig();
    const templates = await db().prepare("SELECT * FROM CrashRoomTemplate ORDER BY minBet ASC").all();
    const stats = (await db()
      .prepare(
        `SELECT COUNT(*) AS totalBets,
                COALESCE(SUM(CASE WHEN mode='real' THEN betAmount ELSE 0 END), 0) AS realWagered,
                COALESCE(SUM(CASE WHEN mode='real' THEN payoutAmount ELSE 0 END), 0) AS realPaid,
                COALESCE(SUM(CASE WHEN mode='demo' THEN betAmount ELSE 0 END), 0) AS demoWagered
         FROM CrashBet`,
      )
      .get<{ totalBets: number; realWagered: number; realPaid: number; demoWagered: number }>())!;
    const recentRounds = await db()
      .prepare(
        `SELECT cr.*, tpl.name AS roomName FROM CrashRound cr
         JOIN CrashRoomTemplate tpl ON tpl.id = cr.templateId
         ORDER BY cr.createdAt DESC LIMIT 20`,
      )
      .all();
    res.json({
      config,
      templates,
      stats: {
        totalBets: Number(stats.totalBets),
        realWagered: Number(stats.realWagered),
        realPaid: Number(stats.realPaid),
        realGgr: Number(stats.realWagered) - Number(stats.realPaid),
        demoWagered: Number(stats.demoWagered),
      },
      recentRounds,
    });
  }));

  router.put("/crash/config", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      enabled: z.boolean().optional(),
      targetRtpBps: z.number().int().min(8000).max(9900).optional(),
      maxMultiplierBps: z.number().int().min(20000).max(10000000).optional(),
      allowDemo: z.boolean().optional(),
      allowReal: z.boolean().optional(),
      rulesText: z.string().min(10).max(1500).optional(),
    }).parse(req.body);
    if (body.enabled !== undefined) await settingsSvc.setSetting("crash.enabled", body.enabled, req.auth!.sub);
    if (body.targetRtpBps !== undefined) await settingsSvc.setSetting("crash.target_rtp_bps", body.targetRtpBps, req.auth!.sub);
    if (body.maxMultiplierBps !== undefined) await settingsSvc.setSetting("crash.max_multiplier_bps", body.maxMultiplierBps, req.auth!.sub);
    if (body.allowDemo !== undefined) await settingsSvc.setSetting("crash.allow_demo", body.allowDemo, req.auth!.sub);
    if (body.allowReal !== undefined) await settingsSvc.setSetting("crash.allow_real", body.allowReal, req.auth!.sub);
    if (body.rulesText !== undefined) await settingsSvc.setSetting("crash.rules_text", body.rulesText, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "crash.config.update", entityType: "setting", entityId: "crash", after: body, req });
    res.json(await crashSvc.getCrashConfig());
  }));

  router.post("/crash/templates", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(2),
      minBet: z.number().int().positive(),
      maxBet: z.number().int().positive(),
      bettingWindowSec: z.number().int().min(3).max(30).default(7),
      maxMultiplierBps: z.number().int().min(20000).max(10000000).default(1000000),
    }).parse(req.body);
    const id = newId();
    await db()
      .prepare(
        `INSERT INTO CrashRoomTemplate (id, name, minBet, maxBet, bettingWindowSec, maxMultiplierBps, isActive)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(id, body.name, body.minBet, body.maxBet, body.bettingWindowSec, body.maxMultiplierBps);
    await crashSvc.createCrashRound(id);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "crash.template.create", entityType: "crash_template", entityId: id, after: body, req });
    res.status(201).json(await db().prepare("SELECT * FROM CrashRoomTemplate WHERE id = ?").get(id));
  }));

  router.patch("/crash/templates/:id", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(2).optional(),
      minBet: z.number().int().positive().optional(),
      maxBet: z.number().int().positive().optional(),
      bettingWindowSec: z.number().int().min(3).max(30).optional(),
      isActive: z.boolean().optional(),
    }).parse(req.body);
    await db()
      .prepare(
        `UPDATE CrashRoomTemplate SET
           name = COALESCE(?, name),
           minBet = COALESCE(?, minBet),
           maxBet = COALESCE(?, maxBet),
           bettingWindowSec = COALESCE(?, bettingWindowSec),
           isActive = COALESCE(?, isActive)
         WHERE id = ?`,
      )
      .run(
        body.name ?? null,
        body.minBet ?? null,
        body.maxBet ?? null,
        body.bettingWindowSec ?? null,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        req.params.id,
      );
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "crash.template.update", entityType: "crash_template", entityId: req.params.id, after: body, req });
    res.json(await db().prepare("SELECT * FROM CrashRoomTemplate WHERE id = ?").get(req.params.id));
  }));

  // ---------- Mines (5x5) Admin Management ----------
  router.get("/mines", requirePermission("games.manage"), asyncHandler(async (_req, res) => {
    const config = await minesSvc.getMinesConfig();
    const stats = (await db()
      .prepare(
        `SELECT COUNT(*) AS totalSessions,
                COALESCE(SUM(CASE WHEN mode='real' THEN betAmount ELSE 0 END), 0) AS realWagered,
                COALESCE(SUM(CASE WHEN mode='real' THEN payoutAmount ELSE 0 END), 0) AS realPaid,
                COALESCE(SUM(CASE WHEN mode='demo' THEN betAmount ELSE 0 END), 0) AS demoWagered
         FROM MinesSession`,
      )
      .get<{ totalSessions: number; realWagered: number; realPaid: number; demoWagered: number }>())!;
    const recentSessions = await db()
      .prepare(
        `SELECT ms.id, ms.mode, ms.betAmount, ms.mineCount, ms.multiplierBps, ms.payoutAmount, ms.status, ms.createdAt, u.phone AS userPhone
         FROM MinesSession ms LEFT JOIN User u ON u.id = ms.userId
         ORDER BY ms.createdAt DESC LIMIT 20`,
      )
      .all();
    res.json({
      config,
      stats: {
        totalSessions: Number(stats.totalSessions),
        realWagered: Number(stats.realWagered),
        realPaid: Number(stats.realPaid),
        realGgr: Number(stats.realWagered) - Number(stats.realPaid),
        demoWagered: Number(stats.demoWagered),
      },
      recentSessions,
    });
  }));

  router.put("/mines/config", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      enabled: z.boolean().optional(),
      targetRtpBps: z.number().int().min(8000).max(9900).optional(),
      minBetSantim: z.number().int().min(100).max(1000000).optional(),
      maxBetSantim: z.number().int().min(100).max(5000000).optional(),
      minMines: z.number().int().min(1).max(24).optional(),
      maxMines: z.number().int().min(1).max(24).optional(),
      allowDemo: z.boolean().optional(),
      allowReal: z.boolean().optional(),
      rulesText: z.string().min(10).max(1500).optional(),
    }).parse(req.body);
    if (body.enabled !== undefined) await settingsSvc.setSetting("mines.enabled", body.enabled, req.auth!.sub);
    if (body.targetRtpBps !== undefined) await settingsSvc.setSetting("mines.target_rtp_bps", body.targetRtpBps, req.auth!.sub);
    if (body.minBetSantim !== undefined) await settingsSvc.setSetting("mines.min_bet_santim", body.minBetSantim, req.auth!.sub);
    if (body.maxBetSantim !== undefined) await settingsSvc.setSetting("mines.max_bet_santim", body.maxBetSantim, req.auth!.sub);
    if (body.minMines !== undefined) await settingsSvc.setSetting("mines.min_mines", body.minMines, req.auth!.sub);
    if (body.maxMines !== undefined) await settingsSvc.setSetting("mines.max_mines", body.maxMines, req.auth!.sub);
    if (body.allowDemo !== undefined) await settingsSvc.setSetting("mines.allow_demo", body.allowDemo, req.auth!.sub);
    if (body.allowReal !== undefined) await settingsSvc.setSetting("mines.allow_real", body.allowReal, req.auth!.sub);
    if (body.rulesText !== undefined) await settingsSvc.setSetting("mines.rules_text", body.rulesText, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "mines.config.update", entityType: "setting", entityId: "mines", after: body, req });
    res.json(await minesSvc.getMinesConfig());
  }));

  // ---------- Keno (1-80) Admin Management ----------
  router.get("/keno", requirePermission("games.manage"), asyncHandler(async (_req, res) => {
    await kenoSvc.ensureKenoRounds();
    const config = await kenoSvc.getKenoConfig();
    const templates = await db().prepare("SELECT * FROM KenoRoomTemplate ORDER BY drawIntervalSec ASC, minBet ASC").all();
    const stats = (await db()
      .prepare(
        `SELECT COUNT(*) AS totalTickets,
                COALESCE(SUM(CASE WHEN mode='real' THEN betAmount ELSE 0 END), 0) AS realWagered,
                COALESCE(SUM(CASE WHEN mode='real' THEN payoutAmount ELSE 0 END), 0) AS realPaid,
                COALESCE(SUM(CASE WHEN mode='demo' THEN betAmount ELSE 0 END), 0) AS demoWagered
         FROM KenoTicket`,
      )
      .get<{ totalTickets: number; realWagered: number; realPaid: number; demoWagered: number }>())!;
    const recentRounds = await db()
      .prepare(
        `SELECT kr.*, tpl.name AS roomName FROM KenoRound kr
         JOIN KenoRoomTemplate tpl ON tpl.id = kr.templateId
         ORDER BY kr.createdAt DESC LIMIT 20`,
      )
      .all();
    res.json({
      config,
      templates,
      stats: {
        totalTickets: Number(stats.totalTickets),
        realWagered: Number(stats.realWagered),
        realPaid: Number(stats.realPaid),
        realGgr: Number(stats.realWagered) - Number(stats.realPaid),
        demoWagered: Number(stats.demoWagered),
      },
      recentRounds,
    });
  }));

  router.put("/keno/config", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      enabled: z.boolean().optional(),
      targetRtpBps: z.number().int().min(8000).max(9800).optional(),
      allowDemo: z.boolean().optional(),
      allowReal: z.boolean().optional(),
      rulesText: z.string().min(10).max(1500).optional(),
    }).parse(req.body);
    if (body.enabled !== undefined) await settingsSvc.setSetting("keno.enabled", body.enabled, req.auth!.sub);
    if (body.targetRtpBps !== undefined) await settingsSvc.setSetting("keno.target_rtp_bps", body.targetRtpBps, req.auth!.sub);
    if (body.allowDemo !== undefined) await settingsSvc.setSetting("keno.allow_demo", body.allowDemo, req.auth!.sub);
    if (body.allowReal !== undefined) await settingsSvc.setSetting("keno.allow_real", body.allowReal, req.auth!.sub);
    if (body.rulesText !== undefined) await settingsSvc.setSetting("keno.rules_text", body.rulesText, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "keno.config.update", entityType: "setting", entityId: "keno", after: body, req });
    res.json(await kenoSvc.getKenoConfig());
  }));

  router.post("/keno/templates", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(2),
      minBet: z.number().int().positive(),
      maxBet: z.number().int().positive(),
      drawIntervalSec: z.number().int().min(15).max(300).default(45),
    }).parse(req.body);
    const id = newId();
    await db()
      .prepare(
        `INSERT INTO KenoRoomTemplate (id, name, minBet, maxBet, drawIntervalSec, isActive)
         VALUES (?, ?, ?, ?, ?, 1)`,
      )
      .run(id, body.name, body.minBet, body.maxBet, body.drawIntervalSec);
    await kenoSvc.createKenoRound(id);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "keno.template.create", entityType: "keno_template", entityId: id, after: body, req });
    res.status(201).json(await db().prepare("SELECT * FROM KenoRoomTemplate WHERE id = ?").get(id));
  }));

  router.patch("/keno/templates/:id", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(2).optional(),
      minBet: z.number().int().positive().optional(),
      maxBet: z.number().int().positive().optional(),
      drawIntervalSec: z.number().int().min(15).max(300).optional(),
      isActive: z.boolean().optional(),
    }).parse(req.body);
    await db()
      .prepare(
        `UPDATE KenoRoomTemplate SET
           name = COALESCE(?, name),
           minBet = COALESCE(?, minBet),
           maxBet = COALESCE(?, maxBet),
           drawIntervalSec = COALESCE(?, drawIntervalSec),
           isActive = COALESCE(?, isActive)
         WHERE id = ?`,
      )
      .run(
        body.name ?? null,
        body.minBet ?? null,
        body.maxBet ?? null,
        body.drawIntervalSec ?? null,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        req.params.id,
      );
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "keno.template.update", entityType: "keno_template", entityId: req.params.id, after: body, req });
    res.json(await db().prepare("SELECT * FROM KenoRoomTemplate WHERE id = ?").get(req.params.id));
  }));

  router.get("/games", requirePermission("games.manage"), asyncHandler(async (_req, res) => {
    const providers = await db().prepare("SELECT * FROM GameProvider").all();
    const games = await db()
      .prepare("SELECT g.*, gp.name AS providerName FROM Game g LEFT JOIN GameProvider gp ON gp.id = g.providerId ORDER BY g.category ASC, g.name ASC")
      .all();
    res.json({ providers, games });
  }));

  router.patch("/games/:id", requirePermission("games.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      isActive: z.boolean().optional(),
      rtp: z.number().min(50).max(99.5).optional(),
      minBet: z.number().int().positive().optional(),
      maxBet: z.number().int().positive().optional(),
    }).parse(req.body);
    await db()
      .prepare(
        `UPDATE Game SET
           isActive = COALESCE(?, isActive),
           rtp = COALESCE(?, rtp),
           minBet = COALESCE(?, minBet),
           maxBet = COALESCE(?, maxBet)
         WHERE id = ?`,
      )
      .run(
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        body.rtp ?? null,
        body.minBet ?? null,
        body.maxBet ?? null,
        req.params.id,
      );
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "game.update", entityType: "game", entityId: req.params.id, after: body, req });
    appCache.invalidatePrefix("public:");
    res.json({ ok: true });
  }));

  // ---------- Reports & GGR ----------
  router.get("/reports", requirePermission("reports.view"), asyncHandler(async (_req, res) => {
    const deposits = (await db()
      .prepare("SELECT COUNT(*) AS count, COALESCE(SUM(verifiedAmount), 0) AS total, COALESCE(SUM(commissionAmount), 0) AS commission FROM DepositRequest WHERE status = 'confirmed'")
      .get<{ count: number; total: number; commission: number }>())!;
    const withdrawals = (await db()
      .prepare("SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total, COALESCE(SUM(commissionAmount), 0) AS commission FROM WithdrawalRequest WHERE status = 'paid'")
      .get<{ count: number; total: number; commission: number }>())!;
    const bingoTickets = (await db()
      .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId WHERE lt.type = 'ticket' AND le.direction = 'DEBIT'")
      .get<{ total: number }>())!;
    const bingoPrizes = (await db()
      .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM LedgerEntry le JOIN LedgerTransaction lt ON lt.id = le.transactionId WHERE lt.type = 'prize' AND le.direction = 'CREDIT'")
      .get<{ total: number }>())!;
    const lucky50Stats = (await db()
      .prepare(
        `SELECT COALESCE(SUM(pool), 0) AS ticketSales,
                (SELECT COALESCE(SUM(prize), 0) FROM Lucky50Ticket WHERE \`rank\` IN (1, 2)) AS prizesPaid
         FROM Lucky50Round WHERE status = 'settled'`,
      )
      .get<{ ticketSales: number; prizesPaid: number }>())!;
    const hiloStats = (await db()
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(betAmount), 0) AS wagered, COALESCE(SUM(payoutAmount), 0) AS paid
         FROM HiLoSession WHERE mode = 'real' AND status != 'active'`,
      )
      .get<{ count: number; wagered: number; paid: number }>())!;
    const crashStats = (await db()
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(betAmount), 0) AS wagered, COALESCE(SUM(payoutAmount), 0) AS paid
         FROM CrashBet WHERE mode = 'real' AND status != 'active'`,
      )
      .get<{ count: number; wagered: number; paid: number }>())!;
    const minesStats = (await db()
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(betAmount), 0) AS wagered, COALESCE(SUM(payoutAmount), 0) AS paid
         FROM MinesSession WHERE mode = 'real' AND status != 'active'`,
      )
      .get<{ count: number; wagered: number; paid: number }>())!;
    const kenoStats = (await db()
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(betAmount), 0) AS wagered, COALESCE(SUM(payoutAmount), 0) AS paid
         FROM KenoTicket WHERE mode = 'real' AND status != 'pending'`,
      )
      .get<{ count: number; wagered: number; paid: number }>())!;
    const gameBets = (await db()
      .prepare("SELECT COUNT(*) AS count, COALESCE(SUM(betAmount), 0) AS totalBet, COALESCE(SUM(winAmount), 0) AS totalWin FROM GameBet")
      .get<{ count: number; totalBet: number; totalWin: number }>())!;
    const byTxType = await db()
      .prepare(
        `SELECT lt.type, COUNT(DISTINCT lt.id) AS txCount, COALESCE(SUM(CASE WHEN le.direction='CREDIT' THEN le.amount ELSE 0 END), 0) AS volume
         FROM LedgerTransaction lt JOIN LedgerEntry le ON le.transactionId = lt.id
         GROUP BY lt.type ORDER BY volume DESC`,
      )
      .all();

    const bSales = Number(bingoTickets.total);
    const bPrizes = Number(bingoPrizes.total);
    const lSales = Number(lucky50Stats.ticketSales);
    const lPrizes = Number(lucky50Stats.prizesPaid);
    const hWagered = Number(hiloStats.wagered);
    const hPaid = Number(hiloStats.paid);
    const crWagered = Number(crashStats.wagered);
    const crPaid = Number(crashStats.paid);
    const mWagered = Number(minesStats.wagered);
    const mPaid = Number(minesStats.paid);
    const kWagered = Number(kenoStats.wagered);
    const kPaid = Number(kenoStats.paid);
    const cBet = Number(gameBets.totalBet);
    const cWin = Number(gameBets.totalWin);

    res.json({
      deposits: {
        count: Number(deposits.count),
        total: Number(deposits.total),
        commission: Number(deposits.commission),
      },
      withdrawals: {
        count: Number(withdrawals.count),
        total: Number(withdrawals.total),
        commission: Number(withdrawals.commission),
      },
      bingo: {
        ticketSales: bSales,
        prizesPaid: bPrizes,
        ggr: bSales - bPrizes,
      },
      lucky50: {
        ticketSales: lSales,
        prizesPaid: lPrizes,
        ggr: lSales - lPrizes,
      },
      hilo: {
        sessions: Number(hiloStats.count),
        wagered: hWagered,
        paid: hPaid,
        ggr: hWagered - hPaid,
      },
      crash: {
        bets: Number(crashStats.count),
        wagered: crWagered,
        paid: crPaid,
        ggr: crWagered - crPaid,
      },
      mines: {
        sessions: Number(minesStats.count),
        wagered: mWagered,
        paid: mPaid,
        ggr: mWagered - mPaid,
      },
      keno: {
        tickets: Number(kenoStats.count),
        wagered: kWagered,
        paid: kPaid,
        ggr: kWagered - kPaid,
      },
      casino: {
        count: Number(gameBets.count),
        totalBet: cBet,
        totalWin: cWin,
        ggr: cBet - cWin,
      },
      byTxType,
    });
  }));

  // ---------- Advanced System Settings & Version History ----------
  router.get("/settings", requirePermission("settings.manage"), asyncHandler(async (_req, res) => {
    const settings = await settingsSvc.getAllSettings();
    const versions = await db().prepare("SELECT * FROM SettingVersion ORDER BY createdAt DESC LIMIT 40").all();
    res.json({ settings, versions });
  }));

  router.put("/settings", requirePermission("settings.manage"), asyncHandler(async (req, res) => {
    const body = z.object({ key: z.string().min(1), value: z.unknown() }).parse(req.body);
    const out = await settingsSvc.setSetting(body.key, body.value, req.auth!.sub);
    await audit({ actorType: "staff", actorId: req.auth!.sub, action: "setting.update", entityType: "setting", entityId: body.key, after: body.value, req });
    res.json(out);
  }));

  // ---------- Audit Log & Risk Monitor ----------
  router.get("/audit", requirePermission("audit.view"), asyncHandler(async (req, res) => {
    const action = typeof req.query.action === "string" && req.query.action.trim() ? `%${req.query.action.trim()}%` : "%";
    const logs = await db()
      .prepare("SELECT * FROM AuditLog WHERE action LIKE ? ORDER BY createdAt DESC LIMIT 100")
      .all(action);
    const riskEvents = await db().prepare("SELECT * FROM RiskEvent ORDER BY createdAt DESC LIMIT 50").all();
    res.json({
      logs,
      riskEvents,
      auditChain: await verifyAuditChain(5000),
      cacheStats: appCache.stats(),
    });
  }));

  router.get("/audit/verify-chain", requirePermission("audit.view"), asyncHandler(async (_req, res) => {
    res.json(await verifyAuditChain(10000));
  }));

  return router;
}
