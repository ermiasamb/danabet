"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  SkipForward,
  Coins,
  ShieldCheck,
  Volume2,
  VolumeX,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { slotAudio } from "@/lib/slotAudio";
import { gameAudio } from "@/lib/gameAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";

type HiLoSuit = "S" | "H" | "D" | "C";

interface HiLoCard {
  rank: number;
  label: string;
  suit: HiLoSuit;
}

interface HiLoSessionState {
  id: string;
  mode: "demo" | "real";
  betAmount: number;
  status: "active" | "cashed_out" | "lost";
  currentCard: HiLoCard;
  odds: {
    highMultiplier: number | null;
    lowMultiplier: number | null;
    equalMultiplier: number;
    highChancePct: number;
    lowChancePct: number;
    equalChancePct: number;
  };
  stepIndex: number;
  skipsUsed: number;
  skipsRemaining: number;
  multiplier: number;
  payoutPreview: number;
  payoutAmount: number;
  canCashout: boolean;
  history: Array<{
    type: "deal" | "win" | "equal" | "loss" | "skip";
    choice?: string;
    multiplier?: number;
    card: HiLoCard;
  }>;
  serverSeedHash: string;
  serverSeed: string | null;
  balanceAfter?: number;
  stepOutcome?: "win" | "equal" | "loss" | "skip";
}

const STAKE_CHIPS = [1000, 2000, 5000, 10000, 20000, 50000, 100000]; // 10..1000 ETB

interface HiLoPublicConfig {
  enabled: boolean;
  targetRtpBps: number;
  equalMultiplierBps: number;
  minBetSantim: number;
  maxBetSantim: number;
  maxSkips: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
}

function suitSymbol(suit: HiLoSuit) {
  if (suit === "H") return "♥";
  if (suit === "D") return "♦";
  if (suit === "C") return "♣";
  return "♠";
}

function isRedSuit(suit: HiLoSuit) {
  return suit === "H" || suit === "D";
}

export function HiLoGame({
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
  const [mode, setMode] = useState<"demo" | "real">("demo");
  const [betAmount, setBetAmount] = useState(5000); // 50 ETB default
  const [session, setSession] = useState<HiLoSessionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [confetti, setConfetti] = useState(false);
  const [banner, setBanner] = useState<string>("Pick a stake and deal your opening card!");
  const [cardAnimKey, setCardAnimKey] = useState(0);
  const [gameConfig, setGameConfig] = useState<HiLoPublicConfig | null>(null);

  useEffect(() => {
    apiFetch<HiLoPublicConfig>("/games/hilo/config")
      .then((cfg) => {
        setGameConfig(cfg);
        setBetAmount((prev) => Math.min(cfg.maxBetSantim, Math.max(cfg.minBetSantim, prev)));
        if (!cfg.allowDemo && cfg.allowReal) setMode("real");
      })
      .catch(() => {
        /* fallback to defaults */
      });
  }, []);

  const loadActive = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ session: HiLoSessionState | null }>(
        `/games/hilo/active?mode=${mode}`,
        { token },
      );
      if (res.session) {
        setSession(res.session);
        setBanner("Active streak restored — choose Higher, Lower, or Cash Out!");
      }
    } catch {
      /* ignore */
    }
  }, [token, mode]);

  useEffect(() => {
    if (!session || session.status !== "active") {
      loadActive();
    }
  }, [loadActive, session]);

  const activeBalance = mode === "real" ? walletSpendable : demoBalance;
  const isPlaying = session?.status === "active";

  useEffect(() => {
    if (!isPlaying) gameAudio.setIntensity("calm");
    else gameAudio.setIntensity((session?.stepIndex ?? 0) >= 2 ? "climax" : "tension");
  }, [isPlaying, session?.stepIndex]);

  const handleStart = async () => {
    if (busy) return;
    if (mode === "real" && !token) {
      onRequireAuth();
      return;
    }
    slotAudio.unlock();
    setBusy(true);
    setConfetti(false);
    try {
      const res = await apiFetch<HiLoSessionState>("/games/hilo/start", {
        method: "POST",
        token,
        body: JSON.stringify({ mode, betAmount }),
      });
      setSession(res);
      setCardAnimKey((k) => k + 1);
      setBanner("Is the next card HIGHER or LOWER? Equal rank wins 1.00x!");
      if (soundOn) slotAudio.playButtonClick();
      if (res.balanceAfter !== undefined) {
        if (mode === "demo") onDemoBalanceUpdate(res.balanceAfter);
        else await onWalletRefresh();
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleStep = async (choice: "high" | "low" | "skip") => {
    if (!session || session.status !== "active" || busy) return;
    slotAudio.unlock();
    setBusy(true);
    try {
      const res = await apiFetch<HiLoSessionState>("/games/hilo/step", {
        method: "POST",
        token,
        body: JSON.stringify({ sessionId: session.id, choice }),
      });
      setSession(res);
      setCardAnimKey((k) => k + 1);

      if (res.stepOutcome === "win") {
        setBanner(`HIT! Streak ${res.multiplier.toFixed(2)}x (${formatEtb(res.payoutPreview)})`);
        if (soundOn) slotAudio.playReelStop(1, true);
      } else if (res.stepOutcome === "equal") {
        setBanner(`EQUAL RANK! 1.00x Safe Win — streak preserved at ${res.multiplier.toFixed(2)}x!`);
        if (soundOn) slotAudio.playReelStop(2, true);
        onToast("Equal Card! 1.00x win — your streak stays alive!");
      } else if (res.stepOutcome === "skip") {
        setBanner(`Skipped card (${res.skipsRemaining} skips left). Predict Higher or Lower!`);
        if (soundOn) slotAudio.playButtonClick();
      } else if (res.stepOutcome === "loss") {
        setBanner(`Missed on ${res.currentCard.label}${suitSymbol(res.currentCard.suit)}. Deal again!`);
        if (soundOn) slotAudio.playMiss();
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleCashout = async () => {
    if (!session || !session.canCashout || busy) return;
    slotAudio.unlock();
    setBusy(true);
    try {
      const res = await apiFetch<HiLoSessionState>("/games/hilo/cashout", {
        method: "POST",
        token,
        body: JSON.stringify({ sessionId: session.id }),
      });
      setSession(res);
      setBanner(`CASHED OUT +${formatEtb(res.payoutAmount)} (${res.multiplier.toFixed(2)}x)!`);
      if (soundOn) slotAudio.playWin(res.multiplier >= 3 ? 12 : 4);
      if (res.multiplier >= 2) setConfetti(true);
      onToast(`Hi-Lo Cashout +${formatEtb(res.payoutAmount)}!`);
      if (res.balanceAfter !== undefined) {
        if (res.mode === "demo") onDemoBalanceUpdate(res.balanceAfter);
        else await onWalletRefresh();
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (!token) {
      onDemoBalanceUpdate(100000);
      onToast("Demo credits reset to 1,000.00 ETB");
      return;
    }
    try {
      const res = await apiFetch<{ balance: number }>("/games/demo-slot/reset", { method: "POST", token });
      onDemoBalanceUpdate(res.balance);
      onToast("Demo credits reset to 1,000.00 ETB");
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const handleConfettiDone = useCallback(() => setConfetti(false), []);

  const anchor = session?.currentCard ?? { rank: 7, label: "7", suit: "S" as HiLoSuit };
  const odds = session?.odds ?? {
    highMultiplier: 1.91,
    lowMultiplier: 2.3,
    equalMultiplier: 1.0,
    highChancePct: 53.8,
    lowChancePct: 38.5,
    equalChancePct: 7.7,
  };

  return (
    <div className="max-w-5xl mx-auto space-y-3">
      <ConfettiCannon active={confetti} onDone={handleConfettiDone} />

      {/* LUXURY CASINO FELT CABINET */}
      <div className="relative rounded-md border-2 border-[#F5B82E]/80 bg-gradient-to-b from-[#082A1D] via-[#051B13] to-[#040D0A] p-3 sm:p-6 shadow-2xl text-white overflow-hidden">
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-56 rounded-full bg-emerald-400/10 blur-3xl" />

        {/* TOP CONTROL STRIP: MODE TOGGLE + BALANCE + SOUND */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-400/20">
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded bg-black/50 border border-amber-400/35 p-0.5">
              {(["demo", "real"] as const).map((m) => {
                const modeBlocked =
                  (m === "demo" && gameConfig && !gameConfig.allowDemo) ||
                  (m === "real" && gameConfig && !gameConfig.allowReal);
                return (
                  <button
                    key={m}
                    disabled={Boolean(isPlaying) || Boolean(modeBlocked)}
                    onClick={() => {
                      if (m === "real" && !token) {
                        onRequireAuth();
                        return;
                      }
                      setSession(null);
                      setMode(m);
                    }}
                    className={`px-3 py-1 rounded text-[11px] font-black uppercase tracking-wider transition disabled:opacity-40 ${
                      mode === m
                        ? m === "real"
                          ? "bg-emerald-500 text-slate-950"
                          : "bg-[#F5B82E] text-slate-950"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    {m === "real" ? "REAL ETB" : "DEMO PLAY"}
                  </button>
                );
              })}
            </div>
            <span className="px-2.5 py-1 rounded bg-amber-400/15 border border-amber-400/40 text-[10px] font-black text-amber-300 uppercase">
              EQUAL = {((gameConfig?.equalMultiplierBps ?? 10000) / 10000).toFixed(2)}x WIN
            </span>
            {gameConfig && !gameConfig.enabled && (
              <span className="px-2.5 py-1 rounded bg-rose-500/20 border border-rose-400/40 text-[10px] font-black text-rose-300 uppercase">
                PAUSED BY ADMIN
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="px-3 py-1 rounded bg-black/55 border border-white/15 font-mono-num text-xs font-extrabold">
              <span className="text-amber-400 mr-1.5">{mode === "real" ? "WALLET" : "DEMO"}</span>
              {formatEtb(activeBalance)}
            </div>
            {mode === "demo" && (
              <button
                onClick={handleResetDemo}
                disabled={Boolean(isPlaying)}
                title="Reset Demo Credits"
                className="p-1.5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5 text-emerald-300" />
              </button>
            )}
            <button
              onClick={() => {
                slotAudio.unlock();
                setSoundOn((v) => !v);
              }}
              className="p-1.5 rounded bg-white/10 hover:bg-white/20"
              title="Toggle Sound"
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5 text-amber-300" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
            </button>
          </div>
        </div>

        {/* CENTER STAGE: MULTIPLIER METRICS + 3D PLAYING CARD + ACTION CONTROLS */}
        <div className="relative z-10 py-5 sm:py-7 grid md:grid-cols-[1fr_auto_1fr] items-center gap-5">
          {/* LEFT: STREAK & PAYOUT METRICS */}
          <div className="space-y-2.5 order-2 md:order-1">
            <div className="rounded bg-black/45 border border-white/10 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400 font-bold">CURRENT STREAK</span>
                <span className="font-black font-mono-num text-amber-300">{session?.stepIndex ?? 0} STEPS</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400 font-bold">MULTIPLIER</span>
                <span className="font-black font-mono-num text-emerald-300 text-base">
                  {(session?.multiplier ?? 1.0).toFixed(2)}x
                </span>
              </div>
              <div className="flex items-center justify-between text-xs pt-1 border-t border-white/10">
                <span className="text-slate-300 font-bold">CASHOUT VALUE</span>
                <span className="font-black font-mono-num text-white text-sm">
                  {formatEtb(session ? session.payoutPreview : betAmount)}
                </span>
              </div>
            </div>

            {session?.serverSeedHash && (
              <div className="rounded bg-black/40 border border-emerald-400/25 p-2.5 text-[10px] space-y-1">
                <div className="flex items-center gap-1 text-emerald-300 font-extrabold uppercase">
                  <ShieldCheck className="w-3.5 h-3.5" /> Provably Fair Seed Hash
                </div>
                <div className="font-mono-num text-slate-400 truncate">{session.serverSeedHash}</div>
                {session.serverSeed && (
                  <div className="font-mono-num text-amber-300 truncate">Seed: {session.serverSeed}</div>
                )}
              </div>
            )}
          </div>

          {/* CENTER: 3D ANCHOR CARD */}
          <div className="flex flex-col items-center justify-center order-1 md:order-2">
            <div
              key={cardAnimKey}
              className="animate-reel-land relative w-36 h-52 sm:w-44 sm:h-64 rounded-lg bg-gradient-to-br from-[#FFFDF7] via-[#FAF6EC] to-[#E9DFC8] border-2 border-[#F5B82E] shadow-[0_18px_45px_rgba(0,0,0,0.75)] p-3 flex flex-col justify-between select-none"
            >
              <div className={`text-left leading-none ${isRedSuit(anchor.suit) ? "text-rose-600" : "text-slate-900"}`}>
                <div className="text-2xl sm:text-3xl font-black">{anchor.label}</div>
                <div className="text-lg sm:text-xl">{suitSymbol(anchor.suit)}</div>
              </div>

              <div
                className={`text-center text-6xl sm:text-7xl drop-shadow-sm ${
                  isRedSuit(anchor.suit) ? "text-rose-600" : "text-slate-900"
                }`}
              >
                {suitSymbol(anchor.suit)}
              </div>

              <div
                className={`text-right leading-none rotate-180 ${
                  isRedSuit(anchor.suit) ? "text-rose-600" : "text-slate-900"
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black">{anchor.label}</div>
                <div className="text-lg sm:text-xl">{suitSymbol(anchor.suit)}</div>
              </div>
            </div>
          </div>

          {/* RIGHT: HIGH / LOW / SKIP / CASHOUT BUTTONS */}
          <div className="space-y-2.5 order-3">
            {isPlaying ? (
              <>
                <button
                  disabled={busy || odds.highMultiplier === null}
                  onClick={() => handleStep("high")}
                  className="w-full py-3 px-4 rounded bg-gradient-to-r from-emerald-500 to-emerald-400 hover:brightness-105 disabled:opacity-35 text-slate-950 font-black flex items-center justify-between shadow-lg transition active:scale-[0.98]"
                >
                  <span className="flex items-center gap-2 text-sm">
                    <ArrowUp className="w-5 h-5 stroke-[2.8]" />
                    HIGHER
                  </span>
                  <span className="font-mono-num text-right leading-tight">
                    <span className="block text-sm font-black">
                      {odds.highMultiplier ? `${odds.highMultiplier.toFixed(2)}x` : "N/A"}
                    </span>
                    <span className="block text-[10px] font-bold opacity-80">{odds.highChancePct}%</span>
                  </span>
                </button>

                <button
                  disabled={busy || odds.lowMultiplier === null}
                  onClick={() => handleStep("low")}
                  className="w-full py-3 px-4 rounded bg-gradient-to-r from-rose-500 to-amber-500 hover:brightness-105 disabled:opacity-35 text-white font-black flex items-center justify-between shadow-lg transition active:scale-[0.98]"
                >
                  <span className="flex items-center gap-2 text-sm">
                    <ArrowDown className="w-5 h-5 stroke-[2.8]" />
                    LOWER
                  </span>
                  <span className="font-mono-num text-right leading-tight">
                    <span className="block text-sm font-black">
                      {odds.lowMultiplier ? `${odds.lowMultiplier.toFixed(2)}x` : "N/A"}
                    </span>
                    <span className="block text-[10px] font-bold opacity-90">{odds.lowChancePct}%</span>
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    disabled={busy || (session?.skipsRemaining ?? 0) <= 0}
                    onClick={() => handleStep("skip")}
                    className="py-2.5 px-3 rounded bg-white/10 hover:bg-white/20 disabled:opacity-35 border border-white/20 text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                  >
                    <SkipForward className="w-3.5 h-3.5 text-amber-300" />
                    SKIP ({session?.skipsRemaining ?? 0})
                  </button>

                  <button
                    disabled={busy || !session?.canCashout}
                    onClick={handleCashout}
                    className="py-2.5 px-3 rounded bg-gradient-to-r from-[#FFE074] to-[#F5B82E] hover:brightness-105 disabled:opacity-40 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 shadow transition"
                  >
                    <Coins className="w-3.5 h-3.5" />
                    CASH OUT
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  <span>Select Stake ({formatEtb(betAmount)})</span>
                  {gameConfig && (
                    <span className="text-[10px] text-slate-400 font-mono-num">
                      {formatEtb(gameConfig.minBetSantim)}–{formatEtb(gameConfig.maxBetSantim)}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {STAKE_CHIPS.filter(
                    (amt) =>
                      !gameConfig || (amt >= gameConfig.minBetSantim && amt <= gameConfig.maxBetSantim),
                  ).map((amt) => (
                    <button
                      key={amt}
                      onClick={() => setBetAmount(amt)}
                      className={`py-1.5 rounded text-[11px] font-black font-mono-num border transition ${
                        betAmount === amt
                          ? "bg-[#F5B82E] text-slate-950 border-white shadow"
                          : "bg-black/45 text-slate-200 border-white/15 hover:border-amber-400/60"
                      }`}
                    >
                      {amt / 100}
                    </button>
                  ))}
                </div>
                <button
                  disabled={busy || (gameConfig !== null && !gameConfig.enabled)}
                  onClick={handleStart}
                  className="w-full py-3.5 rounded bg-gradient-to-r from-[#FFE074] via-[#F5B82E] to-amber-500 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-xl transition active:scale-[0.98]"
                >
                  <Sparkles className="w-4 h-4" />
                  {gameConfig && !gameConfig.enabled
                    ? "GAME PAUSED BY ADMIN"
                    : busy
                      ? "DEALING..."
                      : `DEAL & BET ${formatEtb(betAmount)}`}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* STATUS BANNER */}
        <div className="relative z-10 rounded bg-black/60 border border-amber-400/35 px-3.5 py-2 text-center text-xs font-extrabold text-amber-200">
          {banner}
        </div>
        {gameConfig?.rulesText && (
          <div className="relative z-10 mt-2 text-[11px] text-slate-300/80 text-center">
            {gameConfig.rulesText}
          </div>
        )}

        {/* CARD HISTORY TRAIL */}
        {session && session.history.length > 0 && (
          <div className="relative z-10 mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
            {session.history.map((h, i) => (
              <div
                key={i}
                className={`shrink-0 w-12 h-16 rounded border p-1 flex flex-col justify-between text-center ${
                  h.type === "loss"
                    ? "bg-rose-950/90 border-rose-400 text-rose-200"
                    : h.type === "equal"
                      ? "bg-amber-950/90 border-amber-300 text-amber-200"
                      : h.type === "win"
                        ? "bg-emerald-950/90 border-emerald-400 text-emerald-200"
                        : "bg-white/95 border-slate-300 text-slate-900"
                }`}
              >
                <div className="text-[11px] font-black leading-none">
                  {h.card.label}
                  {suitSymbol(h.card.suit)}
                </div>
                <div className="text-[8px] font-extrabold uppercase truncate">
                  {h.type === "deal"
                    ? "START"
                    : h.type === "equal"
                      ? "1.0x ="
                      : h.type === "skip"
                        ? "SKIP"
                        : h.type === "loss"
                          ? "MISS"
                          : `${h.multiplier}x`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
