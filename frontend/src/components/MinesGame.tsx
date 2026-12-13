"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Gem,
  Coins,
  ShieldCheck,
  Sparkles,
  RotateCcw,
  Wand2,
  Volume2,
  VolumeX,
  ChevronDown,
  Minus,
  Plus,
  Bomb,
  Check,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { gameAudio } from "@/lib/gameAudio";
import { lottieCache, LOTTIE_ASSETS } from "@/lib/lottieCache";
import { CachedLottie } from "@/components/CachedLottie";
import { WinCelebrationOverlay, WinCelebrationState } from "@/components/WinCelebrationOverlay";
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

const BASE_STAKE_CHIPS = [500, 1000, 2000, 5000, 10000, 25000, 50000, 100000];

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
  const [celebration, setCelebration] = useState<WinCelebrationState | null>(null);

  // Fancy custom dropdown open states
  const [minesMenuOpen, setMinesMenuOpen] = useState(false);
  const [betMenuOpen, setBetMenuOpen] = useState(false);
  const minesMenuRef = useRef<HTMLDivElement | null>(null);
  const betMenuRef = useRef<HTMLDivElement | null>(null);

  const clearCelebration = useCallback(() => setCelebration(null), []);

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
    void lottieCache.preload([
      LOTTIE_ASSETS.MINES_CHEST_IDLE,
      LOTTIE_ASSETS.MINES_DIAMOND_WIN,
      LOTTIE_ASSETS.MINES_BOMB_LOSE,
      LOTTIE_ASSETS.BIG_WIN_BANNER,
      LOTTIE_ASSETS.ETHIOPIA_BIRR_COINS,
    ]);
  }, [loadState]);

  const isActive = session?.status === "active";

  useEffect(() => {
    if (isActive) {
      setMinesMenuOpen(false);
      setBetMenuOpen(false);
      gameAudio.setIntensity((session?.revealedTiles.length ?? 0) >= 2 ? "climax" : "tension");
    } else {
      gameAudio.setIntensity("calm");
    }
  }, [isActive, session?.revealedTiles.length]);

  // Close custom dropdowns on outside click or Escape
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (minesMenuRef.current && !minesMenuRef.current.contains(target)) {
        setMinesMenuOpen(false);
      }
      if (betMenuRef.current && !betMenuRef.current.contains(target)) {
        setBetMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMinesMenuOpen(false);
        setBetMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const minBet = config?.minBetSantim ?? 500;
  const maxBet = config?.maxBetSantim ?? 100000;
  const minMines = config?.minMines ?? 1;
  const maxMines = config?.maxMines ?? 24;
  const rtpBps = config?.targetRtpBps ?? 9650;

  const stakeOptions = useMemo(() => {
    const filtered = BASE_STAKE_CHIPS.filter((amt) => amt >= minBet && amt <= maxBet);
    if (!filtered.includes(betAmount)) {
      filtered.push(betAmount);
      filtered.sort((a, b) => a - b);
    }
    return filtered;
  }, [minBet, maxBet, betAmount]);

  const mineOptions = useMemo(() => {
    const list: number[] = [];
    for (let m = minMines; m <= maxMines; m++) {
      list.push(m);
    }
    return list;
  }, [minMines, maxMines]);

  const nextDisplayMult = useMemo(() => {
    if (isActive && session) return session.nextMultiplier;
    return previewStepMultiplier(1, mineCount, rtpBps);
  }, [isActive, session, mineCount, rtpBps]);

  const stepBet = (dir: -1 | 1) => {
    if (isActive) return;
    const idx = stakeOptions.indexOf(betAmount);
    if (dir === -1) {
      if (idx > 0) setBetAmount(stakeOptions[idx - 1]);
      else setBetAmount(Math.max(minBet, Math.floor(betAmount / 2 / 100) * 100));
    } else {
      if (idx >= 0 && idx < stakeOptions.length - 1) setBetAmount(stakeOptions[idx + 1]);
      else setBetAmount(Math.min(maxBet, betAmount * 2));
    }
  };

  const handleStart = async () => {
    if (mode === "real" && !token) {
      onRequireAuth();
      return;
    }
    if (mode === "demo" && !token && demoBalance < betAmount) {
      onToast("Demo balance too low — sign in or reset demo credits", true);
      return;
    }
    setMinesMenuOpen(false);
    setBetMenuOpen(false);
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
        setCelebration({
          id: Date.now(),
          multiplierText: `${res.multiplier.toFixed(2)}x`,
          amountText: formatEtb(res.payoutAmount),
          showBanner: true,
        });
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
      setCelebration({
        id: Date.now(),
        multiplierText: `${res.multiplier.toFixed(2)}x`,
        amountText: formatEtb(res.payoutAmount),
        showBanner: true,
      });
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

  const displayMines = isActive && session ? session.mineCount : mineCount;

  return (
    <div className="relative rounded-2xl overflow-hidden border border-amber-400/30 shadow-2xl p-3 sm:p-5">
      <ConfettiCannon active={confetti} />
      <WinCelebrationOverlay celebration={celebration} onDone={clearCelebration} />

      {/* Vibrant Outer Body Wallpaper (/images/mines-bg.jpg) */}
      <div
        className="absolute inset-0 bg-cover bg-center scale-105"
        style={{ backgroundImage: "url('/images/mines-bg.jpg')" }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#07142C]/35 via-[#071226]/45 to-[#040914]/75" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.14),transparent_65%)]" />

      {/* Centered Narrow Play Area */}
      <div className="relative z-10 max-w-[520px] mx-auto space-y-2.5">
        {/* Compact Top Header Bar */}
        <div className="bg-slate-950/75 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-lg">
          <div className="flex items-center gap-2">
            <Gem className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-black uppercase tracking-wider text-white">
              Gem Mines
            </span>
            <span className="text-[10px] font-mono-num text-sky-200/80">
              · RTP {(rtpBps / 100).toFixed(1)}%
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                const next = !sfxOn;
                setSfxOn(next);
                gameAudio.setSfxEnabled(next);
              }}
              aria-label={sfxOn ? "Mute sound effects" : "Enable sound effects"}
              className={`px-2 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 ${
                sfxOn
                  ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                  : "bg-slate-900/80 border-white/15 text-slate-400"
              }`}
            >
              {sfxOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <div className="flex bg-slate-900/90 p-0.5 rounded-lg border border-white/15 text-[10px] font-bold">
              <button
                disabled={isActive}
                onClick={() => setMode("demo")}
                className={`px-2 py-1 rounded transition ${
                  mode === "demo" ? "bg-[#F5B82E] text-slate-950" : "text-slate-300 hover:text-white"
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
                className={`px-2 py-1 rounded transition ${
                  mode === "real" ? "bg-emerald-500 text-slate-950" : "text-slate-300 hover:text-white"
                }`}
              >
                Real ({formatEtb(walletSpendable)})
              </button>
            </div>
          </div>
        </div>

        {/* Frosted Sapphire-Emerald Play Card */}
        <div
          className={`relative rounded-2xl border border-sky-300/30 bg-gradient-to-b from-[#0C1D3D]/80 via-[#08132B]/85 to-[#060D1E]/92 backdrop-blur-md shadow-[0_20px_50px_rgba(0,0,0,0.6)] ${
            boardShake ? "animate-mine-shake" : ""
          }`}
        >
          <div className="p-3 sm:p-4 space-y-3">
            {/* Top Bar inside Play Area: Fancy Mines/Gems Dropdown + Next Multiplier Pill */}
            <div className="flex items-center justify-between gap-2 max-w-[340px] mx-auto">
              <div ref={minesMenuRef} className="relative flex-1">
                <button
                  type="button"
                  disabled={isActive}
                  onClick={() => {
                    setBetMenuOpen(false);
                    setMinesMenuOpen((v) => !v);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={minesMenuOpen}
                  className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-gradient-to-r from-slate-900/95 to-[#0F2347]/95 hover:from-slate-800 hover:to-[#132C58] border border-sky-400/45 text-white text-xs font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] transition disabled:opacity-65 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Bomb className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>Mines: {displayMines}</span>
                    <span className="text-[10px] text-emerald-300 font-mono-num">
                      ({25 - displayMines} 💎)
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-sky-300 shrink-0 transition-transform duration-150 ${
                      minesMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {/* Fancy Mines/Gems Popover Grid */}
                {minesMenuOpen && !isActive && (
                  <div
                    role="listbox"
                    className="absolute left-0 top-full mt-1.5 w-[275px] z-30 rounded-2xl bg-[#09152E]/95 backdrop-blur-xl border border-sky-400/40 shadow-[0_18px_40px_rgba(0,0,0,0.75)] p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between px-1 text-[10px] font-black uppercase tracking-wider text-sky-200/80">
                      <span>Select Mines & Safe Gems</span>
                      <span className="text-amber-300">Max 24</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 max-h-[210px] overflow-y-auto pr-0.5">
                      {mineOptions.map((m) => {
                        const selected = m === mineCount;
                        const firstMult = previewStepMultiplier(1, m, rtpBps);
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setMineCount(m);
                              setMinesMenuOpen(false);
                            }}
                            className={`px-2 py-1.5 rounded-xl border text-center transition flex flex-col items-center justify-center ${
                              selected
                                ? "bg-gradient-to-b from-amber-400 to-[#F5B82E] border-amber-200 text-slate-950 shadow-md"
                                : "bg-slate-900/85 hover:bg-sky-900/50 border-white/10 hover:border-sky-400/50 text-slate-100"
                            }`}
                          >
                            <span className="text-xs font-black font-mono-num leading-tight">
                              {m} 💣
                            </span>
                            <span
                              className={`text-[9px] font-mono-num ${
                                selected ? "text-slate-900 font-bold" : "text-emerald-300/90"
                              }`}
                            >
                              {firstMult.toFixed(2)}x
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="shrink-0 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#F5B82E] to-amber-400 text-slate-950 font-black font-mono-num text-xs shadow-[0_4px_14px_rgba(245,184,46,0.35)]">
                {isActive && session?.canCashout
                  ? `${session.multiplier.toFixed(2)}x · Next ${nextDisplayMult.toFixed(2)}x`
                  : `Next: ${nextDisplayMult.toFixed(2)}x`}
              </div>
            </div>

            {/* Centered Compact 5x5 Vault Grid */}
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2 max-w-[340px] mx-auto">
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
                    className={`relative aspect-square rounded-xl border-2 flex items-center justify-center transition-all duration-150 backdrop-blur-sm ${
                      hitMine
                        ? "bg-gradient-to-br from-rose-500 to-rose-700 border-rose-200 scale-95 shadow-[0_0_24px_rgba(239,68,68,0.85)] animate-mine-shake"
                        : isMine && isSettled
                          ? "bg-rose-950/75 border-rose-500/50 opacity-90"
                          : isRevealed
                            ? "bg-gradient-to-br from-emerald-500/45 to-teal-900/65 border-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.5)] animate-gem-pop"
                            : isSettled && !isMine
                              ? "bg-emerald-950/45 border-emerald-400/25 opacity-60"
                              : isActive
                                ? "bg-slate-900/80 hover:bg-slate-800/90 hover:-translate-y-0.5 hover:shadow-[0_6px_16px_rgba(245,184,46,0.28)] border-amber-400/40 hover:border-amber-300 cursor-pointer active:translate-y-0.5 active:scale-95 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_4px_0_rgba(7,11,20,0.9)]"
                                : "bg-slate-950/65 border-sky-300/20 opacity-85"
                    }`}
                  >
                    {isJustPicked && (
                      <span
                        key={lastRevealedTile.key}
                        className="absolute -top-2.5 z-20 px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950 text-[10px] font-black font-mono-num shadow animate-float-badge"
                      >
                        {lastRevealedTile.mult.toFixed(2)}x
                      </span>
                    )}

                    {isMine && isSettled ? (
                      hitMine ? (
                        <CachedLottie
                          key={`bomb-hit-${session?.id}-${idx}`}
                          src={LOTTIE_ASSETS.MINES_BOMB_LOSE}
                          loop={false}
                          autoplay
                          holdLastFrame
                          renderer="canvas"
                          className="w-full h-full"
                        />
                      ) : (
                        <CachedLottie
                          key={`bomb-reveal-${session?.id}-${idx}`}
                          src={LOTTIE_ASSETS.MINES_BOMB_LOSE}
                          loop={false}
                          autoplay={false}
                          initialFrameOffset={44}
                          renderer="canvas"
                          className="w-full h-full opacity-85"
                        />
                      )
                    ) : isRevealed ? (
                      <CachedLottie
                        key={`gem-${session?.id}-${idx}`}
                        src={LOTTIE_ASSETS.MINES_DIAMOND_WIN}
                        loop={false}
                        autoplay
                        holdLastFrame
                        renderer="canvas"
                        className="w-full h-full drop-shadow-[0_0_10px_rgba(52,211,153,0.75)]"
                      />
                    ) : isSettled ? (
                      <CachedLottie
                        key={`gem-missed-${session?.id}-${idx}`}
                        src={LOTTIE_ASSETS.MINES_DIAMOND_WIN}
                        loop={false}
                        autoplay={false}
                        initialFrameOffset={44}
                        renderer="canvas"
                        className="w-full h-full opacity-55"
                      />
                    ) : (
                      <CachedLottie
                        key={`chest-${idx}`}
                        src={LOTTIE_ASSETS.MINES_CHEST_IDLE}
                        loop
                        autoplay
                        initialFrameOffset="random"
                        renderer="canvas"
                        className="w-full h-full p-0.5"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Mid-Bar: RANDOM Pill + Live Win Status */}
            <div className="flex items-center justify-between gap-2 max-w-[340px] mx-auto">
              <button
                disabled={!isActive || busy}
                onClick={handleRandomPick}
                className="flex-1 py-1.5 px-3 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-sky-400/40 disabled:opacity-45 text-[11px] font-black uppercase tracking-wider text-sky-200 inline-flex items-center justify-center gap-1.5 transition"
              >
                <Wand2 className="w-3.5 h-3.5 text-amber-300" />
                Random
              </button>

              <div className="px-3 py-1.5 rounded-full bg-slate-950/80 border border-white/15 text-[11px] font-mono-num font-bold text-slate-200 shrink-0">
                {isActive && session
                  ? `${session.revealedTiles.length} 💎 · ${formatEtb(session.payoutPreview)}`
                  : session?.status === "cashed_out"
                    ? `Won ${formatEtb(session.payoutAmount)}`
                    : session?.status === "lost"
                      ? "Hit a Mine"
                      : `${25 - mineCount} 💎 Safe`}
              </div>
            </div>
          </div>

          {/* Play Area Bottom Controls Dock: Expanded Bet Amount Selector + Compact Bet Button */}
          <div className="bg-slate-950/85 border-t border-sky-300/20 rounded-b-2xl px-3 py-2.5">
            <div className="flex items-center gap-2 max-w-[480px] mx-auto">
              {/* Expanded Fancy Bet Amount Dropdown + Stepper */}
              <div ref={betMenuRef} className="relative flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1.5 bg-gradient-to-r from-[#0B1B38] to-[#0F264D] border border-sky-400/45 rounded-full pl-3 pr-1.5 py-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                  <button
                    type="button"
                    disabled={isActive}
                    onClick={() => {
                      setMinesMenuOpen(false);
                      setBetMenuOpen((v) => !v);
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={betMenuOpen}
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left py-0.5 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-amber-400/20 border border-amber-400/50 flex items-center justify-center shrink-0">
                        <Coins className="w-3.5 h-3.5 text-[#F5B82E]" />
                      </span>
                      <div className="min-w-0 leading-tight">
                        <span className="block text-[9px] font-bold uppercase tracking-wider text-sky-200/75">
                          Bet Amount
                        </span>
                        <span className="block text-xs sm:text-sm font-mono-num font-black text-white truncate">
                          {formatEtb(betAmount)}
                        </span>
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-sky-300 shrink-0 transition-transform duration-150 ${
                        betMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-white/10">
                    <button
                      type="button"
                      disabled={isActive || betAmount <= minBet}
                      onClick={() => stepBet(-1)}
                      aria-label="Decrease bet"
                      className="w-7 h-7 rounded-full bg-slate-900/90 hover:bg-sky-800/80 disabled:opacity-40 border border-sky-300/30 flex items-center justify-center text-white transition"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isActive || betAmount >= maxBet}
                      onClick={() => stepBet(1)}
                      aria-label="Increase bet"
                      className="w-7 h-7 rounded-full bg-slate-900/90 hover:bg-sky-800/80 disabled:opacity-40 border border-sky-300/30 flex items-center justify-center text-white transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Fancy Upward Bet Selector Popover */}
                {betMenuOpen && !isActive && (
                  <div
                    role="listbox"
                    className="absolute left-0 bottom-full mb-2 w-full min-w-[260px] z-30 rounded-2xl bg-[#09152E]/95 backdrop-blur-xl border border-sky-400/45 shadow-[0_18px_44px_rgba(0,0,0,0.8)] p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between px-1 text-[10px] font-black uppercase tracking-wider text-sky-200/80">
                      <span>Select Stake (ETB)</span>
                      <span className="text-amber-300">
                        {(minBet / 100).toFixed(0)}–{(maxBet / 100).toFixed(0)} ETB
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {stakeOptions.map((amt) => {
                        const selected = amt === betAmount;
                        return (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => {
                              setBetAmount(amt);
                              setBetMenuOpen(false);
                            }}
                            className={`px-2 py-2 rounded-xl border text-xs font-mono-num font-black transition flex items-center justify-center gap-1 ${
                              selected
                                ? "bg-gradient-to-b from-amber-400 to-[#F5B82E] border-amber-200 text-slate-950 shadow-md"
                                : "bg-slate-900/85 hover:bg-sky-900/50 border-white/10 hover:border-sky-400/50 text-white"
                            }`}
                          >
                            {(amt / 100).toFixed(0)}
                            {selected && <Check className="w-3 h-3" />}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() =>
                          setBetAmount(Math.max(minBet, Math.floor(betAmount / 2 / 100) * 100))
                        }
                        className="flex-1 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-[11px] font-bold text-sky-200"
                      >
                        1/2 Half
                      </button>
                      <button
                        type="button"
                        onClick={() => setBetAmount(Math.min(maxBet, betAmount * 2))}
                        className="flex-1 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-[11px] font-bold text-amber-300"
                      >
                        2x Double
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Compact Primary BET / CASH OUT Button */}
              <div className="shrink-0">
                {isActive ? (
                  <button
                    disabled={busy || !session?.canCashout}
                    onClick={handleCashout}
                    className="py-2.5 px-4 rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-xs shadow-[0_0_20px_rgba(16,185,129,0.45)] transition flex items-center justify-center gap-1.5 active:scale-[0.98] whitespace-nowrap"
                  >
                    <Coins className="w-3.5 h-3.5 shrink-0" />
                    {session?.canCashout ? `CASH ${formatEtb(session.payoutPreview)}` : "PICK GEM"}
                  </button>
                ) : (
                  <button
                    disabled={busy}
                    onClick={handleStart}
                    className="min-w-[116px] py-2.5 px-4 rounded-full bg-gradient-to-r from-emerald-500 via-lime-400 to-emerald-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-xs shadow-[0_4px_16px_rgba(34,197,94,0.35)] transition flex items-center justify-center gap-1.5 active:scale-[0.98] whitespace-nowrap"
                  >
                    {session ? <RotateCcw className="w-3.5 h-3.5 shrink-0" /> : <Sparkles className="w-3.5 h-3.5 shrink-0" />}
                    BET
                  </button>
                )}
              </div>
            </div>

            {/* Compact Footer: Seed Hash, Recent Runs, Demo Reset */}
            <div className="mt-2 pt-1.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 max-w-[480px] mx-auto">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                {session ? (
                  <span>
                    Seed <code className="font-mono text-slate-300">{session.serverSeedHash.slice(0, 12)}…</code>
                  </span>
                ) : (
                  <span>Provably Fair 5×5</span>
                )}
              </span>

              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {history.slice(0, 4).map((h) => (
                  <span
                    key={h.id}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono-num border ${
                      h.status === "cashed_out"
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-400"
                    }`}
                  >
                    {h.mineCount}💣 {h.status === "cashed_out" ? `${h.multiplier.toFixed(2)}x` : "✕"}
                  </span>
                ))}
                {!token && mode === "demo" && (
                  <button
                    onClick={() => onDemoBalanceUpdate(100000)}
                    className="px-2 py-0.5 rounded border border-white/15 text-[9px] font-bold text-slate-300 hover:bg-white/10"
                  >
                    Reset Demo
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
