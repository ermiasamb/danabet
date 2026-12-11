"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, History, KeyRound, Save, Settings, ShieldAlert } from "lucide-react";
import { apiFetch, downloadCsv, formatEtb, StaffSession } from "@/lib/api";

interface ReportData {
  deposits: { count: number; total: number; commission: number };
  withdrawals: { count: number; total: number; commission: number };
  bingo: { ticketSales: number; prizesPaid: number; ggr: number };
  lucky50?: { ticketSales: number; prizesPaid: number; ggr: number };
  hilo?: { sessions: number; wagered: number; paid: number; ggr: number };
  casino: { count: number; totalBet: number; totalWin: number; ggr: number };
  byTxType: Array<{ type: string; txCount: number; volume: number }>;
}

export function ReportsView({ token, onToast }: { token: string; onToast: (m: string, e?: boolean) => void }) {
  const [data, setData] = useState<ReportData | null>(null);

  useEffect(() => {
    apiFetch<ReportData>("/admin/reports", { token })
      .then(setData)
      .catch((e) => onToast((e as Error).message, true));
  }, [token, onToast]);

  if (!data) return <div className="p-6 text-xs text-slate-400">Loading financial &amp; GGR reports...</div>;

  const totalGgr =
    data.bingo.ggr + (data.lucky50?.ggr ?? 0) + (data.hilo?.ggr ?? 0) + data.casino.ggr;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#F5B82E]" /> Financial &amp; GGR Reports
          </h2>
          <p className="text-xs text-slate-400">Gross Gaming Revenue across Bingo, Lucky 50, Hi-Lo, and Casino plus cash-flow reconciliation.</p>
        </div>
        <button
          onClick={() => downloadCsv(`danabet-ggr-report-${new Date().toISOString().slice(0, 10)}.csv`, data.byTxType)}
          className="px-3.5 py-2 rounded bg-[#F5B82E] text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" /> Export CSV
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
          <div className="text-xs text-slate-400">Combined GGR</div>
          <div className="text-xl font-black text-[#F5B82E] font-mono-num mt-1">{formatEtb(totalGgr)}</div>
        </div>
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
          <div className="text-xs text-slate-400">Bingo GGR</div>
          <div className="text-xl font-black text-emerald-400 font-mono-num mt-1">{formatEtb(data.bingo.ggr)}</div>
          <div className="text-[10px] text-slate-500 mt-1">Sales: {formatEtb(data.bingo.ticketSales)}</div>
        </div>
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
          <div className="text-xs text-slate-400">Lucky 50 GGR</div>
          <div className="text-xl font-black text-amber-400 font-mono-num mt-1">{formatEtb(data.lucky50?.ggr ?? 0)}</div>
          <div className="text-[10px] text-slate-500 mt-1">Sales: {formatEtb(data.lucky50?.ticketSales ?? 0)}</div>
        </div>
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
          <div className="text-xs text-slate-400">Hi-Lo Real GGR</div>
          <div className="text-xl font-black text-violet-400 font-mono-num mt-1">{formatEtb(data.hilo?.ggr ?? 0)}</div>
          <div className="text-[10px] text-slate-500 mt-1">{data.hilo?.sessions ?? 0} hands · Vol: {formatEtb(data.hilo?.wagered ?? 0)}</div>
        </div>
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
          <div className="text-xs text-slate-400">Casino GGR</div>
          <div className="text-xl font-black text-sky-400 font-mono-num mt-1">{formatEtb(data.casino.ggr)}</div>
          <div className="text-[10px] text-slate-500 mt-1">{data.casino.count} bets · Vol: {formatEtb(data.casino.totalBet)}</div>
        </div>
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
          <div className="text-xs text-slate-400">Net Cash Flow (Dep - Wd)</div>
          <div className="text-xl font-black text-white font-mono-num mt-1">
            {formatEtb(data.deposits.total - data.withdrawals.total)}
          </div>
          <div className="text-[10px] text-slate-500 mt-1">
            {data.deposits.count} dep / {data.withdrawals.count} wd
          </div>
        </div>
      </div>

      <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
        <div className="text-sm font-bold text-white">Ledger Volume by Transaction Type</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase text-slate-400 border-b border-white/[0.08]">
              <tr>
                <th className="py-2">Transaction Type</th>
                <th className="py-2">Count</th>
                <th className="py-2 text-right">Volume (ETB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] font-mono-num">
              {data.byTxType.map((row) => (
                <tr key={row.type}>
                  <td className="py-2.5 font-bold uppercase text-white">{row.type}</td>
                  <td className="py-2.5 text-slate-300">{row.txCount}</td>
                  <td className="py-2.5 text-right text-[#F5B82E] font-bold">{formatEtb(row.volume)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface SettingVersion {
  id: string;
  key: string;
  value: string;
  createdBy: string | null;
  createdAt: string;
}

const KNOWN_CONFIG_FIELDS: Array<{ key: string; label: string; type: "boolean" | "number"; help: string }> = [
  { key: "compliance.age_gate_18_plus", label: "18+ Age Gate Enforcement", type: "boolean", help: "Require players to confirm 18+ age during registration" },
  { key: "compliance.responsible_gambling_enabled", label: "Responsible Gambling Controls", type: "boolean", help: "Allow players to trigger 7-day self-exclusion cool-offs" },
  { key: "compliance.kyc_withdrawal_threshold_santim", label: "KYC Withdrawal Threshold (santim)", type: "number", help: "100,000 santim = 1,000 ETB" },
  { key: "payments.min_deposit_santim", label: "Minimum Deposit (santim)", type: "number", help: "1,000 santim = 10 ETB" },
  { key: "payments.max_deposit_santim", label: "Maximum Deposit (santim)", type: "number", help: "5,000,000 santim = 50,000 ETB" },
  { key: "payments.min_withdrawal_santim", label: "Minimum Withdrawal (santim)", type: "number", help: "5,000 santim = 50 ETB" },
  { key: "payments.max_withdrawal_santim", label: "Maximum Withdrawal (santim)", type: "number", help: "2,000,000 santim = 20,000 ETB" },
  { key: "payments.agent_deposit_commission_bps", label: "Agent Deposit Commission (BPS)", type: "number", help: "500 bps = 5.00%" },
  { key: "bingo.house_bps", label: "Bingo Default House Rake (BPS)", type: "number", help: "1500 bps = 15.00%" },
];

export function SettingsView({ token, staff, onToast }: { token: string; staff: StaffSession; onToast: (m: string, e?: boolean) => void }) {
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [versions, setVersions] = useState<SettingVersion[]>([]);
  const [customKey, setCustomKey] = useState("");
  const [customJson, setCustomJson] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ settings: Record<string, unknown>; versions: SettingVersion[] }>("/admin/settings", { token });
      setSettings(res.settings);
      setVersions(res.versions);
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const saveSetting = async (key: string, value: unknown) => {
    try {
      await apiFetch("/admin/settings", {
        method: "PUT",
        token,
        body: JSON.stringify({ key, value }),
      });
      onToast(`Saved setting "${key}"`);
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#F5B82E]" /> System Configuration &amp; Versioned Policies
          </h2>
          <p className="text-xs text-slate-400">
            Advanced platform thresholds &amp; compliance controls ({staff.role.toUpperCase()}). Every update creates an immutable SettingVersion record.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {KNOWN_CONFIG_FIELDS.map((f) => {
          const current = settings[f.key];
          return (
            <div key={f.key} className="bg-[#0E131F] border border-white/[0.08] rounded-md p-4 space-y-2.5">
              <div>
                <div className="text-xs font-bold text-white">{f.label}</div>
                <div className="text-[10px] text-slate-400">{f.help}</div>
              </div>
              {f.type === "boolean" ? (
                <div className="flex items-center justify-between pt-1">
                  <span className="font-mono-num text-xs text-[#F5B82E]">{String(Boolean(current))}</span>
                  <button
                    onClick={() => saveSetting(f.key, !Boolean(current))}
                    className={`px-3 py-1.5 rounded text-xs font-bold ${
                      current ? "bg-rose-500/20 text-rose-300" : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {current ? "Disable" : "Enable"}
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={Number(current ?? 0)}
                    onChange={(e) => setSettings((prev) => ({ ...prev, [f.key]: Number(e.target.value) }))}
                    className="flex-1 bg-[#07090F] border border-white/10 rounded px-3 py-1.5 text-xs font-mono-num text-white"
                  />
                  <button
                    onClick={() => saveSetting(f.key, Number(settings[f.key] ?? 0))}
                    className="px-3 py-1.5 rounded bg-[#F5B82E] text-slate-950 text-xs font-extrabold inline-flex items-center gap-1"
                  >
                    <Save className="w-3 h-3" /> Save
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Custom JSON Policy Editor */}
      <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
        <div className="text-sm font-bold text-white">Custom Policy Key (JSON)</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            placeholder="policy_key"
            value={customKey}
            onChange={(e) => setCustomKey(e.target.value)}
            className="bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white"
          />
          <input
            placeholder='{"enabled": true}'
            value={customJson}
            onChange={(e) => setCustomJson(e.target.value)}
            className="bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white"
          />
          <button
            onClick={() => {
              try {
                const parsed = JSON.parse(customJson);
                saveSetting(customKey, parsed);
              } catch {
                onToast("Invalid JSON value", true);
              }
            }}
            className="py-2 rounded bg-emerald-500 text-slate-950 text-xs font-extrabold"
          >
            Save Policy
          </button>
        </div>
      </div>

      {/* Setting Version History */}
      <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
        <div className="text-sm font-bold text-white flex items-center gap-1.5">
          <History className="w-4 h-4 text-[#F5B82E]" /> Configuration Change History ({versions.length})
        </div>
        <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
          {versions.map((v) => (
            <div key={v.id} className="bg-[#07090F] border border-white/[0.06] rounded px-3 py-2 flex items-center justify-between text-xs font-mono-num">
              <span>
                <strong className="text-white">{v.key}</strong> = <span className="text-[#F5B82E]">{v.value}</span>
              </span>
              <span className="text-[10px] text-slate-500">{new Date(v.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AuditAndSecurityView({
  token,
  staff,
  onStaffUpdate,
  onToast,
}: {
  token: string;
  staff: StaffSession;
  onStaffUpdate: (s: StaffSession) => void;
  onToast: (m: string, e?: boolean) => void;
}) {
  const [filter, setFilter] = useState("");
  const [logs, setLogs] = useState<Array<{ id: string; actorType: string; actorId: string | null; action: string; entityType: string | null; entityId: string | null; ipAddress: string | null; createdAt: string }>>([]);
  const [riskEvents, setRiskEvents] = useState<Array<{ id: string; type: string; severity: string; createdAt: string }>>([]);
  const [auditChain, setAuditChain] = useState<{ valid: boolean; checked: number; legacyUnchained: number; reason?: string } | null>(null);
  const [cacheStats, setCacheStats] = useState<{ entries: number; hitRatePct: number; hits: number; misses: number } | null>(null);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        logs: typeof logs;
        riskEvents: typeof riskEvents;
        auditChain?: typeof auditChain;
        cacheStats?: typeof cacheStats;
      }>(`/admin/audit?action=${encodeURIComponent(filter)}`, { token });
      setLogs(res.logs);
      setRiskEvents(res.riskEvents);
      if (res.auditChain) setAuditChain(res.auditChain);
      if (res.cacheStats) setCacheStats(res.cacheStats);
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, filter, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const setup2fa = async () => {
    try {
      const res = await apiFetch<{ secret: string }>("/staff/2fa/setup", { method: "POST", token });
      setTotpSecret(res.secret);
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const enable2fa = async () => {
    try {
      await apiFetch("/staff/2fa/enable", {
        method: "POST",
        token,
        body: JSON.stringify({ code: totpCode }),
      });
      onStaffUpdate({ ...staff, totpEnabled: true });
      setTotpSecret(null);
      setTotpCode("");
      onToast("2FA TOTP enabled for your staff account");
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-[#F5B82E]" /> Audit Logs, Risk Monitor &amp; Staff 2FA
        </h2>
        <p className="text-xs text-slate-400">Immutable SHA-256 hash-chained compliance logs, security risk events, and staff TOTP enrollment.</p>
      </div>

      {auditChain && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className={`bg-[#0E131F] border rounded-sm p-4 ${auditChain.valid ? "border-emerald-500/35" : "border-rose-500/50"}`}>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Tamper-Evident Audit Hash Chain</div>
            <div className={`text-sm font-black mt-1 ${auditChain.valid ? "text-emerald-400" : "text-rose-400"}`}>
              {auditChain.valid ? "VERIFIED INTACT" : `TAMPER ALERT: ${auditChain.reason}`}
            </div>
            <div className="text-[10px] font-mono-num text-slate-400 mt-0.5">
              Chained rows verified: {auditChain.checked} · Legacy pre-chain rows: {auditChain.legacyUnchained}
            </div>
          </div>
          {cacheStats && (
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Backend Hot-Path Cache</div>
              <div className="text-sm font-black text-[#F5B82E] font-mono-num mt-1">
                {cacheStats.hitRatePct}% Hit Rate ({cacheStats.entries} entries)
              </div>
              <div className="text-[10px] font-mono-num text-slate-400 mt-0.5">
                Hits: {cacheStats.hits} · Misses: {cacheStats.misses}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Staff 2FA Enrollment Card */}
      <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-[#F5B82E]" /> Account 2FA Status:{" "}
            <span className={staff.totpEnabled ? "text-emerald-400" : "text-amber-300"}>
              {staff.totpEnabled ? "ENABLED" : "NOT CONFIGURED"}
            </span>
          </div>
          <div className="text-xs text-slate-400">Protect privileged admin actions with Google Authenticator / Authy TOTP.</div>
        </div>
        {!staff.totpEnabled && !totpSecret && (
          <button onClick={setup2fa} className="px-4 py-2 rounded bg-[#F5B82E] text-slate-950 text-xs font-extrabold">
            Configure 2FA TOTP
          </button>
        )}
        {totpSecret && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono-num bg-[#07090F] px-3 py-1.5 rounded-lg border border-white/10 text-[#F5B82E]">
              Secret: {totpSecret}
            </span>
            <input
              placeholder="6-digit code"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              className="bg-[#07090F] border border-white/10 rounded px-3 py-1.5 text-xs font-mono-num text-white w-28"
            />
            <button onClick={enable2fa} className="px-3 py-1.5 rounded bg-emerald-500 text-slate-950 text-xs font-extrabold">
              Activate
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-bold text-white">Immutable Audit Log ({logs.length})</div>
            <div className="flex gap-2">
              <input
                placeholder="Filter action (e.g. rbac, kyc)..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="bg-[#07090F] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
              <button onClick={load} className="px-3 py-1.5 rounded bg-[#F5B82E] text-slate-950 text-xs font-extrabold">
                Filter
              </button>
            </div>
          </div>
          <div className="max-h-96 overflow-y-auto space-y-1.5 pr-1">
            {logs.map((l) => (
              <div key={l.id} className="bg-[#07090F] border border-white/[0.06] rounded px-3 py-2 flex items-center justify-between text-xs font-mono-num">
                <div>
                  <span className="font-bold text-[#F5B82E]">{l.action}</span>{" "}
                  <span className="text-slate-400">
                    ({l.actorType}:{l.actorId?.slice(0, 8) || "sys"}) → {l.entityType || "-"}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500">{new Date(l.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">Risk Events ({riskEvents.length})</div>
          {riskEvents.length === 0 ? (
            <div className="text-xs text-slate-500">No risk events detected.</div>
          ) : (
            <div className="max-h-96 overflow-y-auto space-y-1.5">
              {riskEvents.map((r) => (
                <div key={r.id} className="bg-[#07090F] border border-white/[0.06] rounded p-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="font-bold text-white">{r.type}</span>
                    <span className="text-rose-400 uppercase font-bold">{r.severity}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono-num">{new Date(r.createdAt).toLocaleString()}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
