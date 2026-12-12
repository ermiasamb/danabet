"use client";

import { useCallback, useEffect, useState } from "react";
import { Bomb, Gem, Coins, ShieldCheck, Sparkles, RotateCcw } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { slotAudio } from "@/lib/slotAudio";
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
    try {
      const res = await apiFetch<MinesSessionState>("/games/mines/start", {
        method: "POST",
        token,
        body: JSON.stringify({ mode, betAmount, mineCount }),
      });
      setSession(res);
      slotAudio.playReelStop(0, false);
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
        slotAudio.playMiss();
        onToast("Boom! You hit a mine.", true);
        if (token) loadState();
      } else if (res.outcome === "cleared") {
        slotAudio.playWin(res.multiplier);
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
        slotAudio.playReelStop(res.revealedTiles.length % 3, true);
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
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
      slotAudio.playWin(res.multiplier);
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

  const isActive = session?.status === "active";

  return (
    <div className="space-y-4">
      <ConfettiCannon active={confetti} />

      {/* Top Bar */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-2">
          <Bomb className="w-5 h-5 text-[#F5B82E]" />
          <div>
            <div className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
              Danabet Mines (5×5)
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Uncover Ethiopian Gold Gems • RTP {((config?.targetRtpBps ?? 9650) / 100).toFixed(2)}%
            </div>
          </div>
        </div>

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

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Controls Sidebar */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-4 space-y-4 shadow-sm">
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
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>Mines Count (1–24)</span>
                <span className="font-mono-num text-rose-500">{mineCount} Mines</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {MINE_PRESETS.map((m) => (
                  <button
                    key={m}
                    disabled={isActive}
                    onClick={() => setMineCount(m)}
                    className={`px-2.5 py-1 rounded text-xs font-bold font-mono-num border transition ${
                      mineCount === m
                        ? "bg-rose-500 text-white border-rose-400"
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
              <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-[#07090F] p-3 rounded border border-slate-200 dark:border-white/10 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Current Mult</span>
                  <strong className="text-lg font-mono-num text-[#F5B82E]">{session.multiplier.toFixed(2)}x</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Next Gem</span>
                  <strong className="text-lg font-mono-num text-emerald-500">{session.nextMultiplier.toFixed(2)}x</strong>
                </div>
              </div>
            )}

            {isActive ? (
              <button
                disabled={busy || !session?.canCashout}
                onClick={handleCashout}
                className="w-full py-3.5 rounded-md bg-gradient-to-r from-emerald-500 to-emerald-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2"
              >
                <Coins className="w-4 h-4" />
                {session?.canCashout
                  ? `Cash Out ${formatEtb(session.payoutPreview)}`
                  : "Pick at least 1 Gem"}
              </button>
            ) : (
              <button
                disabled={busy}
                onClick={handleStart}
                className="w-full py-3.5 rounded-md bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2"
              >
                {session ? <RotateCcw className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                {session ? `Play Again (${formatEtb(betAmount)})` : `Start Game (${formatEtb(betAmount)})`}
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

        {/* 5x5 Tile Grid */}
        <div className="lg:col-span-8 space-y-3">
          <div className="rounded-xl border-2 border-amber-500/25 bg-gradient-to-br from-[#080D18] to-[#11192E] p-4 sm:p-6 shadow-2xl">
            <div className="grid grid-cols-5 gap-2 sm:gap-3 max-w-md mx-auto">
              {Array.from({ length: 25 }, (_, idx) => {
                const isRevealed = session?.revealedTiles.includes(idx) ?? false;
                const isMine = session?.minePositions?.includes(idx) ?? false;
                const hitMine = isRevealed && isMine;

                return (
                  <button
                    key={idx}
                    disabled={!isActive || isRevealed || busy}
                    onClick={() => handleReveal(idx)}
                    className={`aspect-square rounded-lg border-2 flex items-center justify-center transition-all duration-150 ${
                      hitMine
                        ? "bg-rose-600/90 border-rose-300 scale-95 shadow-[0_0_20px_rgba(239,68,68,0.6)]"
                        : isMine && session?.status !== "active"
                          ? "bg-rose-950/70 border-rose-500/40"
                          : isRevealed
                            ? "bg-emerald-500/20 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.3)]"
                            : isActive
                              ? "bg-[#18233C] hover:bg-[#223154] border-amber-400/25 hover:border-amber-400 cursor-pointer active:scale-95"
                              : "bg-[#121A2D] border-white/10 opacity-75"
                    }`}
                  >
                    {isMine && session?.status !== "active" ? (
                      <Bomb className={`w-6 h-6 sm:w-7 sm:h-7 ${hitMine ? "text-white animate-bounce" : "text-rose-400"}`} />
                    ) : isRevealed ? (
                      <Gem className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-400 drop-shadow" />
                    ) : (
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400/20" />
                    )}
                  </button>
                );
              })}
            </div>

            {session && (
              <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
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
                      : "ROUND LOST"}
                  </span>
                )}
              </div>
            )}
          </div>

          {history.length > 0 && (
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-3.5">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">Recent Mines Games</div>
              <div className="flex flex-wrap gap-2">
                {history.slice(0, 10).map((h) => (
                  <div
                    key={h.id}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono-num border ${
                      h.status === "cashed_out"
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-500"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-400"
                    }`}
                  >
                    {h.mineCount}💣 · {h.status === "cashed_out" ? `${h.multiplier.toFixed(2)}x (+${formatEtb(h.payoutAmount)})` : `-${formatEtb(h.betAmount)}`}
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
