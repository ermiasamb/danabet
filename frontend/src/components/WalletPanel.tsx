"use client";

import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Wallet, History, Copy, Check, Lock } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, t, formatEtb } from "@/lib/i18n";

interface DepositItem {
  id: string;
  claimedAmount: number;
  status: string;
  paymentRefCode: string;
  bankReference: string | null;
  provider?: string;
  accountNumber?: string;
  accountName?: string;
  paymentAccount?: { provider: string; accountNumber: string; accountName: string };
}

interface WithdrawalItem {
  id: string;
  amount: number;
  destinationProvider: string;
  destinationAccount: string;
  status: string;
  payoutReference: string | null;
}

interface LedgerItem {
  id: string;
  type: string;
  direction: string;
  amount: number;
  balanceAfter: number;
  createdAt: string;
}

const PROVIDERS = [
  { id: "telebirr", name: "Telebirr", badge: "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/40" },
  { id: "cbe", name: "CBE Bank", badge: "bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/40" },
  { id: "awash", name: "Awash Bank", badge: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40" },
];

export function WalletPanel({
  locale,
  token,
  wallet,
  onBalanceChange,
  onRequireAuth,
  onToast,
}: {
  locale: Locale;
  token: string | null;
  wallet: { balance: number; lockedBalance: number; spendable: number } | null;
  onBalanceChange: () => void;
  onRequireAuth: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [provider, setProvider] = useState("telebirr");
  const [depEtb, setDepEtb] = useState("200");
  const [activeDeposit, setActiveDeposit] = useState<DepositItem | null>(null);
  const [bankRef, setBankRef] = useState("");
  const [deposits, setDeposits] = useState<DepositItem[]>([]);

  const [wProvider, setWProvider] = useState("telebirr");
  const [wEtb, setWEtb] = useState("100");
  const [wAccount, setWAccount] = useState("");
  const [wName, setWName] = useState("");
  const [withdrawals, setWithdrawals] = useState<WithdrawalItem[]>([]);
  const [txs, setTxs] = useState<LedgerItem[]>([]);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const loadAll = async () => {
    if (!token) return;
    try {
      const [d, w, tx] = await Promise.all([
        apiFetch<{ items: DepositItem[] }>("/deposits", { token }),
        apiFetch<{ items: WithdrawalItem[] }>("/withdrawals", { token }),
        apiFetch<{ items: LedgerItem[] }>("/wallet/transactions", { token }),
      ]);
      setDeposits(d.items);
      setWithdrawals(w.items);
      setTxs(tx.items);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!token) {
    return (
      <div className="max-w-lg mx-auto bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-8 text-center space-y-4 shadow-sm dark:shadow-2xl">
        <div className="w-12 h-12 rounded-md bg-amber-100 dark:bg-[#F5B82E]/15 border border-amber-300 dark:border-[#F5B82E]/30 flex items-center justify-center mx-auto">
          <Wallet className="w-6 h-6 text-amber-600 dark:text-[#F5B82E]" />
        </div>
        <h3 className="text-lg font-bold text-slate-900 dark:text-white">ETB Cashier &amp; Double-Entry Wallet</h3>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Sign in to deposit via Telebirr, CBE, or Awash Bank, request payouts, and inspect your immutable ledger statement.
        </p>
        <button
          onClick={onRequireAuth}
          className="px-5 py-2.5 rounded bg-[#F5B82E] text-slate-950 font-bold text-xs hover:brightness-105 transition"
        >
          Sign In / Play Demo
        </button>
      </div>
    );
  }

  const copyText = (label: string, val?: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const handleCreateDeposit = async () => {
    try {
      const santim = Math.round(Number(depEtb) * 100);
      const dep = await apiFetch<DepositItem>("/deposits", {
        method: "POST",
        token,
        idempotent: true,
        body: JSON.stringify({ provider, claimedAmount: santim }),
      });
      setActiveDeposit(dep);
      onToast("Agent payment account assigned! Transfer and submit reference.");
      loadAll();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const handleProof = async (depositId: string) => {
    try {
      await apiFetch(`/deposits/${depositId}/proof`, {
        method: "POST",
        token,
        body: JSON.stringify({ bankReference: bankRef }),
      });
      setBankRef("");
      setActiveDeposit(null);
      onToast("Payment proof submitted! Agent verification queued.");
      loadAll();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const handleWithdraw = async () => {
    try {
      const santim = Math.round(Number(wEtb) * 100);
      await apiFetch("/withdrawals", {
        method: "POST",
        token,
        idempotent: true,
        body: JSON.stringify({
          amount: santim,
          destinationProvider: wProvider,
          destinationAccount: wAccount,
          destinationName: wName,
        }),
      });
      setWAccount("");
      onToast("Withdrawal requested — funds locked securely in escrow.");
      onBalanceChange();
      loadAll();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      {/* Executive Balance Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white dark:bg-gradient-to-br dark:from-[#141B2D] dark:to-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-5 shadow-sm">
          <div className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5 font-semibold">
            <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" /> {t(locale, "balance")}
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1.5 font-mono-num">{formatEtb(wallet?.balance ?? 0)}</div>
        </div>
        <div className="bg-emerald-50 dark:bg-gradient-to-br dark:from-emerald-950/30 dark:to-[#0E131F] border border-emerald-200 dark:border-emerald-500/25 rounded-md p-5 shadow-sm">
          <div className="text-[11px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300/80 font-semibold">{t(locale, "spendable")}</div>
          <div className="text-2xl font-black text-emerald-700 dark:text-emerald-400 mt-1.5 font-mono-num">{formatEtb(wallet?.spendable ?? 0)}</div>
        </div>
        <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-5 shadow-sm">
          <div className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5 font-semibold">
            <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> {t(locale, "locked")}
          </div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1.5 font-mono-num">{formatEtb(wallet?.lockedBalance ?? 0)}</div>
        </div>
      </div>

      {/* Cashier Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Deposit */}
        <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-6 space-y-4 shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded bg-emerald-100 dark:bg-emerald-500/15 border border-emerald-300 dark:border-emerald-500/30 flex items-center justify-center">
                <ArrowDownLeft className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              </span>
              {t(locale, "depositTitle")}
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Min 10 ETB</span>
          </div>

          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-2 font-semibold">{t(locale, "provider")}</label>
            <div className="grid grid-cols-3 gap-2">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setProvider(p.id)}
                  className={`py-2.5 px-2 rounded text-xs font-bold border transition ${
                    provider === p.id
                      ? `${p.badge} ring-1 ring-slate-400 dark:ring-white/20`
                      : "bg-slate-50 dark:bg-[#07090F] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/[0.07] hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1.5 font-semibold">{t(locale, "amountEtb")}</label>
            <div className="flex gap-2">
              <input
                type="number"
                value={depEtb}
                onChange={(e) => setDepEtb(e.target.value)}
                className="flex-1 bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3.5 py-2.5 text-sm text-slate-900 dark:text-white font-mono-num focus:outline-none focus:border-emerald-500"
              />
              {[100, 500, 1000].map((v) => (
                <button
                  key={v}
                  onClick={() => setDepEtb(String(v))}
                  className="px-3 rounded bg-slate-100 dark:bg-[#141B2D] border border-slate-300 dark:border-white/10 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white font-mono-num"
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={handleCreateDeposit}
            className="w-full py-3 rounded bg-gradient-to-r from-emerald-500 to-emerald-400 hover:brightness-105 text-slate-950 font-extrabold text-sm transition shadow-sm"
          >
            {t(locale, "createDeposit")}
          </button>

          {activeDeposit && (
            <div className="bg-amber-50 dark:bg-[#141B2D] border border-amber-400 dark:border-[#F5B82E]/50 rounded-md p-4 space-y-3 text-xs">
              <div className="font-bold text-amber-800 dark:text-[#F5B82E]">
                Transfer {formatEtb(activeDeposit.claimedAmount)} via {activeDeposit.paymentAccount?.provider?.toUpperCase()}
              </div>
              <div className="space-y-2 bg-white dark:bg-[#07090F] p-3 rounded border border-slate-200 dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Account:</span>
                  <button
                    onClick={() => copyText("acc", activeDeposit.paymentAccount?.accountNumber)}
                    className="font-mono-num font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5"
                  >
                    {activeDeposit.paymentAccount?.accountNumber}
                    {copiedField === "acc" ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Name:</span>
                  <span className="text-slate-800 dark:text-slate-200 font-semibold">{activeDeposit.paymentAccount?.accountName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Note Code:</span>
                  <button
                    onClick={() => copyText("ref", activeDeposit.paymentRefCode)}
                    className="font-mono-num font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5"
                  >
                    {activeDeposit.paymentRefCode}
                    {copiedField === "ref" ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                  </button>
                </div>
              </div>
              <input
                placeholder={t(locale, "bankRefLabel")}
                value={bankRef}
                onChange={(e) => setBankRef(e.target.value)}
                className="w-full bg-white dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#F5B82E]"
              />
              <button
                onClick={() => handleProof(activeDeposit.id)}
                className="w-full py-2.5 rounded bg-[#F5B82E] text-slate-950 font-extrabold"
              >
                {t(locale, "submitProof")}
              </button>
            </div>
          )}

          {deposits.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
              {deposits.slice(0, 4).map((d) => (
                <div key={d.id} className="flex items-center justify-between text-xs bg-slate-50 dark:bg-[#07090F] px-3.5 py-2.5 rounded border border-slate-200 dark:border-white/[0.05]">
                  <span className="font-mono-num text-slate-800 dark:text-slate-200">
                    {formatEtb(d.claimedAmount)} <span className="text-slate-500">({d.paymentRefCode})</span>
                  </span>
                  <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-[#F5B82E]/15 dark:text-[#F5B82E]">
                    {d.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Withdraw */}
        <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-6 space-y-4 shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded bg-amber-100 dark:bg-[#F5B82E]/15 border border-amber-300 dark:border-[#F5B82E]/30 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4 text-amber-700 dark:text-[#F5B82E]" />
              </span>
              {t(locale, "withdrawTitle")}
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Min 50 ETB</span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {PROVIDERS.map((p) => (
              <button
                key={p.id}
                onClick={() => setWProvider(p.id)}
                className={`py-2.5 px-2 rounded text-xs font-bold border transition ${
                  wProvider === p.id
                    ? `${p.badge} ring-1 ring-slate-400 dark:ring-white/20`
                    : "bg-slate-50 dark:bg-[#07090F] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/[0.07] hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>

          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1.5 font-semibold">{t(locale, "amountEtb")}</label>
            <input
              type="number"
              value={wEtb}
              onChange={(e) => setWEtb(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3.5 py-2.5 text-sm text-slate-900 dark:text-white font-mono-num focus:outline-none focus:border-[#F5B82E]"
            />
          </div>

          <input
            placeholder={t(locale, "destAccount")}
            value={wAccount}
            onChange={(e) => setWAccount(e.target.value)}
            className="w-full bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#F5B82E]"
          />
          <input
            placeholder={t(locale, "destName")}
            value={wName}
            onChange={(e) => setWName(e.target.value)}
            className="w-full bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#F5B82E]"
          />

          <button
            onClick={handleWithdraw}
            className="w-full py-3 rounded bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 text-slate-950 font-extrabold text-sm transition shadow-sm"
          >
            {t(locale, "requestWithdraw")}
          </button>

          {withdrawals.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
              {withdrawals.slice(0, 4).map((w) => (
                <div key={w.id} className="flex items-center justify-between text-xs bg-slate-50 dark:bg-[#07090F] px-3.5 py-2.5 rounded border border-slate-200 dark:border-white/[0.05]">
                  <span className="font-mono-num text-slate-800 dark:text-slate-200">{formatEtb(w.amount)} → {w.destinationProvider.toUpperCase()}</span>
                  <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400">
                    {w.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-6 shadow-sm dark:shadow-xl">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
          <History className="w-4 h-4 text-amber-600 dark:text-[#F5B82E]" />
          {t(locale, "ledgerTitle")}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-2.5 pr-4">Type</th>
                <th className="py-2.5 pr-4">Entry</th>
                <th className="py-2.5 pr-4">Amount</th>
                <th className="py-2.5 pr-4">Balance After</th>
                <th className="py-2.5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
              {txs.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                  <td className="py-3 pr-4 uppercase font-bold text-slate-800 dark:text-slate-200">{tx.type}</td>
                  <td className="py-3 pr-4">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        tx.direction === "CREDIT"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400"
                          : "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-400"
                      }`}
                    >
                      {tx.direction}
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono-num font-semibold text-slate-900 dark:text-white">{formatEtb(tx.amount)}</td>
                  <td className="py-3 pr-4 font-mono-num text-slate-600 dark:text-slate-300">{formatEtb(tx.balanceAfter)}</td>
                  <td className="py-3 text-slate-500 font-mono-num">{new Date(tx.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
