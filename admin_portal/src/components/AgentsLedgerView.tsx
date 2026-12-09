"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, Building2, CheckCircle2, Plus } from "lucide-react";
import { apiFetch, formatEtb } from "@/lib/api";

interface AgentItem {
  id: string;
  displayName: string;
  staffEmail: string | null;
  status: string;
  dailyLimit: number;
  floatLimit: number;
  currentUnsettledAmount: number;
  paymentAccounts: Array<{ id: string; provider: string; accountNumber: string; accountName: string }>;
  settlement30d: {
    depositsConfirmed: number;
    withdrawalsPaid: number;
    depositCommission: number;
    withdrawalCommission: number;
    netDue: number;
  };
}

interface CommissionRule {
  id: string;
  scope: string;
  operation: string;
  rateBps: number;
  effectiveFrom: string;
}

export function AgentsView({ token, onToast }: { token: string; onToast: (m: string, e?: boolean) => void }) {
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [provider, setProvider] = useState<"telebirr" | "cbe" | "awash" | "abyssinia" | "dashen">("telebirr");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");

  const [ruleOp, setRuleOp] = useState<"deposit" | "withdrawal">("deposit");
  const [ruleBps, setRuleBps] = useState("150");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ items: AgentItem[]; commissionRules: CommissionRule[] }>("/admin/agents", { token });
      setAgents(res.items);
      setRules(res.commissionRules);
      if (!selectedAgentId && res.items[0]) setSelectedAgentId(res.items[0].id);
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, selectedAgentId, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const addPaymentAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgentId) return;
    try {
      await apiFetch(`/admin/agents/${selectedAgentId}/accounts`, {
        method: "POST",
        token,
        body: JSON.stringify({ provider, accountNumber, accountName }),
      });
      setAccountNumber("");
      setAccountName("");
      onToast("Payment channel added to agent");
      await load();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const addCommissionRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/commissions", {
        method: "POST",
        token,
        body: JSON.stringify({ scope: "global", operation: ruleOp, rateBps: Number(ruleBps) }),
      });
      onToast("Commission rule added");
      await load();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const toggleAgentStatus = async (ag: AgentItem) => {
    try {
      await apiFetch(`/admin/agents/${ag.id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({ status: ag.status === "active" ? "suspended" : "active" }),
      });
      onToast("Agent status updated");
      await load();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
          <Building2 className="w-5 h-5 text-[#F5B82E]" /> Agent Network, Payment Channels &amp; Commissions
        </h2>
        <p className="text-xs text-slate-400">Monitor agent floats, 30-day net settlements, Telebirr/bank receiving channels, and BPS commission rules.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {agents.map((ag) => (
          <div key={ag.id} className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-white">{ag.displayName}</div>
                <div className="text-[11px] text-slate-400">{ag.staffEmail}</div>
              </div>
              <button
                onClick={() => toggleAgentStatus(ag)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase ${
                  ag.status === "active" ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                }`}
              >
                {ag.status}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono-num">
              <div className="bg-[#07090F] p-2.5 rounded">
                <span className="text-[10px] text-slate-400 block">30d Deposits</span>
                <strong className="text-emerald-400">{formatEtb(ag.settlement30d.depositsConfirmed)}</strong>
              </div>
              <div className="bg-[#07090F] p-2.5 rounded">
                <span className="text-[10px] text-slate-400 block">30d Payouts</span>
                <strong className="text-amber-300">{formatEtb(ag.settlement30d.withdrawalsPaid)}</strong>
              </div>
              <div className="bg-[#07090F] p-2.5 rounded">
                <span className="text-[10px] text-slate-400 block">Commissions</span>
                <strong className="text-sky-300">{formatEtb(ag.settlement30d.depositCommission + ag.settlement30d.withdrawalCommission)}</strong>
              </div>
              <div className="bg-[#07090F] p-2.5 rounded">
                <span className="text-[10px] text-slate-400 block">Net Due</span>
                <strong className="text-[#F5B82E]">{formatEtb(ag.settlement30d.netDue)}</strong>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[10px] uppercase text-slate-400">Payment Channels</div>
              {ag.paymentAccounts.map((pa) => (
                <div key={pa.id} className="text-xs bg-[#07090F] px-3 py-1.5 rounded-lg flex justify-between font-mono-num">
                  <span className="uppercase text-[#F5B82E] font-bold">{pa.provider}</span>
                  <span className="text-slate-200">{pa.accountNumber} ({pa.accountName})</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form onSubmit={addPaymentAccount} className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#F5B82E]" /> Add Agent Receiving Account
          </div>
          <select value={selectedAgentId} onChange={(e) => setSelectedAgentId(e.target.value)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white">
            {agents.map((a) => (
              <option key={a.id} value={a.id}>{a.displayName}</option>
            ))}
          </select>
          <select value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white">
            <option value="telebirr">Telebirr</option>
            <option value="cbe">CBE (Commercial Bank of Ethiopia)</option>
            <option value="awash">Awash Bank</option>
            <option value="abyssinia">Bank of Abyssinia</option>
            <option value="dashen">Dashen Bank</option>
          </select>
          <input required placeholder="Account / Phone Number" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white font-mono-num" />
          <input required placeholder="Account Holder Name" value={accountName} onChange={(e) => setAccountName(e.target.value)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white" />
          <button type="submit" className="w-full py-2.5 rounded bg-[#F5B82E] text-slate-950 font-extrabold text-xs">
            Attach Payment Channel
          </button>
        </form>

        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">Commission Rules (BPS)</div>
          <form onSubmit={addCommissionRule} className="flex flex-wrap gap-2">
            <select value={ruleOp} onChange={(e) => setRuleOp(e.target.value as typeof ruleOp)} className="bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white">
              <option value="deposit">Deposit</option>
              <option value="withdrawal">Withdrawal</option>
            </select>
            <input type="number" min={0} max={3000} value={ruleBps} onChange={(e) => setRuleBps(e.target.value)} className="bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white w-28" placeholder="BPS (100=1%)" />
            <button type="submit" className="px-4 py-2 rounded bg-emerald-500 text-slate-950 text-xs font-extrabold">Add Rule</button>
          </form>
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {rules.map((r) => (
              <div key={r.id} className="bg-[#07090F] px-3 py-2 rounded flex justify-between text-xs font-mono-num">
                <span className="uppercase text-slate-300">{r.scope} · {r.operation}</span>
                <span className="text-[#F5B82E] font-bold">{r.rateBps} bps ({(r.rateBps / 100).toFixed(2)}%)</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function LedgerView({ token, onToast }: { token: string; onToast: (m: string, e?: boolean) => void }) {
  const [data, setData] = useState<{
    zeroSum: { balanced: boolean; totalDebits: number; totalCredits: number };
    accounts: Array<{ id: string; code: string; type: string; name: string; balance: number }>;
    transactions: Array<{ id: string; type: string; referenceType: string | null; idempotencyKey: string; entryCount: number; volume: number; createdAt: string }>;
  } | null>(null);

  useEffect(() => {
    apiFetch<NonNullable<typeof data>>("/admin/ledger", { token })
      .then(setData)
      .catch((e) => onToast((e as Error).message, true));
  }, [token, onToast]);

  if (!data) return <div className="p-6 text-xs text-slate-400">Loading double-entry ledger...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#F5B82E]" /> Double-Entry Ledger Reconciliation
          </h2>
          <p className="text-xs text-slate-400">Immutable append-only accounting journal with real-time zero-sum proof.</p>
        </div>
        <div className="px-3.5 py-2 rounded bg-emerald-500/15 border border-emerald-500/30 text-xs font-bold text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" />
          {data.zeroSum.balanced ? "ZERO-SUM BALANCED" : "IMBALANCE"}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">Ledger Accounts ({data.accounts.length})</div>
          <div className="max-h-96 overflow-y-auto space-y-1.5 pr-1">
            {data.accounts.map((a) => (
              <div key={a.id} className="bg-[#07090F] border border-white/[0.06] rounded px-3 py-2 flex items-center justify-between text-xs">
                <div>
                  <div className="font-mono-num font-bold text-white">{a.code}</div>
                  <div className="text-[10px] text-slate-400">{a.type} · {a.name}</div>
                </div>
                <div className="font-mono-num font-bold text-[#F5B82E]">{formatEtb(a.balance)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">Recent Ledger Transactions ({data.transactions.length})</div>
          <div className="max-h-96 overflow-y-auto space-y-1.5 pr-1">
            {data.transactions.map((tx) => (
              <div key={tx.id} className="bg-[#07090F] border border-white/[0.06] rounded px-3 py-2 flex items-center justify-between text-xs font-mono-num">
                <div>
                  <span className="uppercase font-bold text-emerald-400">{tx.type}</span>
                  <span className="text-slate-500 ml-2">({tx.entryCount} legs)</span>
                  <div className="text-[10px] text-slate-500">{tx.idempotencyKey}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-white">{formatEtb(tx.volume)}</div>
                  <div className="text-[10px] text-slate-500">{new Date(tx.createdAt).toLocaleTimeString()}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
