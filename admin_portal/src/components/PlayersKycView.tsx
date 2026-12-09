"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Eye, Search, UserCog, X } from "lucide-react";
import { apiFetch, formatEtb, hasPerm, StaffSession } from "@/lib/api";

interface PlayerRow {
  id: string;
  phone: string;
  status: string;
  kycLevel: number;
  referralCode: string | null;
  riskScore: number;
  balance: number;
  lockedBalance: number;
  demoBalance: number;
  createdAt: string;
}

interface KycRow {
  id: string;
  userId: string;
  userPhone: string;
  type: string;
  storageKey: string;
  status: string;
  kycLevel: number;
  createdAt: string;
}

export function PlayersKycView({ token, staff, onToast }: { token: string; staff: StaffSession; onToast: (m: string, e?: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [kyc, setKyc] = useState<KycRow[]>([]);
  const [selectedLedger, setSelectedLedger] = useState<{
    phone: string;
    drift: { ok: boolean; drift: number };
    items: Array<{ id: string; type: string; direction: string; amount: number; balanceAfter: number; createdAt: string }>;
  } | null>(null);

  const canManage = hasPerm(staff, "users.manage");
  const canKyc = hasPerm(staff, "kyc.review");
  const canLedger = hasPerm(staff, "ledger.view");

  const load = useCallback(async () => {
    try {
      const pRes = await apiFetch<{ items: PlayerRow[] }>(`/admin/players?q=${encodeURIComponent(query)}`, { token });
      setPlayers(pRes.items);
      if (canKyc) {
        const kRes = await apiFetch<{ items: KycRow[] }>("/admin/kyc", { token });
        setKyc(kRes.items);
      }
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, query, canKyc, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const updatePlayer = async (id: string, patch: { status?: string; kycLevel?: number }) => {
    try {
      await apiFetch(`/admin/players/${id}`, { method: "PATCH", token, body: JSON.stringify(patch) });
      onToast("Player updated");
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const reviewKyc = async (id: string, action: "approve" | "reject") => {
    try {
      await apiFetch(`/admin/kyc/${id}/review`, {
        method: "POST",
        token,
        body: JSON.stringify({ action, reason: action === "reject" ? "Document unreadable" : undefined }),
      });
      onToast(`KYC ${action}d`);
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const inspectLedger = async (p: PlayerRow) => {
    try {
      const res = await apiFetch<{
        drift: { ok: boolean; drift: number };
        items: Array<{ id: string; type: string; direction: string; amount: number; balanceAfter: number; createdAt: string }>;
      }>(`/admin/players/${p.id}/ledger`, { token });
      setSelectedLedger({ phone: p.phone, ...res });
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <UserCog className="w-5 h-5 text-[#F5B82E]" /> Players &amp; KYC Verification
          </h2>
          <p className="text-xs text-slate-400">Inspect player wallets, verify wallet-to-ledger drift, manage status &amp; review KYC documents.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              placeholder="Search phone or referral..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="bg-[#0E131F] border border-white/10 rounded pl-8 pr-3 py-2 text-xs text-white w-56"
            />
          </div>
          <button onClick={load} className="px-3 py-2 rounded bg-[#F5B82E] text-slate-950 text-xs font-extrabold">
            Search
          </button>
        </div>
      </div>

      {/* Players Table */}
      <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="text-[10px] uppercase text-slate-400 border-b border-white/[0.08]">
            <tr>
              <th className="py-2 pr-3">Phone / Referral</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">KYC</th>
              <th className="py-2 pr-3">Real Balance</th>
              <th className="py-2 pr-3">Locked</th>
              <th className="py-2 pr-3">Demo</th>
              <th className="py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {players.map((p) => (
              <tr key={p.id}>
                <td className="py-2.5 pr-3">
                  <div className="font-mono-num font-bold text-white">{p.phone}</div>
                  <div className="text-[10px] text-slate-500 font-mono-num">Ref: {p.referralCode || "-"}</div>
                </td>
                <td className="py-2.5 pr-3">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${p.status === "active" ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}>
                    {p.status}
                  </span>
                </td>
                <td className="py-2.5 pr-3 font-mono-num">Tier {p.kycLevel}</td>
                <td className="py-2.5 pr-3 font-mono-num font-bold text-emerald-400">{formatEtb(p.balance)}</td>
                <td className="py-2.5 pr-3 font-mono-num text-amber-300">{formatEtb(p.lockedBalance)}</td>
                <td className="py-2.5 pr-3 font-mono-num text-slate-400">{formatEtb(p.demoBalance)}</td>
                <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                  {canLedger && (
                    <button
                      onClick={() => inspectLedger(p)}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-[10px] font-bold inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" /> Ledger
                    </button>
                  )}
                  {canManage && (
                    <button
                      onClick={() => updatePlayer(p.id, { status: p.status === "active" ? "suspended" : "active" })}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                        p.status === "active" ? "bg-rose-500/15 text-rose-300" : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {p.status === "active" ? "Suspend" : "Activate"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Player Ledger Inspector */}
      {selectedLedger && (
        <div className="bg-[#0E131F] border border-[#F5B82E]/30 rounded-md p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-white">Wallet Ledger Inspector · {selectedLedger.phone}</div>
              <div className="text-xs text-slate-400">
                Drift Check:{" "}
                <strong className={selectedLedger.drift.ok ? "text-emerald-400" : "text-rose-400"}>
                  {selectedLedger.drift.ok ? "OK (0.00 ETB)" : `${selectedLedger.drift.drift} cents`}
                </strong>
              </div>
            </div>
            <button onClick={() => setSelectedLedger(null)} className="text-xs px-3 py-1 rounded-lg bg-white/5 text-slate-300">
              Close
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1.5">
            {selectedLedger.items.map((l) => (
              <div key={l.id} className="bg-[#07090F] px-3 py-2 rounded flex items-center justify-between text-xs font-mono-num">
                <span>
                  <strong className="text-white uppercase">{l.type}</strong> · {l.direction}
                </span>
                <span className={l.direction === "CREDIT" ? "text-emerald-400" : "text-rose-400"}>
                  {l.direction === "CREDIT" ? "+" : "-"}
                  {formatEtb(l.amount)} (bal: {formatEtb(l.balanceAfter)})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KYC Queue */}
      {canKyc && (
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">KYC Document Submissions ({kyc.length})</div>
          {kyc.length === 0 ? (
            <div className="text-xs text-slate-500">No KYC submissions found.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {kyc.map((k) => (
                <div key={k.id} className="bg-[#07090F] border border-white/[0.06] rounded p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-white font-mono-num">{k.userPhone}</div>
                    <div className="text-[11px] text-slate-400">
                      {k.type}: <strong className="text-slate-200">{k.storageKey}</strong> ·{" "}
                      <span className="uppercase text-[#F5B82E]">{k.status}</span>
                    </div>
                  </div>
                  {k.status === "pending" && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => reviewKyc(k.id, "approve")}
                        className="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                        title="Approve"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => reviewKyc(k.id, "reject")}
                        className="p-2 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                        title="Reject"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
