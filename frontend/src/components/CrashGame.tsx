"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { Plane, Coins, ShieldCheck, Zap, Clock, Users, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { slotAudio } from "@/lib/slotAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";

interface CrashBetItem {
  id: string;
  isMine: boolean;
  playerLabel: string;
  mode: "demo" | "real";
  betAmount: number;
  autoCashout: number | null;
  cashoutMultiplier: number | null;
  payoutAmount: number;
  status: "active" | "cashed_out" | "lost";
}

interface CrashRoom {
  template: {
    id: string;
    name: string;
    minBet: number;
    maxBet: number;
    bettingWindowSec: number;
    maxMultiplier: number;
  };
  round: {
    id: string;
    status: "betting" | "flying" | "crashed";
    currentMultiplier: number;
    currentMultiplierBps: number;
    bettingEndsAt: string;
    startedAt: string | null;
    serverSeedHash: string;
    bets: CrashBetItem[];
  };
  history: Array<{
    id: string;
    crashPoint: number;
    serverSeedHash: string;
    serverSeed: string | null;
    crashedAt: string | null;
  }>;
}

interface CrashConfig {
  enabled: boolean;
  targetRtpBps: number;
  maxMultiplierBps: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
}

export function CrashGame({
  token,
  walletSpendable,
  demoBalance,
  onDemoBalanceUpdate,
  onWalletRefresh,
  onRequireAuth,
  onToast,
}: {
  locale: Locale;
  token: string | null;
  walletSpendable: number;
  demoBalance: number;
  onDemoBalanceUpdate: (val: number) => void;
  onWalletRefresh: () => Promise<void>;
  onRequireAuth: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [rooms, setRooms] = useState<CrashRoom[]>([]);
  const [config, setConfig] = useState<CrashConfig | null>(null);
  const [selectedTplId, setSelectedTplId] = useState<string | null>(null);
  const [mode, setMode] = useState<"demo" | "real">("demo");
  const [betAmount, setBetAmount] = useState<number>(2000);
  const [autoCashout, setAutoCashout] = useState<string>("2.00");
  const [useAuto, setUseAuto] = useState<boolean>(true);
  const [busy, setBusy] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [guestBetId, setGuestBetId] = useState<string | null>(null);
  const [guestBetRoundId, setGuestBetRoundId] = useState<string | null>(null);
  const [guestBetAmount, setGuestBetAmount] = useState<number>(0);

  const demoBalanceRef = useRef(demoBalance);
  demoBalanceRef.current = demoBalance;

  const loadRooms = useCallback(async () => {
    try {
      const data = await apiFetch<{ config: CrashConfig; rooms: CrashRoom[] }>("/crash/rooms", { token });
      setConfig(data.config);
      setRooms(data.rooms);
      setSelectedTplId((prev) => prev || data.rooms[0]?.template.id || null);
    } catch {
      /* handled softly */
    }
  }, [token]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 120);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const socket = io("/crash", { transports: ["websocket", "polling"] });

    socket.on("crash:tick", (payload: { templateId: string; roundId: string; multiplier: number; multiplierBps: number }) => {
      setRooms((prev) =>
        prev.map((r) =>
          r.template.id === payload.templateId && r.round.id === payload.roundId
            ? {
                ...r,
                round: {
                  ...r.round,
                  status: "flying",
                  currentMultiplier: payload.multiplier,
                  currentMultiplierBps: payload.multiplierBps,
                },
              }
            : r,
        ),
      );
    });

    socket.on("crash:started", (payload: { templateId: string; roundId: string; startedAt: string }) => {
      setRooms((prev) =>
        prev.map((r) =>
          r.template.id === payload.templateId && r.round.id === payload.roundId
            ? { ...r, round: { ...r.round, status: "flying", startedAt: payload.startedAt, currentMultiplier: 1 } }
            : r,
        ),
      );
    });

    socket.on("crash:crashed", (payload: { templateId: string; roundId: string; crashPoint: number }) => {
      slotAudio.playMiss();
      setRooms((prev) =>
        prev.map((r) =>
          r.template.id === payload.templateId && r.round.id === payload.roundId
            ? { ...r, round: { ...r.round, status: "crashed", currentMultiplier: payload.crashPoint } }
            : r,
        ),
      );
      loadRooms();
    });

    socket.on("crash:cashed_out", (payload: { betId: string; mode: "demo" | "real"; payoutAmount: number; balanceAfter?: number }) => {
      if (payload.betId === guestBetId) {
        if (payload.balanceAfter !== undefined) {
          onDemoBalanceUpdate(payload.balanceAfter);
        } else if (!token && payload.mode === "demo") {
          onDemoBalanceUpdate(demoBalanceRef.current + payload.payoutAmount);
        }
        setGuestBetId(null);
      }
      if (payload.mode === "real" && token) onWalletRefresh();
      loadRooms();
    });

    socket.on("crash:bet_placed", () => loadRooms());
    socket.on("crash:round_created", () => loadRooms());

    return () => {
      socket.disconnect();
    };
  }, [loadRooms, guestBetId, token, onDemoBalanceUpdate, onWalletRefresh]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.template.id === selectedTplId) ?? rooms[0] ?? null,
    [rooms, selectedTplId],
  );

  useEffect(() => {
    if (activeRoom) {
      setBetAmount((prev) => {
        if (prev < activeRoom.template.minBet) return activeRoom.template.minBet;
        if (prev > activeRoom.template.maxBet) return activeRoom.template.maxBet;
        return prev;
      });
    }
  }, [activeRoom?.template.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const myActiveBet = useMemo(() => {
    if (!activeRoom) return null;
    return (
      activeRoom.round.bets.find(
        (b) => b.status === "active" && (b.isMine || (guestBetId && b.id === guestBetId)),
      ) ?? null
    );
  }, [activeRoom, guestBetId]);

  const countdownSec = activeRoom
    ? Math.max(0, Math.ceil((new Date(activeRoom.round.bettingEndsAt).getTime() - nowMs) / 1000))
    : 0;

  const mult = activeRoom?.round.currentMultiplier ?? 1.0;
  const status = activeRoom?.round.status ?? "betting";

  // SVG trajectory progress (0..1)
  const curveProgress = status === "betting" ? 0 : Math.min(1, Math.log(Math.max(1, mult)) / Math.log(12));
  const jetX = 30 + curveProgress * 310;
  const jetY = 175 - Math.pow(curveProgress, 1.35) * 145;

  const handlePlaceBet = async () => {
    if (!activeRoom) return;
    if (mode === "real" && !token) {
      onRequireAuth();
      return;
    }
    if (mode === "demo" && !token && demoBalance < betAmount) {
      onToast("Demo balance too low — sign in or reset demo credits", true);
      return;
    }
    setBusy(true);
    try {
      const parsedAuto = useAuto ? Number(autoCashout) : null;
      const res = await apiFetch<{
        betId: string;
        roundId: string;
        betAmount: number;
        balanceAfter?: number;
      }>("/crash/bet", {
        method: "POST",
        token,
        body: JSON.stringify({
          roundId: activeRoom.round.id,
          mode,
          betAmount,
          autoCashout: parsedAuto && parsedAuto >= 1.01 ? parsedAuto : null,
        }),
      });
      slotAudio.playReelStop(0, false);
      if (mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance - betAmount);
      } else {
        await onWalletRefresh();
      }
      setGuestBetId(res.betId);
      setGuestBetRoundId(res.roundId);
      setGuestBetAmount(betAmount);
      await loadRooms();
      onToast(`Bet placed (${formatEtb(betAmount)}) — get ready for takeoff!`);
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleCashout = async () => {
    const betId = myActiveBet?.id || (guestBetRoundId === activeRoom?.round.id ? guestBetId : null);
    if (!betId) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        cashoutMultiplier: number;
        payoutAmount: number;
        mode: "demo" | "real";
        balanceAfter?: number;
      }>("/crash/cashout", {
        method: "POST",
        token,
        body: JSON.stringify({ betId }),
      });
      slotAudio.playWin(res.cashoutMultiplier);
      setConfetti(true);
      setTimeout(() => setConfetti(false), 2600);
      if (res.mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance + res.payoutAmount);
      } else {
        await onWalletRefresh();
      }
      setGuestBetId(null);
      await loadRooms();
      onToast(`Cashed out @ ${res.cashoutMultiplier.toFixed(2)}x! Won ${formatEtb(res.payoutAmount)}`);
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const chipAmounts = useMemo(() => {
    if (!activeRoom) return [1000, 2000, 5000, 10000];
    const min = activeRoom.template.minBet;
    const max = activeRoom.template.maxBet;
    return [min, min * 2, min * 5, min * 10, min * 25].filter((v) => v <= max);
  }, [activeRoom]);

  return (
    <div className="space-y-4">
      <ConfettiCannon active={confetti} />

      {/* Room Tier Selector + Mode Toggle */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 mr-2">
            <Plane className="w-4 h-4 text-[#F5B82E]" />
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
              Addis Jet (Crash)
            </span>
          </div>
          {rooms.map((r) => (
            <button
              key={r.template.id}
              onClick={() => setSelectedTplId(r.template.id)}
              className={`px-3 py-1.5 rounded text-xs font-bold border transition ${
                activeRoom?.template.id === r.template.id
                  ? "bg-[#F5B82E] border-amber-400 text-slate-950 shadow-sm"
                  : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-amber-400/60"
              }`}
            >
              <span>{r.template.name}</span>
              <span className="ml-1.5 opacity-75 font-mono-num text-[10px]">
                ({(r.template.minBet / 100).toFixed(0)}–{(r.template.maxBet / 100).toFixed(0)})
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex bg-slate-100 dark:bg-[#07090F] p-1 rounded border border-slate-200 dark:border-white/10 text-xs font-bold">
            <button
              onClick={() => setMode("demo")}
              className={`px-3 py-1 rounded transition ${
                mode === "demo" ? "bg-[#F5B82E] text-slate-950" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Demo ({formatEtb(demoBalance)})
            </button>
            <button
              onClick={() => {
                if (!token) onRequireAuth();
                else setMode("real");
              }}
              className={`px-3 py-1 rounded transition ${
                mode === "real" ? "bg-emerald-500 text-slate-950" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Real ({formatEtb(walletSpendable)})
            </button>
          </div>
        </div>
      </div>

      {/* Main Crash Arena */}
      {activeRoom && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Flight Canvas & History */}
          <div className="lg:col-span-8 space-y-3">
            {/* Crash History Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 shrink-0 mr-1">
                Recent:
              </span>
              {activeRoom.history.map((h) => (
                <span
                  key={h.id}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono-num font-bold shrink-0 border ${
                    h.crashPoint >= 10
                      ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                      : h.crashPoint >= 2
                        ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-300"
                        : "bg-rose-500/15 border-rose-500/30 text-rose-400"
                  }`}
                >
                  {h.crashPoint.toFixed(2)}x
                </span>
              ))}
            </div>

            {/* Flight Radar Stage */}
            <div className="relative rounded-lg border-2 border-amber-500/30 bg-gradient-to-br from-[#070B14] via-[#0B1222] to-[#11192E] p-4 sm:p-6 overflow-hidden min-h-[260px] flex flex-col justify-between shadow-2xl">
              {/* Background Grid */}
              <svg viewBox="0 0 380 200" className="w-full h-52 sm:h-60" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="crashAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={status === "crashed" ? "#EF4444" : "#F5B82E"} stopOpacity="0.35" />
                    <stop offset="100%" stopColor={status === "crashed" ? "#EF4444" : "#F5B82E"} stopOpacity="0" />
                  </linearGradient>
                </defs>
                {/* Subtle Grid Lines */}
                {[40, 85, 130, 175].map((y) => (
                  <line key={y} x1="20" y1={y} x2="365" y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                ))}
                {status !== "betting" && (
                  <>
                    <path
                      d={`M 30 175 Q ${30 + curveProgress * 180} 175 ${jetX} ${jetY} L ${jetX} 175 Z`}
                      fill="url(#crashAreaGrad)"
                    />
                    <path
                      d={`M 30 175 Q ${30 + curveProgress * 180} 175 ${jetX} ${jetY}`}
                      fill="none"
                      stroke={status === "crashed" ? "#EF4444" : "#F5B82E"}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    {/* Jet Icon at Tip */}
                    <g transform={`translate(${jetX - 10}, ${jetY - 10})`}>
                      <circle r="14" cx="10" cy="10" fill={status === "crashed" ? "rgba(239,68,68,0.28)" : "rgba(245,184,46,0.24)"} />
                      <path
                        d="M20 2 L4 9 L10 12 L13 18 Z"
                        fill={status === "crashed" ? "#EF4444" : "#FACC15"}
                        stroke="#FFFBEB"
                        strokeWidth="1"
                      />
                    </g>
                  </>
                )}
              </svg>

              {/* Center Live Multiplier / Countdown Overlay */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                {status === "betting" ? (
                  <div className="text-center space-y-1.5 bg-slate-950/70 px-6 py-4 rounded-xl border border-amber-400/30 backdrop-blur">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-amber-300">
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      Boarding Next Flight
                    </div>
                    <div className="text-4xl sm:text-5xl font-black font-mono-num text-white">
                      {countdownSec}s
                    </div>
                    <div className="text-[11px] text-slate-300">Place your bet or set Auto-Cashout</div>
                  </div>
                ) : (
                  <div className="text-center">
                    <div
                      className={`text-5xl sm:text-6xl font-black font-mono-num tracking-tight drop-shadow-[0_4px_18px_rgba(0,0,0,0.9)] ${
                        status === "crashed" ? "text-rose-500" : "text-[#F5B82E]"
                      }`}
                    >
                      {mult.toFixed(2)}x
                    </div>
                    <div
                      className={`mt-1 text-xs font-black uppercase tracking-widest ${
                        status === "crashed" ? "text-rose-400" : "text-emerald-400"
                      }`}
                    >
                      {status === "crashed" ? "FLEW AWAY • CRASHED!" : "ADDIS JET FLYING"}
                    </div>
                  </div>
                )}
              </div>

              {/* Provably Fair Hash Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 pt-2 border-t border-white/10 z-10">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Commit Hash: <code className="font-mono">{activeRoom.round.serverSeedHash.slice(0, 18)}…</code>
                </span>
                <span>RTP Target: {((config?.targetRtpBps ?? 9600) / 100).toFixed(2)}%</span>
              </div>
            </div>
          </div>

          {/* Bet Controls & Live Players */}
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-4 space-y-4 shadow-sm">
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  <span>Stake Amount ({mode.toUpperCase()})</span>
                  <span className="font-mono-num text-amber-600 dark:text-[#F5B82E]">{formatEtb(betAmount)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {chipAmounts.map((amt) => (
                    <button
                      key={amt}
                      disabled={Boolean(myActiveBet)}
                      onClick={() => setBetAmount(amt)}
                      className={`px-2.5 py-1 rounded text-xs font-bold font-mono-num border transition ${
                        betAmount === amt
                          ? "bg-[#F5B82E] text-slate-950 border-amber-400"
                          : "bg-slate-100 dark:bg-[#07090F] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/10"
                      }`}
                    >
                      {(amt / 100).toFixed(0)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Auto-Cashout */}
              <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 rounded p-3 space-y-2">
                <label className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <span>Auto Cashout</span>
                  <input
                    type="checkbox"
                    checked={useAuto}
                    onChange={(e) => setUseAuto(e.target.checked)}
                    className="accent-[#F5B82E]"
                  />
                </label>
                {useAuto && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.1"
                      min="1.01"
                      max="1000"
                      value={autoCashout}
                      onChange={(e) => setAutoCashout(e.target.value)}
                      className="w-full bg-white dark:bg-[#0E131F] border border-slate-300 dark:border-white/10 rounded px-3 py-1.5 text-sm font-mono-num font-bold text-slate-900 dark:text-white"
                    />
                    <span className="text-xs font-bold text-slate-500">x</span>
                  </div>
                )}
              </div>

              {/* Action CTA */}
              {myActiveBet && status === "flying" ? (
                <button
                  disabled={busy}
                  onClick={handleCashout}
                  className="w-full py-3.5 rounded-md bg-gradient-to-r from-emerald-500 to-emerald-400 hover:brightness-105 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2 animate-pulse"
                >
                  <Coins className="w-4 h-4" />
                  CASH OUT {formatEtb(Math.floor((myActiveBet.betAmount * Math.round(mult * 10000)) / 10000))} ({mult.toFixed(2)}x)
                </button>
              ) : myActiveBet && status === "betting" ? (
                <div className="w-full py-3.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-amber-300 font-bold text-xs text-center">
                  Bet Locked ({formatEtb(myActiveBet.betAmount)}) — Takeoff in {countdownSec}s
                </div>
              ) : (
                <button
                  disabled={busy || status !== "betting"}
                  onClick={handlePlaceBet}
                  className="w-full py-3.5 rounded-md bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2"
                >
                  <Zap className="w-4 h-4" />
                  {status === "betting" ? `Place Bet (${formatEtb(betAmount)})` : "Wait for Next Round"}
                </button>
              )}

              {guestBetAmount > 0 && myActiveBet && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                  Active ticket: {formatEtb(myActiveBet.betAmount)}
                </div>
              )}
            </div>

            {/* Live Round Bets Board */}
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-3.5 space-y-2 shadow-sm">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#F5B82E]" />
                  Live Round Bets ({activeRoom.round.bets.length})
                </span>
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 text-xs">
                {activeRoom.round.bets.length === 0 ? (
                  <div className="py-4 text-center text-slate-400">No bets placed yet this round</div>
                ) : (
                  activeRoom.round.bets.map((b) => (
                    <div
                      key={b.id}
                      className={`py-1.5 flex items-center justify-between ${
                        b.isMine ? "bg-amber-500/10 px-1.5 rounded" : ""
                      }`}
                    >
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {b.isMine ? "You" : b.playerLabel}
                        </span>
                        <span className="ml-1.5 text-[10px] uppercase text-slate-400">{b.mode}</span>
                      </div>
                      <div className="font-mono-num text-right">
                        <span className="text-slate-700 dark:text-slate-300">{formatEtb(b.betAmount)}</span>
                        {b.status === "cashed_out" && (
                          <span className="ml-2 text-emerald-500 font-bold">
                            @{b.cashoutMultiplier?.toFixed(2)}x (+{formatEtb(b.payoutAmount)})
                          </span>
                        )}
                        {b.status === "lost" && <span className="ml-2 text-rose-500 font-bold">Lost</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
