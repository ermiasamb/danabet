import { db, newId, nowIso } from "../../db";
import { ApiError } from "../../utils/http";
import { bpsOf, assertSantim } from "../../utils/money";
import { randomPaymentRefCode } from "../../utils/crypto";
import { getSetting } from "../settings/settings.service";
import {
  postTransaction,
  lockFunds,
  releaseLock,
  userAccountCode,
  agentFloatCode,
  COMPANY_BANK,
} from "../wallet/ledger.service";

export async function getEffectiveCommissionBps(agentId: string | null, operation: "deposit" | "withdrawal"): Promise<number> {
  const now = nowIso();
  if (agentId) {
    const agentRule = await db()
      .prepare(
        "SELECT rateBps FROM CommissionRule WHERE scope='agent' AND agentId=? AND operation=? AND effectiveFrom <= ? ORDER BY effectiveFrom DESC LIMIT 1",
      )
      .get<{ rateBps: number }>(agentId, operation, now);
    if (agentRule) return agentRule.rateBps;
  }
  const globalRule = await db()
    .prepare(
      "SELECT rateBps FROM CommissionRule WHERE scope='global' AND operation=? AND effectiveFrom <= ? ORDER BY effectiveFrom DESC LIMIT 1",
    )
    .get<{ rateBps: number }>(operation, now);
  if (globalRule) return globalRule.rateBps;

  return getSetting<number>(
    operation === "deposit" ? "payments.agent_deposit_commission_bps" : "payments.agent_withdrawal_commission_bps",
  );
}

export async function pickAgentForDeposit(provider: string, amountSantim: number) {
  const rows = await db()
    .prepare(
      `SELECT apa.*, a.displayName, a.dailyLimit, a.floatLimit, a.currentUnsettledAmount
       FROM AgentPaymentAccount apa
       JOIN Agent a ON a.id = apa.agentId
       WHERE apa.provider = ? AND apa.status = 'active' AND a.status = 'active'
         AND apa.minAmount <= ? AND apa.maxAmount >= ?`,
    )
    .all<{
      id: string;
      agentId: string;
      provider: string;
      accountNumber: string;
      accountName: string;
      dailyReceivedTotal: number;
      dailyLimit: number;
      floatLimit: number;
      currentUnsettledAmount: number;
      displayName: string;
    }>(provider, amountSantim, amountSantim);

  const eligible = rows.filter(
    (a) =>
      Number(a.currentUnsettledAmount) + amountSantim <= Number(a.floatLimit) &&
      Number(a.dailyReceivedTotal) + amountSantim <= Number(a.dailyLimit),
  );
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => Number(a.currentUnsettledAmount) - Number(b.currentUnsettledAmount));
  return eligible[0];
}

export async function createDepositRequest(userId: string, provider: string, claimedAmount: number) {
  assertSantim(claimedAmount, "claimedAmount");
  const minDep = await getSetting<number>("payments.min_deposit_santim");
  const maxDep = await getSetting<number>("payments.max_deposit_santim");
  if (claimedAmount < minDep || claimedAmount > maxDep) {
    throw new ApiError(400, "DEPOSIT_OUT_OF_RANGE", `Deposit must be between ${minDep / 100} and ${maxDep / 100} ETB`);
  }

  const dailyLimit = await getSetting<number>("compliance.daily_deposit_limit_santim");
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const sumRow = (await db()
    .prepare(
      `SELECT COALESCE(SUM(claimedAmount), 0) AS total FROM DepositRequest
       WHERE userId = ? AND status IN ('confirmed', 'awaiting_verification') AND createdAt >= ?`,
    )
    .get<{ total: number }>(userId, todayStart.toISOString()))!;
  if (Number(sumRow.total) + claimedAmount > dailyLimit) {
    throw new ApiError(400, "DAILY_DEPOSIT_LIMIT", "Daily deposit limit exceeded");
  }

  const account = await pickAgentForDeposit(provider, claimedAmount);
  if (!account) {
    throw new ApiError(503, "NO_AGENT_AVAILABLE", `No active agent currently available for ${provider}`);
  }

  const expiryMin = await getSetting<number>("payments.deposit_expiry_minutes");
  const slaMin = await getSetting<number>("payments.deposit_sla_minutes");
  const commissionBps = await getEffectiveCommissionBps(account.agentId, "deposit");
  const id = newId();
  const paymentRefCode = randomPaymentRefCode();
  const expiresAt = new Date(Date.now() + expiryMin * 60 * 1000).toISOString();
  const slaDeadline = new Date(Date.now() + slaMin * 60 * 1000).toISOString();

  await db()
    .prepare(
      `INSERT INTO DepositRequest
       (id, userId, agentId, paymentAccountId, claimedAmount, status, paymentRefCode, commissionBps, expiresAt, slaDeadline)
       VALUES (?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, ?, ?)`,
    )
    .run(id, userId, account.agentId, account.id, claimedAmount, paymentRefCode, commissionBps, expiresAt, slaDeadline);

  const dep = (await db().prepare("SELECT * FROM DepositRequest WHERE id = ?").get<{
    id: string;
    userId: string;
    agentId: string;
    paymentAccountId: string;
    claimedAmount: number;
    status: string;
    paymentRefCode: string;
    commissionBps: number;
    expiresAt: string;
    slaDeadline: string;
  }>(id))!;
  return {
    ...dep,
    paymentAccount: {
      id: account.id,
      provider: account.provider,
      accountNumber: account.accountNumber,
      accountName: account.accountName,
    },
    agent: { id: account.agentId, displayName: account.displayName },
  };
}

export async function submitDepositProof(depositId: string, userId: string, bankReference: string, receiptStorageKey?: string) {
  const dep = await db().prepare("SELECT * FROM DepositRequest WHERE id = ?").get<{
    id: string;
    userId: string;
    status: string;
    expiresAt: string;
  }>(depositId);
  if (!dep || dep.userId !== userId) throw new ApiError(404, "DEPOSIT_NOT_FOUND", "Deposit request not found");
  if (dep.status !== "awaiting_payment") {
    throw new ApiError(400, "INVALID_STATUS", "Deposit is no longer awaiting payment");
  }
  if (new Date(dep.expiresAt) < new Date()) {
    await db().prepare("UPDATE DepositRequest SET status = 'expired', updatedAt = ? WHERE id = ?").run(nowIso(), depositId);
    throw new ApiError(400, "DEPOSIT_EXPIRED", "Deposit request expired");
  }

  const refTrim = bankReference.trim();
  const dup = await db()
    .prepare(
      `SELECT id FROM DepositRequest WHERE id != ? AND bankReference = ? AND status IN ('awaiting_verification', 'confirmed') LIMIT 1`,
    )
    .get<{ id: string }>(depositId, refTrim);
  if (dup) {
    await db()
      .prepare("INSERT INTO RiskEvent (id, userId, type, severity, details) VALUES (?, ?, 'duplicate_bank_ref', 'high', ?)")
      .run(newId(), userId, JSON.stringify({ depositId, duplicateOf: dup.id, bankReference: refTrim }));
    throw new ApiError(409, "DUPLICATE_BANK_REF", "Bank reference already submitted");
  }

  await db()
    .prepare(
      "UPDATE DepositRequest SET bankReference = ?, receiptStorageKey = ?, status = 'awaiting_verification', updatedAt = ? WHERE id = ?",
    )
    .run(refTrim, receiptStorageKey ?? null, nowIso(), depositId);

  return db().prepare("SELECT * FROM DepositRequest WHERE id = ?").get(depositId);
}

export async function verifyDeposit(params: {
  depositId: string;
  actorId: string;
  actorRole: string;
  agentId?: string | null;
  action: "confirm" | "reject";
  verifiedAmount?: number;
  rejectReason?: string;
}) {
  const dep = await db().prepare("SELECT * FROM DepositRequest WHERE id = ?").get<{
    id: string;
    userId: string;
    agentId: string | null;
    paymentAccountId: string | null;
    claimedAmount: number;
    bankReference: string | null;
    status: string;
    commissionBps: number;
  }>(params.depositId);
  if (!dep) throw new ApiError(404, "DEPOSIT_NOT_FOUND", "Deposit request not found");
  if (params.actorRole === "agent" && dep.agentId !== params.agentId) {
    throw new ApiError(403, "FORBIDDEN", "Not assigned to this deposit");
  }
  if (!["awaiting_verification", "awaiting_payment"].includes(dep.status)) {
    throw new ApiError(400, "INVALID_STATUS", `Cannot verify deposit in status ${dep.status}`);
  }

  if (params.action === "reject") {
    await db()
      .prepare(
        "UPDATE DepositRequest SET status = 'rejected', rejectedReason = ?, verifiedAt = ?, updatedAt = ? WHERE id = ?",
      )
      .run(params.rejectReason ?? "Receipt not verified", nowIso(), nowIso(), dep.id);
    return db().prepare("SELECT * FROM DepositRequest WHERE id = ?").get(dep.id);
  }

  const amount = params.verifiedAmount ?? dep.claimedAmount;
  assertSantim(amount, "verifiedAmount");
  if (amount <= 0) throw new ApiError(400, "INVALID_AMOUNT", "Verified amount must be positive");
  const commissionAmount = bpsOf(amount, dep.commissionBps);

  await postTransaction({
    type: "deposit",
    idempotencyKey: `deposit-confirm:${dep.id}`,
    referenceType: "deposit_request",
    referenceId: dep.id,
    metadata: { agentId: dep.agentId, bankReference: dep.bankReference, commissionBps: dep.commissionBps, commissionAmount },
    createdBy: params.actorId,
    entries: [
      { accountCode: dep.agentId ? agentFloatCode(dep.agentId) : COMPANY_BANK, direction: "DEBIT", amount },
      { accountCode: userAccountCode(dep.userId), direction: "CREDIT", amount },
    ],
  });

  if (dep.agentId) {
    await db()
      .prepare(
        "UPDATE Agent SET currentUnsettledAmount = currentUnsettledAmount + ?, lastActiveAt = ?, updatedAt = ? WHERE id = ?",
      )
      .run(amount - commissionAmount, nowIso(), nowIso(), dep.agentId);
    if (dep.paymentAccountId) {
      await db()
        .prepare("UPDATE AgentPaymentAccount SET dailyReceivedTotal = dailyReceivedTotal + ? WHERE id = ?")
        .run(amount, dep.paymentAccountId);
    }
  }

  await db()
    .prepare(
      `UPDATE DepositRequest
       SET status = 'confirmed', verifiedAmount = ?, commissionAmount = ?, verifiedAt = ?, updatedAt = ?
       WHERE id = ?`,
    )
    .run(amount, commissionAmount, nowIso(), nowIso(), dep.id);

  return db().prepare("SELECT * FROM DepositRequest WHERE id = ?").get(dep.id);
}

export async function createWithdrawalRequest(input: {
  userId: string;
  amount: number;
  destinationProvider: string;
  destinationAccount: string;
  destinationName: string;
  idempotencyKey: string;
}) {
  assertSantim(input.amount, "amount");
  const minW = await getSetting<number>("payments.min_withdrawal_santim");
  const maxW = await getSetting<number>("payments.max_withdrawal_santim");
  if (input.amount < minW || input.amount > maxW) {
    throw new ApiError(400, "WITHDRAWAL_OUT_OF_RANGE", `Withdrawal must be between ${minW / 100} and ${maxW / 100} ETB`);
  }

  const kycThreshold = await getSetting<number>("compliance.kyc_withdrawal_threshold_santim");
  const user = (await db().prepare("SELECT kycLevel FROM User WHERE id = ?").get<{ kycLevel: number }>(input.userId))!;
  if (input.amount >= kycThreshold && user.kycLevel < 1) {
    throw new ApiError(403, "KYC_REQUIRED", `Withdrawals of ${kycThreshold / 100} ETB or more require KYC level 1+`);
  }

  const existing = await db()
    .prepare("SELECT * FROM WithdrawalRequest WHERE idempotencyKey = ?")
    .get(input.idempotencyKey);
  if (existing) return existing;

  await lockFunds(input.userId, input.amount);
  try {
    const commissionBps = await getEffectiveCommissionBps(null, "withdrawal");
    const id = newId();
    await db()
      .prepare(
        `INSERT INTO WithdrawalRequest
         (id, userId, amount, destinationProvider, destinationAccount, destinationName, status, commissionBps, idempotencyKey)
         VALUES (?, ?, ?, ?, ?, ?, 'pending_admin', ?, ?)`,
      )
      .run(
        id,
        input.userId,
        input.amount,
        input.destinationProvider,
        input.destinationAccount,
        input.destinationName,
        commissionBps,
        input.idempotencyKey,
      );
    return db().prepare("SELECT * FROM WithdrawalRequest WHERE id = ?").get(id);
  } catch (err) {
    await releaseLock(input.userId, input.amount);
    throw err;
  }
}

export async function approveOrRejectWithdrawal(params: {
  withdrawalId: string;
  adminId: string;
  action: "approve" | "reject";
  assignAgentId?: string;
}) {
  const wr = await db().prepare("SELECT * FROM WithdrawalRequest WHERE id = ?").get<{
    id: string;
    userId: string;
    amount: number;
    status: string;
  }>(params.withdrawalId);
  if (!wr) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "Withdrawal request not found");
  if (wr.status !== "pending_admin") {
    throw new ApiError(400, "INVALID_STATUS", `Withdrawal is in status ${wr.status}`);
  }

  if (params.action === "reject") {
    await releaseLock(wr.userId, wr.amount);
    await db()
      .prepare("UPDATE WithdrawalRequest SET status = 'rejected', approvedBy = ?, updatedAt = ? WHERE id = ?")
      .run(params.adminId, nowIso(), wr.id);
    return db().prepare("SELECT * FROM WithdrawalRequest WHERE id = ?").get(wr.id);
  }

  let agentId = params.assignAgentId ?? null;
  if (!agentId) {
    const agent = await db()
      .prepare("SELECT id FROM Agent WHERE status = 'active' ORDER BY currentUnsettledAmount DESC LIMIT 1")
      .get<{ id: string }>();
    agentId = agent?.id ?? null;
  }
  const commissionBps = await getEffectiveCommissionBps(agentId, "withdrawal");
  await db()
    .prepare(
      `UPDATE WithdrawalRequest
       SET status = ?, approvedBy = ?, assignedAgentId = ?, commissionBps = ?, updatedAt = ?
       WHERE id = ?`,
    )
    .run(agentId ? "assigned" : "approved", params.adminId, agentId, commissionBps, nowIso(), wr.id);

  return db().prepare("SELECT * FROM WithdrawalRequest WHERE id = ?").get(wr.id);
}

export async function markWithdrawalPaid(params: {
  withdrawalId: string;
  actorId: string;
  actorRole: string;
  agentId?: string | null;
  payoutReference: string;
  payoutProofKey?: string;
}) {
  const wr = await db().prepare("SELECT * FROM WithdrawalRequest WHERE id = ?").get<{
    id: string;
    userId: string;
    amount: number;
    status: string;
    assignedAgentId: string | null;
    commissionBps: number;
  }>(params.withdrawalId);
  if (!wr) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "Withdrawal request not found");
  if (params.actorRole === "agent" && wr.assignedAgentId !== params.agentId) {
    throw new ApiError(403, "FORBIDDEN", "Not assigned to this withdrawal");
  }
  if (!["approved", "assigned"].includes(wr.status)) {
    throw new ApiError(400, "INVALID_STATUS", `Cannot mark paid in status ${wr.status}`);
  }

  const commissionAmount = bpsOf(wr.amount, wr.commissionBps);
  await postTransaction({
    type: "withdrawal",
    idempotencyKey: `withdrawal-paid:${wr.id}`,
    referenceType: "withdrawal_request",
    referenceId: wr.id,
    metadata: { payoutReference: params.payoutReference, commissionBps: wr.commissionBps, commissionAmount },
    createdBy: params.actorId,
    unlockBeforeDebit: { userId: wr.userId, amount: wr.amount },
    entries: [
      { accountCode: userAccountCode(wr.userId), direction: "DEBIT", amount: wr.amount },
      { accountCode: wr.assignedAgentId ? agentFloatCode(wr.assignedAgentId) : COMPANY_BANK, direction: "CREDIT", amount: wr.amount },
    ],
  });

  if (wr.assignedAgentId) {
    await db()
      .prepare("UPDATE Agent SET currentUnsettledAmount = currentUnsettledAmount - ?, updatedAt = ? WHERE id = ?")
      .run(wr.amount + commissionAmount, nowIso(), wr.assignedAgentId);
  }

  await db()
    .prepare(
      `UPDATE WithdrawalRequest
       SET status = 'paid', payoutReference = ?, payoutProofKey = ?, commissionAmount = ?, updatedAt = ?
       WHERE id = ?`,
    )
    .run(params.payoutReference, params.payoutProofKey ?? null, commissionAmount, nowIso(), wr.id);

  return db().prepare("SELECT * FROM WithdrawalRequest WHERE id = ?").get(wr.id);
}

export async function computeAgentSettlementSummary(agentId: string, periodStart: Date, periodEnd: Date) {
  const s = periodStart.toISOString();
  const e = periodEnd.toISOString();
  const dep = (await db()
    .prepare(
      `SELECT COALESCE(SUM(verifiedAmount), 0) AS collected, COALESCE(SUM(commissionAmount), 0) AS comm
       FROM DepositRequest WHERE agentId = ? AND status = 'confirmed' AND verifiedAt >= ? AND verifiedAt <= ?`,
    )
    .get<{ collected: number; comm: number }>(agentId, s, e))!;
  const wr = (await db()
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS paid, COALESCE(SUM(commissionAmount), 0) AS comm
       FROM WithdrawalRequest WHERE assignedAgentId = ? AND status = 'paid' AND updatedAt >= ? AND updatedAt <= ?`,
    )
    .get<{ paid: number; comm: number }>(agentId, s, e))!;

  const depCollected = Number(dep.collected);
  const depComm = Number(dep.comm);
  const wrPaid = Number(wr.paid);
  const wrComm = Number(wr.comm);
  const owedToCompany = (depCollected - depComm) - (wrPaid + wrComm);
  return {
    agentId,
    depositsCollected: depCollected,
    depositCommission: depComm,
    withdrawalsPaid: wrPaid,
    withdrawalCommission: wrComm,
    totalCommission: depComm + wrComm,
    owedToCompany,
  };
}
