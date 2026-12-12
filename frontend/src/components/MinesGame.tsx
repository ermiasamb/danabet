"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bomb,
  Gem,
  Coins,
  ShieldCheck,
  Sparkles,
  RotateCcw,
  Wand2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { gameAudio } from "@/lib/gameAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";

interface MinesSessionState {
  id: string;
  mode: "demo" | "real";
  betAmount: number;
  mineCount: number;
  revealedTiles: number[];
  minePositions: number[] | null;
  multiplier: number;
  nextMultiplier: number;
  payoutPreview: number;
  payoutAmount: number;
  status: "active" | "cashed_out" | "lost";
  canCashout: boolean;
  serverSeedHash: string;
  serverSeed: string | null;
  balanceAfter?: number;
  outcome?: "safe" | "mine" | "cleared";
}

interface MinesConfig {
  enabled: boolean;
  targetRtpBps: number;
  minBetSantim: number;
  maxBetSantim: number;
  minMines: number;
  maxMines: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
}

const STAKE_CHIPS = [500, 1000, 2000, 5000, 10000, 25000, 50000];
const MINE_PRESETS = [1, 3, 5, 10, 15, 20];

function previewStepMultiplier(safePicked: number, mineCount: number, rtpBps: number): number {
  if (safePicked <= 0) return 1.0;
  let winProb = 1;
  for (let i = 0; i < safePicked; i++) {
    winProb *= (25 - mineCount - i) / (25 - i);
  }
  const rtp = Math.min(0.99, Math.max(0.8, rtpBps / 10000));
  const raw = rtp / Math.max(1e-12, winProb);
  return Number(Math.max(1.01, Math.floor(raw * 100) / 100).toFixed(2));
}

export function MinesGame({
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
  const [config, setConfig] = useState<MinesConfig | null>(null);
  const [mode, setMode] = useState<"demo" | "real">("demo");
  const [betAmount, setBetAmount] = useState<number>(1000);
  const [mineCount, setMineCount] = useState<number>(3);
  const [session, setSession] = useState<MinesSessionState | null>(null);
  const [history, setHistory] = useState<MinesSessionState[]>([]);
  const [busy, setBusy] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [sfxOn, setSfxOn] = useState(true);
  const [lastRevealedTile, setLastRevealedTile] = useState<{ idx: number; mult: number; key: number } | null>(null);
  const [boardShake, setBoardShake] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const cfg = await apiFetch<MinesConfig>("/games/mines/config");
      setConfig(cfg);
      if (token) {
        const [activeRes, histRes] = await Promise.all([
          apiFetch<{ session: MinesSessionState | null }>(`/games/mines/active?mode=${mode}`, { token }),
          apiFetch<{ items: MinesSessionState[] }>("/games/mines/history", { token }),
        ]);
        if (activeRes.session) setSession(activeRes.session);
        setHistory(histRes.items);
      }
    } catch {
      /* ignore softly */
    }
  }, [token, mode]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const isActive = session?.status === "active";

  useEffect(() => {
    if (!isActive) {
      gameAudio.setIntensity("calm");
    } else {
      gameAudio.setIntensity((session?.revealedTiles.length ?? 0) >= 2 ? "climax" : "tension");
    }
  }, [isActive, session?.revealedTiles.length]);

  const upcomingSteps = useMemo(() => {
    const curCount = isActive && session ? session.revealedTiles.length : 0;
    const activeMines = isActive && session ? session.mineCount : mineCount;
    const rtpBps = config?.targetRtpBps ?? 9650;
    const maxSafe = 25 - activeMines;
    const steps: Array<{ step: number; mult: number }> = [];
    for (let s = curCount + 1; s <= Math.min(maxSafe, curCount + 4); s++) {
      steps.push({ step: s, mult: previewStepMultiplier(s, activeMines, rtpBps) });
    }
    return steps;
  }, [isActive, session, mineCount, config?.targetRtpBps]);

  const handleStart = async () => {
    if (mode === "real" && !token) {
      onRequireAuth();
      return;
    }
    if (mode === "demo" && !token && demoBalance < betAmount) {
      onToast("Demo balance too low — sign in or reset demo credits", true);
      return;
    }
    setBusy(true);
    setBoardShake(false);
    setLastRevealedTile(null);
    try {
      const res = await apiFetch<MinesSessionState>("/games/mines/start", {
        method: "POST",
        token,
        body: JSON.stringify({ mode, betAmount, mineCount }),
      });
      setSession(res);
      gameAudio.playTileTap();
      if (mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance - betAmount);
      } else {
        await onWalletRefresh();
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleReveal = async (tileIndex: number) => {
    if (!session || session.status !== "active" || busy) return;
    if (session.revealedTiles.includes(tileIndex)) return;
    setBusy(true);
    try {
      const res = await apiFetch<MinesSessionState>("/games/mines/reveal", {
        method: "POST",
        token,
        body: JSON.stringify({ sessionId: session.id, tileIndex }),
      });
      setSession(res);
      if (res.outcome === "mine") {
        gameAudio.playMineExplosion();
        setBoardShake(true);
        setTimeout(() => setBoardShake(false), 500);
        onToast("Boom! You hit a hidden mine.", true);
        if (token) loadState();
      } else if (res.outcome === "cleared") {
        gameAudio.playCashoutChing(res.multiplier);
        setConfetti(true);
        setTimeout(() => setConfetti(false), 2800);
        if (res.mode === "demo") {
          if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
          else onDemoBalanceUpdate(demoBalance + res.payoutAmount);
        } else {
          await onWalletRefresh();
        }
        onToast(`Board Cleared! Won ${formatEtb(res.payoutAmount)}!`);
      } else {
        gameAudio.playGemReveal(res.revealedTiles.length);
        setLastRevealedTile({ idx: tileIndex, mult: res.multiplier, key: Date.now() });
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleRandomPick = () => {
    if (!session || session.status !== "active" || busy) return;
    const available = Array.from({ length: 25 }, (_, i) => i).filter((i) => !session.revealedTiles.includes(i));
    if (available.length === 0) return;
    const pick = available[Math.floor(Math.random() * available.length)];
    handleReveal(pick);
  };

  const handleCashout = async () => {
    if (!session || !session.canCashout || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<MinesSessionState>("/games/mines/cashout", {
        method: "POST",
        token,
        body: JSON.stringify({ sessionId: session.id }),
      });
      setSession(res);
      gameAudio.playCashoutChing(res.multiplier);
      setConfetti(true);
      setTimeout(() => setConfetti(false), 2600);
      if (res.mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance + res.payoutAmount);
      } else {
        await onWalletRefresh();
      }
      if (token) loadState();
      onToast(`Cashed out ${formatEtb(res.payoutAmount)} (${res.multiplier.toFixed(2)}x)!`);
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <ConfettiCannon active={confetti} />

      {/* Header Bar */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-500/20 to-amber-500/20 border border-amber-400/40 flex items-center justify-center">
            <Gem className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <div className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
              Danabet Gem Mines (5×5)
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Tap tiles to uncover Ethiopian Emeralds • RTP {((config?.targetRtpBps ?? 9650) / 100).toFixed(2)}%
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const next = !sfxOn;
              setSfxOn(next);
              gameAudio.setSfxEnabled(next);
            }}
            className={`px-2.5 py-1.5 rounded border text-xs font-bold inline-flex items-center gap-1 ${
              sfxOn
                ? "bg-amber-500/15 border-amber-400/40 text-amber-500"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-400"
            }`}
          >
            {sfxOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          <div className="flex bg-slate-100 dark:bg-[#07090F] p-1 rounded border border-slate-200 dark:border-white/10 text-xs font-bold">
            <button
              disabled={isActive}
              onClick={() => setMode("demo")}
              className={`px-3 py-1 rounded transition ${
                mode === "demo" ? "bg-[#F5B82E] text-slate-950" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Demo ({formatEtb(demoBalance)})
            </button>
            <button
              disabled={isActive}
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Controls Sidebar */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-4 space-y-4 shadow-sm">
            <div>
              <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>Bet Amount</span>
                <span className="font-mono-num text-amber-600 dark:text-[#F5B82E]">{formatEtb(betAmount)}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STAKE_CHIPS.map((amt) => (
                  <button
                    key={amt}
                    disabled={isActive}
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
                <button
                  disabled={isActive}
                  onClick={() => setBetAmount(Math.max(config?.minBetSantim ?? 500, Math.floor(betAmount / 2 / 100) * 100))}
                  className="px-2 py-1 rounded text-xs font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
                >
                  1/2
                </button>
                <button
                  disabled={isActive}
                  onClick={() => setBetAmount(Math.min(config?.maxBetSantim ?? 100000, betAmount * 2))}
                  className="px-2 py-1 rounded text-xs font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
                >
                  2x
                </button>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>Mines Trap Count</span>
                <span className="font-mono-num text-rose-500">
                  {mineCount} Mines · {25 - mineCount} Gems
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {MINE_PRESETS.map((m) => (
                  <button
                    key={m}
                    disabled={isActive}
                    onClick={() => setMineCount(m)}
                    className={`px-2.5 py-1 rounded text-xs font-bold font-mono-num border transition ${
                      mineCount === m
                        ? "bg-rose-500 text-white border-rose-400 shadow-sm"
                        : "bg-slate-100 dark:bg-[#07090F] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/10"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <input
                type="range"
                min={config?.minMines ?? 1}
                max={config?.maxMines ?? 24}
                disabled={isActive}
                value={mineCount}
                onChange={(e) => setMineCount(Number(e.target.value))}
                className="w-full accent-[#F5B82E]"
              />
            </div>

            {session && (
              <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-[#07090F] p-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Current Payout</span>
                  <strong className="text-base font-mono-num text-[#F5B82E]">
                    {session.multiplier.toFixed(2)}x ({formatEtb(session.payoutPreview)})
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Next Gem</span>
                  <strong className="text-base font-mono-num text-emerald-500">
                    {session.nextMultiplier.toFixed(2)}x
                  </strong>
                </div>
              </div>
            )}

            {isActive ? (
              <div className="space-y-2">
                <button
                  disabled={busy || !session?.canCashout}
                  onClick={handleCashout}
                  className="w-full py-4 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-[0_0_24px_rgba(16,185,129,0.4)] transition flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <Coins className="w-4 h-4" />
                  {session?.canCashout
                    ? `CASH OUT ${formatEtb(session.payoutPreview)}`
                    : "PICK AT LEAST 1 GEM"}
                </button>
                <button
                  disabled={busy}
                  onClick={handleRandomPick}
                  className="w-full py-2.5 rounded-lg bg-slate-100 dark:bg-[#07090F] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-300 dark:border-white/15 text-xs font-bold text-slate-800 dark:text-amber-300 inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Pick Random Tile For Me
                </button>
              </div>
            ) : (
              <button
                disabled={busy}
                onClick={handleStart}
                className="w-full py-4 rounded-lg bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2 active:scale-[0.98]"
              >
                {session ? <RotateCcw className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                {session ? `PLAY AGAIN (${formatEtb(betAmount)})` : `START VAULT (${formatEtb(betAmount)})`}
              </button>
            )}
          </div>

          {!token && mode === "demo" && (
            <button
              onClick={() => onDemoBalanceUpdate(100000)}
              className="w-full py-2 rounded border border-slate-300 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
            >
              Reset Guest Demo Credits (1,000 ETB)
            </button>
          )}
        </div>

        {/* Right 8 Cols: Multiplier Ladder + 5x5 Micro-Animated Grid */}
        <div className="lg:col-span-8 space-y-3">
          {/* Multiplier Stepper Ladder */}
          <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3 flex items-center gap-2 overflow-x-auto no-scrollbar shadow-sm">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">
              Next Multipliers:
            </span>
            {upcomingSteps.map((st, idx) => (
              <div
                key={st.step}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono-num shrink-0 transition ${
                  idx === 0
                    ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-400 font-black"
                    : "bg-slate-50 dark:bg-[#07090F] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300 font-bold"
                }`}
              >
                Gem #{st.step}: <span className="text-[#F5B82E]">{st.mult.toFixed(2)}x</span>
              </div>
            ))}
          </div>

          {/* 5x5 Gem Vault Grid */}
          <div
            className={`rounded-2xl border-2 border-amber-500/25 bg-gradient-to-br from-[#070C18] via-[#0D1528] to-[#121D36] p-4 sm:p-6 shadow-2xl ${
              boardShake ? "animate-mine-shake" : ""
            }`}
          >
            <div className="grid grid-cols-5 gap-2.5 sm:gap-3.5 max-w-[440px] mx-auto">
              {Array.from({ length: 25 }, (_, idx) => {
                const isRevealed = session?.revealedTiles.includes(idx) ?? false;
                const isMine = session?.minePositions?.includes(idx) ?? false;
                const hitMine = isRevealed && isMine;
                const isSettled = Boolean(session && session.status !== "active");
                const isJustPicked = lastRevealedTile?.idx === idx;

                return (
                  <button
                    key={idx}
                    disabled={!isActive || isRevealed || busy}
                    onClick={() => handleReveal(idx)}
                    className={`relative aspect-square rounded-xl border-2 flex items-center justify-center transition-all duration-150 ${
                      hitMine
                        ? "bg-gradient-to-br from-rose-500 to-rose-700 border-rose-200 scale-95 shadow-[0_0_26px_rgba(239,68,68,0.8)] animate-mine-shake"
                        : isMine && isSettled
                          ? "bg-rose-950/65 border-rose-500/40 opacity-85"
                          : isRevealed
                            ? "bg-gradient-to-br from-emerald-500/30 to-teal-900/40 border-emerald-400 shadow-[0_0_22px_rgba(16,185,129,0.4)] animate-gem-pop"
                            : isSettled && !isMine
                              ? "bg-emerald-950/35 border-emerald-500/20 opacity-55"
                              : isActive
                                ? "bg-gradient-to-b from-[#1E2B4A] to-[#131C33] hover:from-[#273860] hover:to-[#1A2644] hover:-translate-y-0.5 hover:shadow-[0_6px_16px_rgba(245,184,46,0.22)] border-amber-400/25 hover:border-amber-400 cursor-pointer active:translate-y-0.5 active:scale-95 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_0_#0A1020]"
                                : "bg-[#11192D] border-white/10 opacity-70"
                    }`}
                  >
                    {isJustPicked && (
                      <span
                        key={lastRevealedTile.key}
                        className="absolute -top-3 z-20 px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950 text-[10px] font-black font-mono-num shadow animate-float-badge"
                      >
                        {lastRevealedTile.mult.toFixed(2)}x
                      </span>
                    )}

                    {isMine && isSettled ? (
                      <Bomb className={`w-6 h-6 sm:w-8 sm:h-8 ${hitMine ? "text-white animate-bounce" : "text-rose-400"}`} />
                    ) : isRevealed ? (
                      <Gem className="w-7 h-7 sm:w-8 sm:h-8 text-emerald-300 drop-shadow-[0_0_10px_rgba(52,211,153,0.8)]" />
                    ) : isSettled ? (
                      <Gem className="w-5 h-5 text-emerald-400/50" />
                    ) : (
                      <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-br from-amber-300/35 to-amber-500/10 border border-amber-400/25" />
                    )}
                  </button>
                );
              })}
            </div>

            {session && (
              <div className="mt-5 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Seed Hash: <code className="font-mono">{session.serverSeedHash.slice(0, 18)}…</code>
                </span>
                {session.status !== "active" && (
                  <span
                    className={`font-black ${
                      session.status === "cashed_out" ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {session.status === "cashed_out"
                      ? `WON ${formatEtb(session.payoutAmount)} (${session.multiplier.toFixed(2)}x)`
                      : "BOOM! HIT A MINE"}
                  </span>
                )}
              </div>
            )}
          </div>

          {history.length > 0 && (
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 shadow-sm">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">Recent Vault Runs</div>
              <div className="flex flex-wrap gap-2">
                {history.slice(0, 10).map((h) => (
                  <div
                    key={h.id}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono-num border ${
                      h.status === "cashed_out"
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-500"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-400"
                    }`}
                  >
                    {h.mineCount}💣 ·{" "}
                    {h.status === "cashed_out"
                      ? `${h.multiplier.toFixed(2)}x (+${formatEtb(h.payoutAmount)})`
                      : `-${formatEtb(h.betAmount)}`}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
