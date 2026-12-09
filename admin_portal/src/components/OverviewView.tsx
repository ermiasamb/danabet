"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  Download,
  Filter,
  Layers,
  RefreshCw,
  ShieldAlert,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { apiFetch, downloadCsv, formatEtb } from "@/lib/api";

interface TimeSeriesPoint {
  bucket: string;
  rawBucket: string;
  deposits: number;
  withdrawals: number;
  bingoGgr: number;
  casinoGgr: number;
  ggr: number;
}

interface OverviewData {
  filters: { range: string; product: string; provider: string };
  users: number;
  newUsersInRange: number;
  activeAgents: number;
  depositsPending: number;
  withdrawalsPending: number;
  kycPending: number;
  confirmedDepositsSum: number;
  confirmedDepositsCount: number;
  paidWithdrawalsSum: number;
  paidWithdrawalsCount: number;
  bingoSales: number;
  bingoPrizes: number;
  bingoGgr: number;
  casinoBets: number;
  casinoWins: number;
  casinoGgr: number;
  totalGgr: number;
  houseRevenue: number;
  zeroSum: { balanced: boolean; totalDebits: number; totalCredits: number };
  timeSeries: TimeSeriesPoint[];
  channelBreakdown: Array<{ provider: string; count: number; amount: number }>;
  kycBreakdown: Array<{ kycLevel: number; status: string; count: number }>;
  agentPerformance: Array<{ id: string; displayName: string; status: string; floatLimit: number; currentUnsettledAmount: number; depositsVolume: number }>;
  topPlayers: Array<{ id: string; phone: string; kycLevel: number; status: string; balance: number; casinoBet: number; bingoCards: number }>;
  activeBingoRounds: Array<{ id: string; status: string; pool: number; playerCount: number; templateName: string }>;
  recentAudit: Array<{ id: string; actorType: string; actorId: string | null; action: string; entityType: string | null; createdAt: string }>;
  riskEvents: Array<{ id: string; userId: string | null; type: string; severity: string; createdAt: string }>;
}

interface DrilldownData {
  metric: string;
  title: string;
  items: Array<Record<string, unknown>>;
}

export function OverviewView({
  token,
  onNavigate,
  onToast,
}: {
  token: string;
  onNavigate?: (section: "finance" | "players" | "agents" | "ledger" | "games" | "reports" | "audit") => void;
  onToast: (m: string, e?: boolean) => void;
}) {
  const [range, setRange] = useState<"24h" | "7d" | "30d" | "all">("30d");
  const [product, setProduct] = useState<"all" | "bingo" | "casino">("all");
  const [provider, setProvider] = useState<string>("all");
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredBucket, setHoveredBucket] = useState<TimeSeriesPoint | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownData | null>(null);
  const [drillLoading, setDrillLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ range, product, provider }).toString();
      const res = await apiFetch<OverviewData>(`/admin/overview?${qs}`, { token });
      setData(res);
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setLoading(false);
    }
  }, [token, range, product, provider, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const openDrilldown = async (metric: string, opts?: { provider?: string; bucket?: string }) => {
    setDrillLoading(true);
    try {
      const qs = new URLSearchParams({
        metric,
        ...(opts?.provider ? { provider: opts.provider } : {}),
        ...(opts?.bucket ? { bucket: opts.bucket } : {}),
      }).toString();
      const res = await apiFetch<DrilldownData>(`/admin/drilldown?${qs}`, { token });
      setDrilldown(res);
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setDrillLoading(false);
    }
  };

  if (loading && !data) {
    return <div className="p-8 text-sm text-slate-400">Loading executive analytics...</div>;
  }
  if (!data) return null;

  const maxSeriesVal = Math.max(
    100,
    ...data.timeSeries.map((d) => Math.max(d.deposits, d.withdrawals, Math.abs(d.ggr))),
  );
  const totalChannelAmount = Math.max(1, data.channelBreakdown.reduce((s, c) => s + c.amount, 0));
  const totalGgrAbs = Math.max(1, Math.abs(data.bingoGgr) + Math.abs(data.casinoGgr));
  const bingoSharePct = Math.round((Math.max(0, data.bingoGgr) / totalGgrAbs) * 100);
  const casinoSharePct = 100 - bingoSharePct;

  return (
    <div className="space-y-5">
      {/* Header + Filter Controls */}
      <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-white">Executive Operations &amp; Analytics</h2>
          <p className="text-xs text-slate-400">Filter by timeframe, product vertical, or payment provider. Click any metric or chart element to drill down.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-[#07090F] border border-white/10 rounded p-0.5 text-[11px]">
            <Filter className="w-3 h-3 text-slate-400 ml-1.5 mr-0.5" />
            {(["24h", "7d", "30d", "all"] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 rounded font-bold uppercase transition ${
                  range === r ? "bg-[#F5B82E] text-slate-950" : "text-slate-400 hover:text-white"
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <select
            value={product}
            onChange={(e) => setProduct(e.target.value as typeof product)}
            className="bg-[#07090F] border border-white/10 rounded px-2.5 py-1.5 text-xs font-semibold text-white"
          >
            <option value="all">All Products</option>
            <option value="bingo">75-Ball Bingo</option>
            <option value="casino">Casino Slots</option>
          </select>

          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            className="bg-[#07090F] border border-white/10 rounded px-2.5 py-1.5 text-xs font-semibold text-white"
          >
            <option value="all">All Channels</option>
            <option value="telebirr">Telebirr</option>
            <option value="cbe">CBE</option>
            <option value="awash">Awash</option>
            <option value="abyssinia">Abyssinia</option>
            <option value="dashen">Dashen</option>
          </select>

          <button
            onClick={load}
            className="px-3 py-1.5 rounded bg-[#07090F] hover:bg-white/[0.05] border border-white/10 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Zero-sum integrity banner */}
      <div
        className={`rounded-md px-4 py-2.5 border flex flex-wrap items-center justify-between gap-3 ${
          data.zeroSum.balanced
            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
            : "bg-rose-500/15 border-rose-500/40 text-rose-200"
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-bold">
          {data.zeroSum.balanced ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <AlertCircle className="w-4 h-4 text-rose-400" />}
          <span>
            Double-Entry Ledger Zero-Sum Proof: {data.zeroSum.balanced ? "BALANCED (0.00 ETB drift)" : "IMBALANCE DETECTED"}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs font-mono-num text-slate-300">
          <span>Debits: {formatEtb(data.zeroSum.totalDebits)} · Credits: {formatEtb(data.zeroSum.totalCredits)}</span>
          {onNavigate && (
            <button onClick={() => onNavigate("ledger")} className="underline font-bold hover:text-white">
              Inspect Ledger
            </button>
          )}
        </div>
      </div>

      {/* Clickable Drill-Down KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          onClick={() => openDrilldown("players")}
          className="text-left bg-[#0E131F] hover:border-[#F5B82E]/50 border border-white/[0.08] rounded-md p-3.5 space-y-1.5 transition"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Players</span>
            <Users className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-lg font-black text-white font-mono-num">{data.users.toLocaleString()}</div>
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>+{data.newUsersInRange} in range</span>
            <ArrowUpRight className="w-3 h-3 text-[#F5B82E]" />
          </div>
        </button>

        <button
          onClick={() => openDrilldown("deposits", { provider })}
          className="text-left bg-[#0E131F] hover:border-[#F5B82E]/50 border border-white/[0.08] rounded-md p-3.5 space-y-1.5 transition"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Confirmed Deposits</span>
            <Wallet className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-emerald-400 font-mono-num">{formatEtb(data.confirmedDepositsSum)}</div>
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>{data.confirmedDepositsCount} confirmed · {data.depositsPending} pending</span>
            <ArrowUpRight className="w-3 h-3 text-[#F5B82E]" />
          </div>
        </button>

        <button
          onClick={() => openDrilldown("withdrawals")}
          className="text-left bg-[#0E131F] hover:border-[#F5B82E]/50 border border-white/[0.08] rounded-md p-3.5 space-y-1.5 transition"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Paid Withdrawals</span>
            <Activity className="w-3.5 h-3.5 text-amber-300" />
          </div>
          <div className="text-lg font-black text-amber-300 font-mono-num">{formatEtb(data.paidWithdrawalsSum)}</div>
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>{data.paidWithdrawalsCount} paid · {data.withdrawalsPending} pending</span>
            <ArrowUpRight className="w-3 h-3 text-[#F5B82E]" />
          </div>
        </button>

        <button
          onClick={() => openDrilldown(product === "casino" ? "casino_ggr" : "bingo_ggr")}
          className="text-left bg-[#0E131F] hover:border-[#F5B82E]/50 border border-white/[0.08] rounded-md p-3.5 space-y-1.5 transition"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Filtered Net GGR</span>
            <Coins className="w-3.5 h-3.5 text-[#F5B82E]" />
          </div>
          <div className="text-lg font-black text-[#F5B82E] font-mono-num">{formatEtb(data.totalGgr)}</div>
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>House Bal: {formatEtb(data.houseRevenue)}</span>
            <ArrowUpRight className="w-3 h-3 text-[#F5B82E]" />
          </div>
        </button>

        <button
          onClick={() => (onNavigate ? onNavigate("finance") : openDrilldown("deposits"))}
          className="text-left bg-[#0E131F] hover:border-[#F5B82E]/50 border border-white/[0.08] rounded-md p-3.5 space-y-1.5 transition"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Pending Queue</span>
            <Layers className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="text-lg font-black text-white font-mono-num">
            {data.depositsPending + data.withdrawalsPending + data.kycPending}
          </div>
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>{data.kycPending} KYC · {data.withdrawalsPending} WD</span>
            <ArrowUpRight className="w-3 h-3 text-[#F5B82E]" />
          </div>
        </button>

        <button
          onClick={() => openDrilldown("risk")}
          className="text-left bg-[#0E131F] hover:border-[#F5B82E]/50 border border-white/[0.08] rounded-md p-3.5 space-y-1.5 transition"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Risk &amp; Agents</span>
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="text-lg font-black text-white font-mono-num">{data.activeAgents} Agents</div>
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>{data.riskEvents.length} risk signals</span>
            <ArrowUpRight className="w-3 h-3 text-[#F5B82E]" />
          </div>
        </button>
      </div>

      {/* Charts Row: Interactive Trend Chart + Product GGR Donut & Channel Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Time Series Dual-Bar + GGR Line SVG Chart */}
        <div className="xl:col-span-2 bg-[#0E131F] border border-white/[0.08] rounded-md p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-white">Cash-Flow &amp; GGR Trend ({range.toUpperCase()})</div>
              <div className="text-[11px] text-slate-400">
                {hoveredBucket
                  ? `${hoveredBucket.bucket} · Deposits: ${formatEtb(hoveredBucket.deposits)} · Withdrawals: ${formatEtb(hoveredBucket.withdrawals)} · Net GGR: ${formatEtb(hoveredBucket.ggr)}`
                  : "Hover a bucket for exact figures or click a bar to drill down into transactions."}
              </div>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-bold">
              <span className="flex items-center gap-1 text-emerald-400"><span className="w-2.5 h-2.5 bg-emerald-500 inline-block rounded-sm" /> Deposits</span>
              <span className="flex items-center gap-1 text-amber-300"><span className="w-2.5 h-2.5 bg-amber-400 inline-block rounded-sm" /> Withdrawals</span>
              <span className="flex items-center gap-1 text-[#F5B82E]"><span className="w-2.5 h-2.5 bg-[#F5B82E] inline-block rounded-sm" /> Net GGR</span>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg viewBox="0 0 680 210" className="w-full h-52 min-w-[460px]">
              {[0.25, 0.5, 0.75, 1].map((pct) => {
                const y = 175 - pct * 145;
                return (
                  <g key={pct}>
                    <line x1="40" y1={y} x2="665" y2={y} stroke="currentColor" className="text-slate-700/40" strokeDasharray="3 3" />
                    <text x="4" y={y + 3} fontSize="9" fill="#64748b">
                      {Math.round((maxSeriesVal * pct) / 100)}
                    </text>
                  </g>
                );
              })}
              <line x1="40" y1="175" x2="665" y2="175" stroke="currentColor" className="text-slate-600/60" />

              {data.timeSeries.map((pt, idx) => {
                const n = Math.max(1, data.timeSeries.length);
                const slotW = 620 / n;
                const cx = 45 + idx * slotW + slotW / 2;
                const barW = Math.min(18, slotW * 0.28);
                const depH = (pt.deposits / maxSeriesVal) * 145;
                const wdH = (pt.withdrawals / maxSeriesVal) * 145;
                const ggrY = 175 - (Math.max(0, pt.ggr) / maxSeriesVal) * 145;

                return (
                  <g
                    key={pt.rawBucket}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredBucket(pt)}
                    onMouseLeave={() => setHoveredBucket(null)}
                    onClick={() => openDrilldown("deposits", { bucket: pt.rawBucket })}
                  >
                    <rect x={cx - slotW / 2} y={20} width={slotW} height={155} fill="transparent" />
                    <rect x={cx - barW - 1} y={175 - depH} width={barW} height={Math.max(2, depH)} fill="#10b981" rx="2" opacity="0.88" />
                    <rect x={cx + 1} y={175 - wdH} width={barW} height={Math.max(2, wdH)} fill="#fbbf24" rx="2" opacity="0.85" />
                    <circle cx={cx} cy={ggrY} r="4" fill="#f5b82e" stroke="#07090f" strokeWidth="1.5" />
                    <text x={cx} y="194" textAnchor="middle" fontSize="9" fill="#94a3b8">
                      {pt.bucket.slice(-5)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Product Mix Donut + Payment Channel Breakdown */}
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-4 space-y-4">
          <div>
            <div className="text-sm font-bold text-white">GGR Vertical Split</div>
            <div className="flex items-center gap-4 mt-3">
              <svg viewBox="0 0 100 100" className="w-24 h-24 shrink-0">
                <circle cx="50" cy="50" r="36" fill="none" stroke="#1e293b" strokeWidth="14" />
                <circle
                  cx="50"
                  cy="50"
                  r="36"
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="14"
                  strokeDasharray={`${(bingoSharePct / 100) * 226.2} 226.2`}
                  transform="rotate(-90 50 50)"
                  className="cursor-pointer"
                  onClick={() => openDrilldown("bingo_ggr")}
                />
                <circle
                  cx="50"
                  cy="50"
                  r="36"
                  fill="none"
                  stroke="#f5b82e"
                  strokeWidth="14"
                  strokeDasharray={`${(casinoSharePct / 100) * 226.2} 226.2`}
                  strokeDashoffset={-((bingoSharePct / 100) * 226.2)}
                  transform="rotate(-90 50 50)"
                  className="cursor-pointer"
                  onClick={() => openDrilldown("casino_ggr")}
                />
                <text x="50" y="53" textAnchor="middle" fontSize="11" fontWeight="bold" fill="currentColor">
                  {bingoSharePct}%
                </text>
              </svg>
              <div className="flex-1 space-y-2 text-xs">
                <button onClick={() => openDrilldown("bingo_ggr")} className="w-full text-left p-2 rounded bg-[#07090F] hover:border-[#F5B82E]/40 border border-white/[0.06] flex justify-between">
                  <span className="text-emerald-400 font-bold">Bingo ({bingoSharePct}%)</span>
                  <span className="font-mono-num text-white">{formatEtb(data.bingoGgr)}</span>
                </button>
                <button onClick={() => openDrilldown("casino_ggr")} className="w-full text-left p-2 rounded bg-[#07090F] hover:border-[#F5B82E]/40 border border-white/[0.06] flex justify-between">
                  <span className="text-[#F5B82E] font-bold">Casino ({casinoSharePct}%)</span>
                  <span className="font-mono-num text-white">{formatEtb(data.casinoGgr)}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-white/[0.08] space-y-2">
            <div className="text-xs font-bold text-white">Deposit Volume by Channel (Click to Drill Down)</div>
            {data.channelBreakdown.length === 0 ? (
              <div className="text-xs text-slate-500">No confirmed deposits in selected range.</div>
            ) : (
              data.channelBreakdown.map((ch) => {
                const pct = Math.round((ch.amount / totalChannelAmount) * 100);
                return (
                  <button
                    key={ch.provider}
                    onClick={() => openDrilldown("channel", { provider: ch.provider })}
                    className="w-full text-left space-y-1 group"
                  >
                    <div className="flex justify-between text-[11px]">
                      <span className="uppercase font-bold text-slate-200 group-hover:text-[#F5B82E]">{ch.provider} ({ch.count})</span>
                      <span className="font-mono-num text-slate-300">{formatEtb(ch.amount)} · {pct}%</span>
                    </div>
                    <div className="h-2 w-full bg-[#07090F] rounded overflow-hidden">
                      <div className="h-full bg-[#F5B82E]" style={{ width: `${Math.max(4, pct)}%` }} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Bottom Operational Grids: Agent Float Utilization, Top Players, Active Rooms & Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Agent Float Utilization */}
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-white">Agent Float Utilization</div>
            {onNavigate && (
              <button onClick={() => onNavigate("agents")} className="text-[11px] font-bold text-[#F5B82E] hover:underline">
                Manage
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            {data.agentPerformance.map((ag) => {
              const util = ag.floatLimit > 0 ? Math.min(100, Math.round((ag.currentUnsettledAmount / ag.floatLimit) * 100)) : 0;
              return (
                <div key={ag.id} className="bg-[#07090F] border border-white/[0.06] rounded p-2.5 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-bold text-white">{ag.displayName}</span>
                    <span className="font-mono-num text-[#F5B82E]">{formatEtb(ag.depositsVolume)}</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded overflow-hidden">
                    <div className={`h-full ${util >= 75 ? "bg-rose-500" : "bg-emerald-500"}`} style={{ width: `${util}%` }} />
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono-num">
                    <span>Unsettled: {formatEtb(ag.currentUnsettledAmount)}</span>
                    <span>{util}% of float</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top Active Players */}
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-white">Top Players &amp; KYC Mix</div>
            <button onClick={() => openDrilldown("players")} className="text-[11px] font-bold text-[#F5B82E] hover:underline">
              Drill Down
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {data.kycBreakdown.map((k, idx) => (
              <span key={idx} className="text-[10px] px-2 py-0.5 rounded bg-[#07090F] border border-white/10 font-mono-num text-slate-300">
                KYC {k.kycLevel} ({k.status}): <strong className="text-white">{k.count}</strong>
              </span>
            ))}
          </div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {data.topPlayers.map((p) => (
              <div key={p.id} className="bg-[#07090F] border border-white/[0.06] rounded p-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-mono-num font-bold text-white">{p.phone}</div>
                  <div className="text-[10px] text-slate-400">KYC Tier {p.kycLevel} · {p.bingoCards} Bingo cards</div>
                </div>
                <div className="text-right font-mono-num">
                  <div className="font-bold text-emerald-400">{formatEtb(p.balance)}</div>
                  <div className="text-[10px] text-slate-400">Bet: {formatEtb(p.casinoBet)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Active Bingo Rooms + Latest Audit */}
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-4 space-y-3">
          <div className="text-sm font-bold text-white">Live Bingo Rooms &amp; Audit</div>
          <div className="space-y-1.5">
            {data.activeBingoRounds.map((r) => (
              <div key={r.id} className="bg-[#07090F] border border-white/[0.06] rounded p-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-white">{r.templateName}</div>
                  <div className="text-[10px] text-slate-400 font-mono-num">{r.playerCount} players · {r.status.toUpperCase()}</div>
                </div>
                <div className="font-mono-num font-bold text-[#F5B82E]">{formatEtb(r.pool)}</div>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-white/[0.08] space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {data.recentAudit.slice(0, 6).map((a) => (
              <div key={a.id} className="bg-[#07090F] border border-white/[0.06] rounded px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                <span className="font-mono-num font-bold text-[#F5B82E]">{a.action}</span>
                <span className="text-slate-400 font-mono-num">{new Date(a.createdAt).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Drill-Down Drawer / Modal */}
      {(drilldown || drillLoading) && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-2xl bg-[#0E131F] border-l border-white/10 h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <div className="text-sm font-extrabold text-white">{drilldown?.title || "Loading Drill-Down..."}</div>
                <div className="text-[11px] text-slate-400">{drilldown ? `${drilldown.items.length} matching records` : "Querying database..."}</div>
              </div>
              <div className="flex items-center gap-2">
                {drilldown && drilldown.items.length > 0 && (
                  <button
                    onClick={() => downloadCsv(`drilldown-${drilldown.metric}.csv`, drilldown.items)}
                    className="px-2.5 py-1.5 rounded bg-[#F5B82E] text-slate-950 text-xs font-extrabold inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> CSV
                  </button>
                )}
                <button
                  onClick={() => setDrilldown(null)}
                  className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-5">
              {drillLoading ? (
                <div className="text-xs text-slate-400">Loading granular rows...</div>
              ) : drilldown && drilldown.items.length === 0 ? (
                <div className="text-xs text-slate-400">No records matched this filter.</div>
              ) : drilldown ? (
                <table className="w-full text-xs text-left">
                  <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                    <tr>
                      {Object.keys(drilldown.items[0]).slice(0, 6).map((col) => (
                        <th key={col} className="py-2 pr-3">{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] font-mono-num">
                    {drilldown.items.map((row, idx) => (
                      <tr key={idx}>
                        {Object.keys(drilldown.items[0]).slice(0, 6).map((col) => {
                          const v = row[col];
                          const isMoney = /amount|balance|pool|bet|win|ggr/i.test(col) && typeof v === "number";
                          return (
                            <td key={col} className="py-2 pr-3 text-slate-200 whitespace-nowrap">
                              {isMoney ? formatEtb(v) : String(v ?? "-")}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
