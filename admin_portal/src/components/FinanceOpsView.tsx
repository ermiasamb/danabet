"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CheckCircle, RefreshCw, XCircle } from "lucide-react";
import { apiFetch, formatEtb, hasPerm, newIdempotencyKey, StaffSession } from "@/lib/api";

interface DepositRow {
  id: string;
  userPhone: string;
  agentName: string | null;
  provider: string | null;
  accountNumber: string | null;
  claimedAmount: number;
  verifiedAmount: number | null;
  paymentRefCode: string | null;
  bankReference: string | null;
  status: string;
  createdAt: string;
}

interface WithdrawalRow {
  id: string;
  userPhone: string;
  kycLevel: number;
  amount: number;
  destinationProvider: string;
  destinationAccount: string;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  status: string;
  createdAt: string;
}

export function FinanceOpsView({ token, staff, onToast }: { token: string; staff: StaffSession; onToast: (m: string, e?: boolean) => void }) {
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [agents, setAgents] = useState<Array<{ id: string; displayName: string }>>([]);
  const [agentQueue, setAgentQueue] = useState<{ deposits: DepositRow[]; withdrawals: WithdrawalRow[] } | null>(null);
  const [settlementAmount, setSettlementAmount] = useState("500");

  const isAgent = staff.role === "agent";
  const canDepositsView = hasPerm(staff, "deposits.view");
  const canDepositVerify = hasPerm(staff, "deposit.verify");
  const canWithdrawView = hasPerm(staff, "withdrawals.view");
  const canWithdrawApprove = hasPerm(staff, "withdrawal.approve");

  const load = useCallback(async () => {
    try {
      if (isAgent) {
        const q = await apiFetch<{ deposits: DepositRow[]; withdrawals: WithdrawalRow[] }>("/agent/queue", { token });
        setAgentQueue(q);
      } else {
        if (canDepositsView) {
          const d = await apiFetch<{ items: DepositRow[] }>(`/admin/deposits?status=${statusFilter}`, { token });
          setDeposits(d.items);
        }
        if (canWithdrawView) {
          const w = await apiFetch<{ items: WithdrawalRow[] }>("/admin/withdrawals", { token });
          setWithdrawals(w.items);
        }
        if (hasPerm(staff, "agents.manage")) {
          const ag = await apiFetch<{ items: Array<{ id: string; displayName: string }> }>("/admin/agents", { token });
          setAgents(ag.items);
        }
      }
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, staff, isAgent, canDepositsView, canWithdrawView, statusFilter, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const verifyDeposit = async (d: DepositRow, action: "confirm" | "reject", endpointPrefix: "/admin" | "/agent") => {
    try {
      await apiFetch(`${endpointPrefix}/deposits/${d.id}/verify`, {
        method: "POST",
        token,
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({
          action,
          verifiedAmount: action === "confirm" ? d.claimedAmount : undefined,
          rejectReason: action === "reject" ? "Receipt mismatch" : undefined,
        }),
      });
      onToast(`Deposit ${action === "confirm" ? "confirmed" : "rejected"}`);
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const decideWithdrawal = async (w: WithdrawalRow, action: "approve" | "reject") => {
    try {
      await apiFetch(`/admin/withdrawals/${w.id}/decision`, {
        method: "POST",
        token,
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({
          action,
          assignAgentId: action === "approve" ? agents[0]?.id : undefined,
        }),
      });
      onToast(`Withdrawal ${action}d`);
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const agentPayout = async (w: WithdrawalRow) => {
    try {
      await apiFetch(`/agent/withdrawals/${w.id}/payout`, {
        method: "POST",
        token,
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({ payoutRef: `PAY-${Date.now().toString().slice(-6)}` }),
      });
      onToast("Payout completed and ledger settled");
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const submitSettlement = async () => {
    try {
      const amount = Math.round(Number(settlementAmount) * 100);
      await apiFetch("/agent/settlement", {
        method: "POST",
        token,
        body: JSON.stringify({ amount, reference: `STL-${Date.now().toString().slice(-6)}` }),
      });
      onToast("Settlement submitted to Treasury");
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  if (isAgent && agentQueue) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-white">Field Agent Cashier Queue</h2>
            <p className="text-xs text-slate-400">Verify incoming Telebirr/bank deposits, pay assigned withdrawals, and submit float settlements.</p>
          </div>
          <button onClick={load} className="px-3 py-2 rounded bg-[#0E131F] border border-white/10 text-xs font-bold inline-flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
            <div className="text-sm font-bold text-white">Pending Deposits ({agentQueue.deposits.length})</div>
            {agentQueue.deposits.map((d) => (
              <div key={d.id} className="bg-[#07090F] border border-white/[0.06] rounded p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-white font-mono-num">
                    {formatEtb(d.claimedAmount)} · {d.paymentRefCode || "-"}
                  </div>
                  <div className="text-[11px] text-slate-400">Bank Ref: {d.bankReference || "awaiting receipt"}</div>
                </div>
                <div className="flex gap-1.5">
                  <button onClick={() => verifyDeposit(d, "confirm", "/agent")} className="px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold">
                    Confirm
                  </button>
                  <button onClick={() => verifyDeposit(d, "reject", "/agent")} className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 text-xs font-bold">
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
            <div className="text-sm font-bold text-white">Assigned Withdrawal Payouts ({agentQueue.withdrawals.length})</div>
            {agentQueue.withdrawals.map((w) => (
              <div key={w.id} className="bg-[#07090F] border border-white/[0.06] rounded p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-white font-mono-num">{formatEtb(w.amount)}</div>
                  <div className="text-[11px] text-slate-400">{w.destinationProvider} · {w.destinationAccount}</div>
                </div>
                <button onClick={() => agentPayout(w)} className="px-3 py-1.5 rounded-lg bg-[#F5B82E] text-slate-950 text-xs font-extrabold">
                  Mark Paid
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 flex flex-wrap items-center gap-3">
          <div className="text-xs font-bold text-white">Submit Agent Cash/Bank Settlement (ETB):</div>
          <input
            value={settlementAmount}
            onChange={(e) => setSettlementAmount(e.target.value)}
            className="bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white w-36"
          />
          <button onClick={submitSettlement} className="px-4 py-2 rounded bg-emerald-500 text-slate-950 text-xs font-extrabold">
            Submit Settlement
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white">Treasury: Deposits &amp; Withdrawals</h2>
          <p className="text-xs text-slate-400">Idempotent approval &amp; settlement operations with audit trails.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#0E131F] border border-white/10 rounded px-3 py-2 text-xs text-white"
          >
            <option value="all">All Deposits</option>
            <option value="awaiting_verification">Awaiting Verification</option>
            <option value="awaiting_payment">Awaiting Payment</option>
            <option value="confirmed">Confirmed</option>
            <option value="rejected">Rejected</option>
          </select>
          <button onClick={load} className="px-3 py-2 rounded bg-[#0E131F] border border-white/10 text-xs font-bold inline-flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Deposits */}
      {canDepositsView && (
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3 overflow-x-auto">
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <ArrowDownLeft className="w-4 h-4 text-emerald-400" /> Deposit Requests ({deposits.length})
          </div>
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase text-slate-400 border-b border-white/[0.08]">
              <tr>
                <th className="py-2 pr-3">Player / Ref</th>
                <th className="py-2 pr-3">Channel / Agent</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Receipt Ref</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {deposits.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-mono-num font-bold text-white">{d.userPhone}</div>
                    <div className="text-[10px] text-slate-400 font-mono-num">{d.paymentRefCode || "-"}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="uppercase text-slate-200 font-bold">{d.provider || "-"}</div>
                    <div className="text-[10px] text-slate-500">{d.agentName || "-"}</div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono-num font-bold text-emerald-400">{formatEtb(d.claimedAmount)}</td>
                  <td className="py-2.5 pr-3 font-mono-num text-slate-300">{d.bankReference || "-"}</td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] font-bold uppercase text-[#F5B82E]">{d.status}</span>
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                    {canDepositVerify && (d.status === "awaiting_verification" || d.status === "awaiting_payment") && (
                      <>
                        <button
                          onClick={() => verifyDeposit(d, "confirm", "/admin")}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-[10px] font-bold inline-flex items-center gap-1"
                        >
                          <CheckCircle className="w-3 h-3" /> Confirm
                        </button>
                        <button
                          onClick={() => verifyDeposit(d, "reject", "/admin")}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 text-[10px] font-bold inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3 h-3" /> Reject
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Withdrawals */}
      {canWithdrawView && (
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3 overflow-x-auto">
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <ArrowUpRight className="w-4 h-4 text-amber-400" /> Withdrawal Requests ({withdrawals.length})
          </div>
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase text-slate-400 border-b border-white/[0.08]">
              <tr>
                <th className="py-2 pr-3">Player</th>
                <th className="py-2 pr-3">Destination</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Assigned Agent</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {withdrawals.map((w) => (
                <tr key={w.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-mono-num font-bold text-white">{w.userPhone}</div>
                    <div className="text-[10px] text-slate-400">KYC Tier {w.kycLevel}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="uppercase font-bold text-slate-200">{w.destinationProvider}</span>
                    <div className="text-[10px] text-slate-400 font-mono-num">{w.destinationAccount}</div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono-num font-bold text-amber-300">{formatEtb(w.amount)}</td>
                  <td className="py-2.5 pr-3 text-slate-300">{w.assignedAgentName || "-"}</td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] font-bold uppercase text-[#F5B82E]">{w.status}</span>
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                    {canWithdrawApprove && w.status === "pending_admin" && (
                      <>
                        <button
                          onClick={() => decideWithdrawal(w, "approve")}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[10px] font-extrabold"
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => decideWithdrawal(w, "reject")}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 text-[10px] font-bold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
