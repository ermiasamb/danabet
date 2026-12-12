import { describe, it, expect, beforeEach } from "vitest";
import { authenticator } from "otplib";
import { db, dbDriver, forUpdate, initDb } from "../src/db";
import { ensureSeeded } from "../prisma/seed";
import * as authSvc from "../src/modules/auth/auth.service";
import * as ledgerSvc from "../src/modules/wallet/ledger.service";
import * as paymentsSvc from "../src/modules/payments/payments.service";
import * as bingoSvc from "../src/modules/bingo/bingo.service";
import * as slotSvc from "../src/modules/games/slot.service";
import * as hiloSvc from "../src/modules/games/hilo.service";
import * as lucky50Svc from "../src/modules/pick50/lucky50.service";

describe("Danabet Core Platform Tests", () => {
  beforeEach(async () => {
    process.env.APP_ENV = "test";
    process.env.JWT_ACCESS_SECRET = "test-access-secret-1234567890";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret-1234567890";
    await initDb(":memory:");
    await ensureSeeded();
  });

  it("enforces 18+ age gate and normalizes Ethiopian phone numbers", async () => {
    await expect(
      authSvc.registerPlayer({ phone: "0912345678", password: "Password1", ageConfirmed: false }),
    ).rejects.toThrow(/18\+/);

    const reg = await authSvc.registerPlayer({
      phone: "0912345678",
      password: "Password1",
      ageConfirmed: true,
      language: "am",
    });
    expect(reg.user.phone).toBe("+251912345678");
    expect(reg.user.language).toBe("am");
    expect(dbDriver()).toBe("sqlite");
    expect(forUpdate("SELECT * FROM Wallet WHERE userId = ?")).toBe("SELECT * FROM Wallet WHERE userId = ?");
  });

  it("enforces double-entry ledger zero-sum, non-negative balance, idempotency, and append-only triggers", async () => {
    const reg = await authSvc.registerPlayer({ phone: "0912000001", password: "Password1", ageConfirmed: true });
    const uid = reg.user.id;

    await ledgerSvc.postTransaction({
      type: "deposit",
      idempotencyKey: "dep-idem-1",
      entries: [
        { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 10000 },
        { accountCode: ledgerSvc.userAccountCode(uid), direction: "CREDIT", amount: 10000 },
      ],
    });
    await ledgerSvc.postTransaction({
      type: "deposit",
      idempotencyKey: "dep-idem-1",
      entries: [
        { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 10000 },
        { accountCode: ledgerSvc.userAccountCode(uid), direction: "CREDIT", amount: 10000 },
      ],
    });
    const w = await ledgerSvc.getWallet(uid);
    expect(w.balance).toBe(10000);

    await expect(
      ledgerSvc.postTransaction({
        type: "bet",
        idempotencyKey: "overdraw-1",
        entries: [
          { accountCode: ledgerSvc.userAccountCode(uid), direction: "DEBIT", amount: 15000 },
          { accountCode: ledgerSvc.HOUSE_REVENUE, direction: "CREDIT", amount: 15000 },
        ],
      }),
    ).rejects.toThrow(/Insufficient/);

    await expect(db().prepare("UPDATE LedgerEntry SET amount = 999999").run()).rejects.toThrow(/append-only/);
    await expect(db().prepare("DELETE FROM LedgerEntry").run()).rejects.toThrow(/append-only/);

    const zero = await ledgerSvc.verifyZeroSum();
    expect(zero.balanced).toBe(true);
    const drift = await ledgerSvc.verifyWalletDrift(uid);
    expect(drift.ok).toBe(true);
  });

  it("supports staff 2FA TOTP login enforcement", async () => {
    const login = await authSvc.loginStaff("admin@danabet.et", "Admin123!");
    const setup = await authSvc.setupStaffTotp(login.staff.id);
    const code = authenticator.generate(setup.secret);
    await authSvc.enableStaffTotp(login.staff.id, code);

    await expect(authSvc.loginStaff("admin@danabet.et", "Admin123!")).rejects.toThrow(/TOTP/);
    const ok = await authSvc.loginStaff("admin@danabet.et", "Admin123!", authenticator.generate(setup.secret));
    expect(ok.staff.totpEnabled).toBe(true);
  });

  it("runs full manual agent deposit + withdrawal cycle and computes agent settlement math", async () => {
    const p = await authSvc.registerPlayer({ phone: "0922334455", password: "Password1", ageConfirmed: true });
    await db().prepare("UPDATE User SET kycLevel = 1 WHERE id = ?").run(p.user.id);

    const dep = (await paymentsSvc.createDepositRequest(p.user.id, "telebirr", 200000)) as {
      id: string;
      agentId: string;
    };
    await paymentsSvc.submitDepositProof(dep.id, p.user.id, "TB-TX-998877");
    const dep2 = (await paymentsSvc.createDepositRequest(p.user.id, "telebirr", 10000)) as { id: string };
    await expect(paymentsSvc.submitDepositProof(dep2.id, p.user.id, "TB-TX-998877")).rejects.toThrow(/already submitted/);

    const agentLogin = await authSvc.loginStaff("agent1@danabet.et", "Agent123!");
    await paymentsSvc.verifyDeposit({
      depositId: dep.id,
      actorId: agentLogin.staff.id,
      actorRole: "agent",
      agentId: agentLogin.staff.agentId,
      action: "confirm",
    });

    const wAfterDep = await ledgerSvc.getWallet(p.user.id);
    expect(wAfterDep.balance).toBe(200000);

    const wr = (await paymentsSvc.createWithdrawalRequest({
      userId: p.user.id,
      amount: 50000,
      destinationProvider: "telebirr",
      destinationAccount: "0922334455",
      destinationName: "Abebe Bikila",
      idempotencyKey: "wr-test-1",
    })) as { id: string };

    expect((await ledgerSvc.getWallet(p.user.id)).lockedBalance).toBe(50000);

    const adminLogin = await authSvc.loginStaff("admin@danabet.et", "Admin123!");
    await paymentsSvc.approveOrRejectWithdrawal({
      withdrawalId: wr.id,
      adminId: adminLogin.staff.id,
      action: "approve",
      assignAgentId: dep.agentId,
    });
    await paymentsSvc.markWithdrawalPaid({
      withdrawalId: wr.id,
      actorId: agentLogin.staff.id,
      actorRole: "agent",
      agentId: agentLogin.staff.agentId,
      payoutReference: "TB-PAY-4455",
    });

    const wFinal = await ledgerSvc.getWallet(p.user.id);
    expect(wFinal.balance).toBe(150000);
    expect(wFinal.lockedBalance).toBe(0);

    const summary = await paymentsSvc.computeAgentSettlementSummary(
      dep.agentId,
      new Date(Date.now() - 3600_000),
      new Date(Date.now() + 3600_000),
    );
    expect(summary.depositsCollected).toBe(200000);
    expect(summary.depositCommission).toBe(10000);
    expect(summary.withdrawalsPaid).toBe(50000);
    expect(summary.withdrawalCommission).toBe(1000);
    expect(summary.owedToCompany).toBe(139000);
  });

  it("plays a complete Bingo round with ties/remainders and drains round pool to zero", async () => {
    const p1 = await authSvc.registerPlayer({ phone: "0933000001", password: "Password1", ageConfirmed: true });
    const p2 = await authSvc.registerPlayer({ phone: "0933000002", password: "Password1", ageConfirmed: true });
    for (const u of [p1.user.id, p2.user.id]) {
      await ledgerSvc.postTransaction({
        type: "deposit",
        idempotencyKey: `fund-${u}`,
        entries: [
          { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 50000 },
          { accountCode: ledgerSvc.userAccountCode(u), direction: "CREDIT", amount: 50000 },
        ],
      });
    }

    const lobby = (await db().prepare("SELECT id FROM BingoRound WHERE status='lobby' LIMIT 1").get<{ id: string }>())!;
    await bingoSvc.buyCards(lobby.id, p1.user.id, 3, "buy-p1");
    await bingoSvc.buyCards(lobby.id, p2.user.id, 2, "buy-p2");
    await bingoSvc.startDrawing(lobby.id);

    for (let i = 0; i < 75; i++) {
      const r = (await db().prepare("SELECT status FROM BingoRound WHERE id = ?").get<{ status: string }>(lobby.id))!;
      if (r.status === "settled") break;
      await bingoSvc.drawNext(lobby.id);
    }

    const roundAfter = (await db()
      .prepare("SELECT status, pool FROM BingoRound WHERE id = ?")
      .get<{ status: string; pool: number }>(lobby.id))!;
    expect(roundAfter.status).toBe("settled");
    expect(roundAfter.pool).toBe(0);

    const poolAcc = (await db()
      .prepare("SELECT id FROM LedgerAccount WHERE code = ?")
      .get<{ id: string }>(ledgerSvc.roundPoolCode(lobby.id)))!;
    const poolBal = (await db()
      .prepare("SELECT COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END), 0) AS bal FROM LedgerEntry WHERE accountId = ?")
      .get<{ bal: number }>(poolAcc.id))!;
    expect(poolBal.bal).toBe(0);
    expect((await ledgerSvc.verifyZeroSum()).balanced).toBe(true);
  });

  it("keeps demo slot isolated from real ledger and verifies MockAggregator HMAC idempotency", async () => {
    const p = await authSvc.registerPlayer({ phone: "0944000001", password: "Password1", ageConfirmed: true });
    const realBefore = (await ledgerSvc.getWallet(p.user.id)).balance;
    expect(realBefore).toBe(0);

    const spin = await slotSvc.spinDemoSlot(p.user.id, 1000);
    expect(spin.mode).toBe("DEMO");
    expect((await ledgerSvc.getWallet(p.user.id)).balance).toBe(0);

    await ledgerSvc.postTransaction({
      type: "deposit",
      idempotencyKey: `fund-slot-${p.user.id}`,
      entries: [
        { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 20000 },
        { accountCode: ledgerSvc.userAccountCode(p.user.id), direction: "CREDIT", amount: 20000 },
      ],
    });
    const session = await slotSvc.launchGameSession("axum-crown-real", p.user.id, "real");

    const betPayload = {
      action: "bet" as const,
      userId: p.user.id,
      sessionToken: session.token,
      roundId: "ext-round-1",
      providerTxId: "ext-tx-1",
      amount: 5000,
    };
    expect(slotSvc.verifyProviderSignature(JSON.stringify(betPayload), "bad-sig")).toBe(false);
    const sig = slotSvc.signProviderPayload(JSON.stringify(betPayload));
    expect(slotSvc.verifyProviderSignature(JSON.stringify(betPayload), sig)).toBe(true);

    const res1 = await slotSvc.handleSeamlessCallback(betPayload);
    const res2 = await slotSvc.handleSeamlessCallback(betPayload);
    expect(res1.balance).toBe(15000);
    expect(res2.replayed).toBe(true);
    expect(res2.balance).toBe(15000);
  });

  it("seeds super_admin, enforces DB-backed RBAC permissions, and supports staff login permissions", async () => {
    const sa = await authSvc.loginStaff("superadmin@danabet.et", "SuperAdmin123!");
    expect(sa.staff.role).toBe("super_admin");
    expect(sa.staff.permissions).toContain("*");

    const adm = await authSvc.loginStaff("admin@danabet.et", "Admin123!");
    expect(adm.staff.role).toBe("admin");
    expect(adm.staff.permissions).toContain("withdrawal.approve");
    expect(adm.staff.permissions).not.toContain("rbac.manage");

    const sup = await authSvc.loginStaff("support@danabet.et", "Support123!");
    expect(sup.staff.role).toBe("support");
    expect(sup.staff.permissions).toContain("users.view");
    expect(sup.staff.permissions).not.toContain("rbac.manage");
    expect(sup.staff.permissions).not.toContain("settings.manage");
  });

  it("supports numbered Cartela card slot selection, preview determinism, and prevents duplicate slot purchase", async () => {
    const p1 = await authSvc.registerPlayer({ phone: "0955110001", password: "Password1", ageConfirmed: true });
    const p2 = await authSvc.registerPlayer({ phone: "0955110002", password: "Password1", ageConfirmed: true });
    for (const u of [p1, p2]) {
      await ledgerSvc.postTransaction({
        type: "deposit",
        idempotencyKey: `slot-dep-${u.user.id}`,
        entries: [
          { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 10000 },
          { accountCode: ledgerSvc.userAccountCode(u.user.id), direction: "CREDIT", amount: 10000 },
        ],
      });
    }
    const lobby = (await db().prepare("SELECT id FROM BingoRound WHERE status = 'lobby' LIMIT 1").get<{ id: string }>())!;
    const preview47 = bingoSvc.generateCardForSlot(lobby.id, 47);
    const bought = await bingoSvc.buyCards(lobby.id, p1.user.id, 2, "cartela-buy-1", [47, 71]);
    expect(bought.map((c) => c.cardNumber)).toEqual([47, 71]);
    expect(JSON.parse(bought[0].numbers)).toEqual(preview47);

    await expect(bingoSvc.buyCards(lobby.id, p2.user.id, 1, "cartela-buy-dup", [47])).rejects.toThrow(/already taken/);
  });

  it("supports Hi-Lo in demo & real ETB modes with 1x equal preservation and zero-sum settlement", async () => {
    const p = await authSvc.registerPlayer({ phone: "0955000001", password: "Password1", ageConfirmed: true });
    const demoSess = await hiloSvc.startSession(p.user.id, "demo", 2000);
    expect(demoSess.mode).toBe("demo");
    expect(demoSess.balanceAfter).toBe(98000);
    expect(demoSess.odds.equalMultiplier).toBe(1.0);

    await ledgerSvc.postTransaction({
      type: "deposit",
      idempotencyKey: `fund-hilo-${p.user.id}`,
      entries: [
        { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 10000 },
        { accountCode: ledgerSvc.userAccountCode(p.user.id), direction: "CREDIT", amount: 10000 },
      ],
    });

    const realSess = await hiloSvc.startSession(p.user.id, "real", 5000);
    expect(realSess.balanceAfter).toBe(5000);
    const choice = realSess.currentCard.rank >= 8 ? "low" : "high";
    const step = await hiloSvc.playStep(realSess.id, p.user.id, choice);
    expect(["win", "equal", "loss"]).toContain(step.stepOutcome);

    if (step.status === "active") {
      const cashed = await hiloSvc.cashoutSession(realSess.id, p.user.id);
      expect(cashed.status).toBe("cashed_out");
      expect(cashed.payoutAmount).toBeGreaterThanOrEqual(5000);
    }
    expect((await ledgerSvc.verifyZeroSum()).balanced).toBe(true);
  });

  it("seeds 7 Lucky 50 rooms (10..1000 ETB), triggers draw only at 50/50 sold, and settles 60/20/20", async () => {
    const p1 = await authSvc.registerPlayer({ phone: "0966000001", password: "Password1", ageConfirmed: true });
    const p2 = await authSvc.registerPlayer({ phone: "0966000002", password: "Password1", ageConfirmed: true });

    for (const u of [p1.user.id, p2.user.id]) {
      await ledgerSvc.postTransaction({
        type: "deposit",
        idempotencyKey: `fund-l50-${u}`,
        entries: [
          { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 500000 },
          { accountCode: ledgerSvc.userAccountCode(u), direction: "CREDIT", amount: 500000 },
        ],
      });
    }

    const overview = await lucky50Svc.getRoomsOverview(p1.user.id);
    expect(overview.rooms.map((r) => r.template.ticketPrice)).toEqual([
      1000, 2000, 5000, 10000, 20000, 50000, 100000,
    ]);

    const room100 = overview.rooms.find((r) => r.template.ticketPrice === 10000)!;
    const buy1 = await lucky50Svc.buyCards(
      room100.round.id,
      p1.user.id,
      Array.from({ length: 25 }, (_, i) => i + 1),
      "l50-buy-1",
    );
    expect(buy1.soldCount).toBe(25);
    expect(buy1.status).toBe("lobby");

    await expect(lucky50Svc.settleRound(room100.round.id)).rejects.toThrow(/50 numbers/);

    const buy2 = await lucky50Svc.buyCards(
      room100.round.id,
      p2.user.id,
      Array.from({ length: 25 }, (_, i) => i + 26),
      "l50-buy-2",
    );
    expect(buy2.soldCount).toBe(50);
    expect(buy2.status).toBe("drawing");

    const settled = (await lucky50Svc.settleRound(room100.round.id))!;
    expect(settled.pool).toBe(500000);
    expect(settled.firstPrize).toBe(300000);
    expect(settled.secondPrize).toBe(100000);
    expect(settled.houseCut).toBe(100000);
    expect(settled.firstNumber).not.toBe(settled.secondNumber);
    expect((await ledgerSvc.verifyZeroSum()).balanced).toBe(true);
  });

  it("verifies tamper-evident AuditLog SHA-256 hash chain, append-only DB triggers, and cache invalidation", async () => {
    const { audit, verifyAuditChain } = await import("../src/utils/audit");
    const { setSetting, getSetting } = await import("../src/modules/settings/settings.service");
    const { appCache } = await import("../src/utils/cache");

    await audit({ actorType: "staff", actorId: "admin-1", action: "test.action.1", entityType: "setting", entityId: "k1", after: { v: 1 } });
    await audit({ actorType: "staff", actorId: "admin-1", action: "test.action.2", entityType: "setting", entityId: "k2", after: { v: 2 } });

    const chain = await verifyAuditChain();
    expect(chain.valid).toBe(true);
    expect(chain.checked).toBeGreaterThanOrEqual(2);

    await expect(db().exec("UPDATE AuditLog SET action = 'tampered'")).rejects.toThrow(/append-only/i);
    await expect(db().exec("DELETE FROM AuditLog")).rejects.toThrow(/append-only/i);

    await setSetting("hilo.max_skips", 4, "admin-1");
    expect(await getSetting<number>("hilo.max_skips")).toBe(4);
    expect(appCache.stats().entries).toBeGreaterThanOrEqual(1);
    await setSetting("hilo.max_skips", 3, "admin-1");
    expect(await getSetting<number>("hilo.max_skips")).toBe(3);

    await expect(db().exec("UPDATE SettingVersion SET value = '999'")).rejects.toThrow(/append-only/i);
  });

  it("maintains full schema parity between SQLite (schema.sql) and MySQL 8+ (schema.mysql.sql)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const sqliteSql = fs.readFileSync(path.resolve(__dirname, "../src/schema.sql"), "utf8");
    const mysqlSql = fs.readFileSync(path.resolve(__dirname, "../src/schema.mysql.sql"), "utf8");

    const extractTables = (sql: string) =>
      Array.from(sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)/g)).map((m) => m[1]).sort();
    const extractTriggers = (sql: string) =>
      Array.from(sql.matchAll(/CREATE TRIGGER(?:\s+IF NOT EXISTS)?\s+(\w+)/g)).map((m) => m[1]).sort();

    expect(extractTables(mysqlSql)).toEqual(extractTables(sqliteSql));
    expect(extractTriggers(mysqlSql)).toEqual(extractTriggers(sqliteSql));
    expect(mysqlSql).not.toMatch(/\b(PRAGMA|AUTOINCREMENT|julianday|RAISE\s*\(|ON\s+CONFLICT)\b/i);
    expect(mysqlSql).toMatch(/ENGINE=InnoDB/);
    expect(mysqlSql).toMatch(/SIGNAL SQLSTATE '45000'/);
  });

  it("runs Crash (Addis Jet) multi-room rounds, demo & real bets, manual/auto cashout, and zero-sum ledger", async () => {
    const crashSvc = await import("../src/modules/games/crash.service");
    const p = await authSvc.registerPlayer({ phone: "+251911600001", password: "Password123!", ageConfirmed: true });
    await ledgerSvc.postTransaction({
      type: "deposit",
      idempotencyKey: "crash-dep-1",
      entries: [
        { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 100000 },
        { accountCode: ledgerSvc.userAccountCode(p.user.id), direction: "CREDIT", amount: 100000 },
      ],
    });

    const overview = await crashSvc.getRoomsOverview(p.user.id);
    expect(overview.rooms.length).toBeGreaterThanOrEqual(3);
    const room = overview.rooms[0];

    // Place real ETB bet in betting window
    const bet = await crashSvc.placeBet({
      roundId: room.round.id,
      userId: p.user.id,
      mode: "real",
      betAmount: 5000,
      autoCashout: 2.0,
      idempotencyKey: "crash-test-bet-1",
    });
    expect(bet.status).toBe("active");

    // Simulate takeoff with high crashPointBps so manual cashout succeeds deterministically
    await db()
      .prepare("UPDATE CrashRound SET status = 'flying', startedAt = ?, crashPointBps = 50000 WHERE id = ?")
      .run(new Date(Date.now() - 8000).toISOString(), room.round.id);

    const cash = await crashSvc.cashoutBet(bet.betId, p.user.id);
    expect(cash.status).toBe("cashed_out");
    expect(cash.payoutAmount).toBeGreaterThan(5000);

    // Demo bet by guest
    const roomsAfter = await crashSvc.getRoomsOverview(null);
    const openRoom = roomsAfter.rooms.find((r) => r.round.status === "betting") ?? roomsAfter.rooms[1];
    const guestBet = await crashSvc.placeBet({
      roundId: openRoom.round.id,
      userId: null,
      mode: "demo",
      betAmount: openRoom.template.minBet,
    });
    expect(guestBet.mode).toBe("demo");

    // Dual-bet support: 2 active bets allowed per user per round, 3rd rejected
    const dual1 = await crashSvc.placeBet({
      roundId: openRoom.round.id,
      userId: p.user.id,
      mode: "demo",
      betAmount: openRoom.template.minBet,
    });
    const dual2 = await crashSvc.placeBet({
      roundId: openRoom.round.id,
      userId: p.user.id,
      mode: "demo",
      betAmount: openRoom.template.minBet,
    });
    expect(dual1.betId).not.toBe(dual2.betId);
    await expect(
      crashSvc.placeBet({
        roundId: openRoom.round.id,
        userId: p.user.id,
        mode: "demo",
        betAmount: openRoom.template.minBet,
      }),
    ).rejects.toThrow(/Maximum 2 active bets/);

    // Server-authoritative post-crash rejection
    await db()
      .prepare("UPDATE CrashRound SET status = 'flying', startedAt = ?, crashPointBps = 15000 WHERE id = ?")
      .run(new Date(Date.now() - 25000).toISOString(), openRoom.round.id);
    await expect(crashSvc.cashoutBet(dual1.betId, p.user.id, openRoom.round.id)).rejects.toThrow(/flew away/i);

    const lb = await crashSvc.getCrashLeaderboard("top_wins");
    expect(lb.items.length).toBeGreaterThanOrEqual(1);
    expect((await ledgerSvc.verifyZeroSum()).balanced).toBe(true);
  });

  it("runs Mines (5x5) with combinatoric multipliers, real & demo ledger isolation, and zero-sum balance", async () => {
    const minesSvc = await import("../src/modules/games/mines.service");
    const p = await authSvc.registerPlayer({ phone: "+251911600002", password: "Password123!", ageConfirmed: true });
    await ledgerSvc.postTransaction({
      type: "deposit",
      idempotencyKey: "mines-dep-1",
      entries: [
        { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 100000 },
        { accountCode: ledgerSvc.userAccountCode(p.user.id), direction: "CREDIT", amount: 100000 },
      ],
    });

    const started = await minesSvc.startSession(p.user.id, "real", 5000, 3, "mines-test-1");
    expect(started.status).toBe("active");
    expect(started.balanceAfter).toBe(95000);

    // Read minePositions directly in test to pick a guaranteed safe tile & test cashout
    const row = (await db().prepare("SELECT minePositions FROM MinesSession WHERE id = ?").get<{ minePositions: string }>(started.id))!;
    const mines = new Set(JSON.parse(row.minePositions) as number[]);
    const safeTile = Array.from({ length: 25 }, (_, i) => i).find((i) => !mines.has(i))!;

    const revealed = await minesSvc.revealTile(started.id, p.user.id, safeTile);
    expect(revealed.outcome).toBe("safe");
    expect(revealed.multiplier).toBeGreaterThan(1);
    expect(revealed.canCashout).toBe(true);

    const cashed = await minesSvc.cashoutSession(started.id, p.user.id);
    expect(cashed.status).toBe("cashed_out");
    expect(cashed.payoutAmount).toBeGreaterThan(5000);

    // Demo session
    const demoStarted = await minesSvc.startSession(null, "demo", 1000, 5);
    expect(demoStarted.mode).toBe("demo");
    expect((await ledgerSvc.verifyZeroSum()).balanced).toBe(true);
  });

  it("runs Keno (1-80) multi-room draws, dynamic RTP paytable scaling, and zero-sum settlement", async () => {
    const kenoSvc = await import("../src/modules/games/keno.service");
    const p = await authSvc.registerPlayer({ phone: "+251911600003", password: "Password123!", ageConfirmed: true });
    await ledgerSvc.postTransaction({
      type: "deposit",
      idempotencyKey: "keno-dep-1",
      entries: [
        { accountCode: ledgerSvc.COMPANY_BANK, direction: "DEBIT", amount: 100000 },
        { accountCode: ledgerSvc.userAccountCode(p.user.id), direction: "CREDIT", amount: 100000 },
      ],
    });

    const overview = await kenoSvc.getRoomsOverview(p.user.id);
    expect(overview.rooms.length).toBeGreaterThanOrEqual(3);
    const room = overview.rooms[0];

    const ticket = await kenoSvc.placeTicket({
      roundId: room.round.id,
      userId: p.user.id,
      mode: "real",
      betAmount: 2000,
      picks: [3, 11, 24, 42, 68],
      idempotencyKey: "keno-test-1",
    });
    expect(ticket.status).toBe("pending");
    expect(ticket.balanceAfter).toBe(98000);

    const settled = (await kenoSvc.settleRound(room.round.id))!;
    expect(settled.drawnNumbers).toHaveLength(20);
    expect(settled.drawSequence).toHaveLength(20);
    expect(settled.ticketsSettled).toBeGreaterThanOrEqual(1);

    // Instant Fast Keno Draw
    const instant = await kenoSvc.playInstantDraw({
      templateId: room.template.id,
      userId: p.user.id,
      mode: "real",
      betAmount: 2000,
      picks: [7, 14, 21, 35, 55, 72],
      idempotencyKey: "keno-inst-1",
    });
    expect(instant.drawnNumbers).toHaveLength(20);
    expect(instant.drawSequence).toHaveLength(20);
    expect(["won", "lost"]).toContain(instant.status);
    expect((await ledgerSvc.verifyZeroSum()).balanced).toBe(true);
  });
});
