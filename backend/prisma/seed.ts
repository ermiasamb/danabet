import bcrypt from "bcryptjs";
import dotenv from "dotenv";
dotenv.config();

import { db, initDb, newId } from "../src/db";
import { seedDefaultSettings } from "../src/modules/settings/settings.service";
import { createRound } from "../src/modules/bingo/bingo.service";
import { ensureLucky50Rounds } from "../src/modules/pick50/lucky50.service";
import { ensureCrashRounds } from "../src/modules/games/crash.service";
import { ensureKenoRounds } from "../src/modules/games/keno.service";
import { ensureUserWallet, postTransaction, COMPANY_BANK, userAccountCode } from "../src/modules/wallet/ledger.service";

export async function ensureLucky50Seeded() {
  const luckyTiers = [
    { name: "10 ETB Lucky 50", ticketPrice: 1000 },
    { name: "20 ETB Lucky 50", ticketPrice: 2000 },
    { name: "50 ETB Lucky 50", ticketPrice: 5000 },
    { name: "100 ETB Lucky 50", ticketPrice: 10000 },
    { name: "200 ETB Lucky 50", ticketPrice: 20000 },
    { name: "500 ETB Lucky 50", ticketPrice: 50000 },
    { name: "1000 ETB Lucky 50", ticketPrice: 100000 },
  ];
  for (const t of luckyTiers) {
    await db()
      .prepare(
        `INSERT OR IGNORE INTO Lucky50RoomTemplate
         (id, name, ticketPrice, firstBps, secondBps, houseBps, maxCardsPerPlayer, isActive)
         VALUES (?, ?, ?, 6000, 2000, 2000, 50, 1)`,
      )
      .run(newId(), t.name, t.ticketPrice);
  }
  await ensureLucky50Rounds();
}

export async function ensureCrashSeeded() {
  const crashTiers = [
    { name: "Addis Express Jet", minBet: 1000, maxBet: 100000, bettingWindowSec: 6 },
    { name: "Abyssinia Classic Jet", minBet: 5000, maxBet: 500000, bettingWindowSec: 7 },
    { name: "VIP Sky High Jet", minBet: 20000, maxBet: 2000000, bettingWindowSec: 8 },
  ];
  for (const t of crashTiers) {
    await db()
      .prepare(
        `INSERT OR IGNORE INTO CrashRoomTemplate
         (id, name, minBet, maxBet, bettingWindowSec, maxMultiplierBps, isActive)
         VALUES (?, ?, ?, ?, ?, 1000000, 1)`,
      )
      .run(newId(), t.name, t.minBet, t.maxBet, t.bettingWindowSec);
  }
  await ensureCrashRounds();
}

export async function ensureKenoSeeded() {
  const kenoTiers = [
    { name: "Turbo 30s Keno", minBet: 1000, maxBet: 100000, drawIntervalSec: 30 },
    { name: "Classic 60s Keno", minBet: 5000, maxBet: 500000, drawIntervalSec: 60 },
    { name: "Addis Gold 90s Keno", minBet: 20000, maxBet: 2000000, drawIntervalSec: 90 },
  ];
  for (const t of kenoTiers) {
    await db()
      .prepare(
        `INSERT OR IGNORE INTO KenoRoomTemplate
         (id, name, minBet, maxBet, drawIntervalSec, isActive)
         VALUES (?, ?, ?, ?, ?, 1)`,
      )
      .run(newId(), t.name, t.minBet, t.maxBet, t.drawIntervalSec);
  }
  await ensureKenoRounds();
}

export async function ensureOriginalGamesSeeded() {
  let prov = await db().prepare("SELECT id FROM GameProvider WHERE slug = 'danabet-native'").get<{ id: string }>();
  if (!prov) {
    const id = newId();
    await db()
      .prepare("INSERT OR IGNORE INTO GameProvider (id, slug, name, adapter) VALUES (?, 'danabet-native', 'Danabet Originals', 'demo')")
      .run(id);
    prov = await db().prepare("SELECT id FROM GameProvider WHERE slug = 'danabet-native'").get<{ id: string }>();
  }
  if (!prov) return;

  const catalog = [
    { slug: "addis-fortune-slot", name: "Addis Bar 3x3 Slots", category: "slots", rtp: 96.46, minBet: 100, maxBet: 50000 },
    { slug: "danabet-hilo", name: "Danabet Hi-Lo (Cards)", category: "instant", rtp: 96.0, minBet: 1000, maxBet: 100000 },
    { slug: "danabet-crash", name: "Addis Jet (Crash)", category: "crash", rtp: 96.0, minBet: 1000, maxBet: 2000000 },
    { slug: "danabet-mines", name: "Danabet Mines (5x5)", category: "instant", rtp: 96.5, minBet: 500, maxBet: 100000 },
    { slug: "danabet-keno", name: "Quick Draw Keno (1-80)", category: "lottery", rtp: 95.0, minBet: 1000, maxBet: 2000000 },
    { slug: "danabet-lucky50", name: "Lucky 50 (Pool Draw)", category: "lottery", rtp: 80.0, minBet: 1000, maxBet: 100000 },
    { slug: "danabet-bingo", name: "75-Ball Room Bingo", category: "bingo", rtp: 85.0, minBet: 1000, maxBet: 20000 },
  ];
  for (const g of catalog) {
    await db()
      .prepare(
        `INSERT OR IGNORE INTO Game (id, slug, name, providerId, category, rtp, minBet, maxBet, isActive)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(newId(), g.slug, g.name, prov.id, g.category, g.rtp, g.minBet, g.maxBet);
  }
  await db()
    .prepare("UPDATE Game SET rtp = 96.46 WHERE slug = 'addis-fortune-slot' AND rtp = 96.0")
    .run();
}

export async function ensureSeeded() {
  await initDb();
  await seedDefaultSettings();

  const permsCatalog: Array<[string, string]> = [
    ["*", "Wildcard full platform access (Super Admin)"],
    ["dashboard.view", "View executive KPIs and live operations"],
    ["rbac.manage", "Manage staff users, roles, and permission matrix"],
    ["users.view", "View players, wallets, and KYC status"],
    ["users.manage", "Suspend/activate players and override KYC tier"],
    ["kyc.review", "Approve or reject KYC identity documents"],
    ["deposits.view", "Inspect deposit requests and proofs"],
    ["deposit.verify", "Confirm or reject manual agent deposits"],
    ["withdrawals.view", "Inspect withdrawal requests"],
    ["withdrawal.approve", "Approve or reject withdrawal payouts"],
    ["withdrawal.payout", "Mark assigned payouts as paid"],
    ["agents.manage", "Manage agents, accounts, commissions, settlements"],
    ["settlement.confirm", "Confirm agent settlements"],
    ["settlement.submit", "Submit agent settlements"],
    ["ledger.view", "Explore double-entry ledger accounts and reconciliation"],
    ["bingo.manage", "Create and manage Bingo room templates and rounds"],
    ["games.manage", "Configure casino providers and games"],
    ["reports.view", "View GGR & financial reports and export CSV"],
    ["settings.manage", "Update compliance, payment, and platform config"],
    ["audit.view", "Inspect immutable audit logs and risk events"],
  ];
  for (const [key, desc] of permsCatalog) {
    await db()
      .prepare("INSERT OR IGNORE INTO Permission (id, `key`, description) VALUES (?, ?, ?)")
      .run(newId(), key, desc);
  }

  const roleDefs: Array<{ name: string; desc: string; perms: string[] }> = [
    { name: "super_admin", desc: "Full platform control including RBAC & config", perms: ["*"] },
    {
      name: "admin",
      desc: "Operations administrator (all ops except RBAC)",
      perms: [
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
    },
    {
      name: "finance",
      desc: "Treasury, withdrawals, settlements, ledger & reports",
      perms: ["dashboard.view", "deposits.view", "withdrawals.view", "withdrawal.approve", "settlement.confirm", "ledger.view", "reports.view"],
    },
    { name: "agent", desc: "Field cash/Telebirr verification and payouts", perms: ["deposit.verify", "withdrawal.payout", "settlement.submit"] },
    { name: "support", desc: "Player lookup, KYC review, audit view", perms: ["dashboard.view", "users.view", "kyc.review", "deposits.view", "withdrawals.view", "audit.view"] },
  ];

  for (const r of roleDefs) {
    await db().prepare("INSERT OR IGNORE INTO Role (id, name, description) VALUES (?, ?, ?)").run(newId(), r.name, r.desc);
    const roleRow = (await db().prepare("SELECT id FROM Role WHERE name = ?").get<{ id: string }>(r.name))!;
    const existingRp = (await db()
      .prepare("SELECT COUNT(*) AS cnt FROM RolePermission WHERE roleId = ?")
      .get<{ cnt: number }>(roleRow.id))!;
    if (Number(existingRp.cnt) === 0) {
      for (const pKey of r.perms) {
        const permRow = await db().prepare("SELECT id FROM Permission WHERE `key` = ?").get<{ id: string }>(pKey);
        if (permRow) {
          await db()
            .prepare("INSERT OR IGNORE INTO RolePermission (id, roleId, permissionId) VALUES (?, ?, ?)")
            .run(newId(), roleRow.id, permRow.id);
        }
      }
    }
  }

  const existingSuper = await db().prepare("SELECT id FROM StaffUser WHERE email = 'superadmin@danabet.et'").get();
  if (!existingSuper) {
    const superPass = await bcrypt.hash("SuperAdmin123!", 10);
    await db()
      .prepare("INSERT INTO StaffUser (id, email, passwordHash, role, status) VALUES (?, 'superadmin@danabet.et', ?, 'super_admin', 'active')")
      .run(newId(), superPass);
  }
  const existingSupport = await db().prepare("SELECT id FROM StaffUser WHERE email = 'support@danabet.et'").get();
  if (!existingSupport) {
    const supPass = await bcrypt.hash("Support123!", 10);
    await db()
      .prepare("INSERT INTO StaffUser (id, email, passwordHash, role, status) VALUES (?, 'support@danabet.et', ?, 'support', 'active')")
      .run(newId(), supPass);
  }

  await ensureLucky50Seeded();
  await ensureCrashSeeded();
  await ensureKenoSeeded();
  await ensureOriginalGamesSeeded();

  const existingAdmin = await db().prepare("SELECT id FROM StaffUser WHERE email = 'admin@danabet.et'").get();
  if (existingAdmin) return;

  const adminPass = await bcrypt.hash("Admin123!", 10);
  const agentPass = await bcrypt.hash("Agent123!", 10);
  const playerPass = await bcrypt.hash("Player123!", 10);

  await db()
    .prepare("INSERT INTO StaffUser (id, email, passwordHash, role, status) VALUES (?, 'admin@danabet.et', ?, 'admin', 'active')")
    .run(newId(), adminPass);

  await db()
    .prepare("INSERT INTO StaffUser (id, email, passwordHash, role, status) VALUES (?, 'finance@danabet.et', ?, 'finance', 'active')")
    .run(newId(), adminPass);

  const agentStaffId = newId();
  await db()
    .prepare("INSERT INTO StaffUser (id, email, passwordHash, role, status) VALUES (?, 'agent1@danabet.et', ?, 'agent', 'active')")
    .run(agentStaffId, agentPass);

  const agentId = newId();
  await db()
    .prepare(
      "INSERT INTO Agent (id, staffUserId, displayName, status, dailyLimit, floatLimit) VALUES (?, ?, 'Addis Bole Agent #1', 'active', 50000000, 100000000)",
    )
    .run(agentId, agentStaffId);

  const accounts = [
    ["telebirr", "0911000001", "Danabet Agent Telebirr"],
    ["cbe", "1000123456789", "Danabet CBE Trust"],
    ["awash", "0132012345600", "Danabet Awash Desk"],
  ];
  for (const [provider, num, name] of accounts) {
    await db()
      .prepare(
        "INSERT INTO AgentPaymentAccount (id, agentId, provider, accountNumber, accountName, minAmount, maxAmount) VALUES (?, ?, ?, ?, ?, 1000, 5000000)",
      )
      .run(newId(), agentId, provider, num, name);
  }

  const playerId = newId();
  await db()
    .prepare(
      "INSERT INTO User (id, phone, passwordHash, language, kycLevel, referralCode, status) VALUES (?, '+251911234567', ?, 'en', 1, 'DANABET1', 'active')",
    )
    .run(playerId, playerPass);

  await ensureUserWallet(playerId);
  await db().prepare("INSERT OR IGNORE INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), playerId);

  await postTransaction({
    type: "deposit",
    idempotencyKey: "seed-player-welcome-500etb",
    referenceType: "seed",
    referenceId: playerId,
    entries: [
      { accountCode: COMPANY_BANK, direction: "DEBIT", amount: 50000 },
      { accountCode: userAccountCode(playerId), direction: "CREDIT", amount: 50000 },
    ],
  });

  const tiers = [
    { name: "10 ETB Express Bingo", ticketPrice: 1000, minPlayers: 1, lobbyCountdownSec: 30, drawIntervalSec: 3 },
    { name: "50 ETB Classic Hall", ticketPrice: 5000, minPlayers: 2, lobbyCountdownSec: 45, drawIntervalSec: 4 },
    { name: "100 ETB Addis Gold", ticketPrice: 10000, minPlayers: 2, lobbyCountdownSec: 60, drawIntervalSec: 4 },
    { name: "200 ETB VIP Royal", ticketPrice: 20000, minPlayers: 2, lobbyCountdownSec: 60, drawIntervalSec: 4 },
  ];
  for (const t of tiers) {
    const tplId = newId();
    await db()
      .prepare(
        `INSERT INTO BingoRoomTemplate
         (id, name, ticketPrice, houseBps, minPlayers, maxCardsPerPlayer, lobbyCountdownSec, drawIntervalSec, stages)
         VALUES (?, ?, ?, 1500, ?, 5, ?, ?, ?)`,
      )
      .run(
        tplId,
        t.name,
        t.ticketPrice,
        t.minPlayers,
        t.lobbyCountdownSec,
        t.drawIntervalSec,
        JSON.stringify([
          { name: "LINE", bps: 2000 },
          { name: "FULL_HOUSE", bps: 8000 },
        ]),
      );
    await createRound(tplId);
  }

  const mockProvId = newId();
  await db()
    .prepare("INSERT OR IGNORE INTO GameProvider (id, slug, name, adapter) VALUES (?, 'mock-aggregator', 'Mock Aggregator Studio', 'mock_aggregator')")
    .run(mockProvId);
  await db()
    .prepare(
      "INSERT OR IGNORE INTO Game (id, slug, name, providerId, category, rtp, minBet, maxBet) VALUES (?, 'axum-crown-real', 'Axum Crown (Aggregator)', ?, 'slots', 96.2, 500, 100000)",
    )
    .run(newId(), mockProvId);
}

if (require.main === module) {
  ensureSeeded()
    .then(() => console.log("Seed completed successfully."))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
