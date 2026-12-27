"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RotateCcw,
  Volume2,
  VolumeX,
  Zap,
  Play,
  Repeat,
  Square,
  Info,
  Minus,
  Plus,
  Trophy,
  Gauge,
  RefreshCw,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, t, formatEtb } from "@/lib/i18n";
import { slotAudio } from "@/lib/slotAudio";
import { gameAudio } from "@/lib/gameAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";
import { HiLoWinVfx, HiLoWinVfxState } from "@/components/HiLoWinVfx";
import { BarSymbolId, SlotSymbolArtwork } from "@/components/SlotIcons";

type SpinSpeed = "normal" | "fast" | "turbo";

const PAYTABLE_LIST: Array<{ sym: BarSymbolId; name: string; mult: string; note?: string }> = [
  { sym: "WHISKY", name: "Whisky", mult: "250x" },
  { sym: "BEER", name: "Beer", mult: "100x" },
  { sym: "AREQE", name: "Areqe", mult: "50x" },
  { sym: "TEJE", name: "Teje", mult: "25x" },
  { sym: "DRAFT", name: "Draft", mult: "10x" },
  { sym: "TELA", name: "Tela", mult: "5x" },
  { sym: "CIGARETTE", name: "Wild", mult: "250x", note: "Substitutes all drinks" },
  { sym: "WEED", name: "Bonus", mult: "30x–700x", note: "3x anywhere random bonus" },
];

const REEL_STRIP_DEMO: BarSymbolId[] = [
  "WHISKY",
  "TELA",
  "DRAFT",
  "AREQE",
  "CIGARETTE",
  "TEJE",
  "BEER",
  "WEED",
  "TELA",
  "DRAFT",
  "TEJE",
  "BEER",
];

const INITIAL_GRID: BarSymbolId[][] = [
  ["AREQE", "CIGARETTE", "TEJE"],
  ["WHISKY", "BEER", "WHISKY"],
  ["DRAFT", "WEED", "TELA"],
];

const BET_STEPS = [100, 500, 1000, 2500, 5000];
const AUTO_COUNTS = [10, 25, 50, 100];

const SPEED_CONFIG: Record<SpinSpeed, { delays: [number, number, number]; gapMs: number; tickMs: number }> = {
  normal: { delays: [420, 820, 1250], gapMs: 550, tickMs: 90 },
  fast: { delays: [210, 390, 580], gapMs: 300, tickMs: 65 },
  turbo: { delays: [90, 165, 240], gapMs: 160, tickMs: 45 },
};

function getWinningCells(
  grid: BarSymbolId[][],
  winType: string | null,
): Set<string> {
  const winners = new Set<string>();
  if (!winType) return winners;
  if (winType === "BONUS_WEED" || winType === "SCATTER_WEED") {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (grid[r][c] === "WEED") winners.add(`${r}-${c}`);
      }
    }
    return winners;
  }
  if (winType.startsWith("3x_")) {
    winners.add("1-0");
    winners.add("1-1");
    winners.add("1-2");
    return winners;
  }
  if (winType.startsWith("2x_")) {
    winners.add("1-0");
    winners.add("1-1");
    return winners;
  }
  return winners;
}

export function DemoSlot({
  locale,
  token,
  demoBalance,
  onDemoBalanceUpdate,
  onToast,
}: {
  locale: Locale;
  token: string | null;
  demoBalance: number;
  onDemoBalanceUpdate: (val: number) => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [grid, setGrid] = useState<BarSymbolId[][]>(INITIAL_GRID);
  const [betAmount, setBetAmount] = useState(500);
  const [speed, setSpeed] = useState<SpinSpeed>("normal");
  const [soundOn, setSoundOn] = useState(true);
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    gameAudio.setIntensity(spinning ? "climax" : "calm");
  }, [spinning]);
  const [reelSpinning, setReelSpinning] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [reelLanding, setReelLanding] = useState<[number, number, number]>([0, 0, 0]);
  const [lastWin, setLastWin] = useState<{
    winAmount: number;
    multiplier: number;
    winType: string | null;
    bonusTriggered: boolean;
    winCells: Set<string>;
  } | null>(null);
  const [autoRemaining, setAutoRemaining] = useState(0);
  const [autoMenuOpen, setAutoMenuOpen] = useState(false);
  const [showPaytable, setShowPaytable] = useState(false);
  const [confettiActive, setConfettiActive] = useState(false);
  const [winCelebration, setWinCelebration] = useState<HiLoWinVfxState | null>(null);
  const [statusText, setStatusText] = useState<string>("GOOD LUCK!");
  const [slotConfig, setSlotConfig] = useState<{
    enabled: boolean;
    targetRtpBps: number;
    minBetSantim: number;
    maxBetSantim: number;
  } | null>(null);

  useEffect(() => {
    apiFetch<{ enabled: boolean; targetRtpBps: number; minBetSantim: number; maxBetSantim: number }>("/games/slot/config")
      .then((cfg) => {
        setSlotConfig(cfg);
        setBetAmount((prev) => Math.min(cfg.maxBetSantim, Math.max(cfg.minBetSantim, prev)));
        if (!cfg.enabled) setStatusText("PAUSED BY ADMIN");
      })
      .catch(() => {
        /* fallback */
      });
  }, []);

  const mountedRef = useRef(true);
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundOnRef = useRef(true);
  const speedRef = useRef<SpinSpeed>("normal");
  const autoRemainingRef = useRef(0);
  const spinningRef = useRef(false);

  soundOnRef.current = soundOn;
  speedRef.current = speed;
  autoRemainingRef.current = autoRemaining;
  spinningRef.current = spinning;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      timeoutsRef.current.forEach(clearTimeout);
      if (tickTimerRef.current) clearInterval(tickTimerRef.current);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    };
  }, []);

  const clearTimers = () => {
    timeoutsRef.current.forEach(clearTimeout);
    timeoutsRef.current = [];
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  };

  const stopAutoSpin = useCallback(() => {
    setAutoRemaining(0);
    autoRemainingRef.current = 0;
    if (autoTimerRef.current) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }, []);

  const runSpin = useCallback(async () => {
    if (spinningRef.current) return;
    slotAudio.unlock();
    clearTimers();
    setAutoMenuOpen(false);
    setConfettiActive(false);
    setLastWin(null);
    setSpinning(true);
    spinningRef.current = true;
    setReelSpinning([true, true, true]);
    setStatusText("SPINNING...");

    if (soundOnRef.current) {
      const pourDur = SPEED_CONFIG[speedRef.current].delays[2] / 1000 + 0.18;
      slotAudio.startPouring(pourDur);
    }

    let apiRes: {
      grid: BarSymbolId[][];
      winAmount: number;
      multiplier: number;
      winType: string | null;
      bonusTriggered?: boolean;
      balanceAfter: number;
    };

    try {
      apiRes = await apiFetch("/games/demo-slot/spin", {
        method: "POST",
        token,
        body: JSON.stringify({ betAmount }),
      });
    } catch (e) {
      clearTimers();
      slotAudio.stopPouring();
      setSpinning(false);
      spinningRef.current = false;
      setReelSpinning([false, false, false]);
      stopAutoSpin();
      setStatusText("GOOD LUCK!");
      onToast((e as Error).message, true);
      return;
    }

    if (!mountedRef.current) return;

    const cfg = SPEED_CONFIG[speedRef.current];
    const [d0, d1, d2] = cfg.delays;

    const scheduleStop = (col: 0 | 1 | 2, delay: number) => {
      const tId = setTimeout(() => {
        if (!mountedRef.current) return;

        setGrid((prev) => [
          prev[0].map((v, idx) => (idx === col ? apiRes.grid[0][col] : v)),
          prev[1].map((v, idx) => (idx === col ? apiRes.grid[1][col] : v)),
          prev[2].map((v, idx) => (idx === col ? apiRes.grid[2][col] : v)),
        ]);

        setReelSpinning((prev) => {
          const next: [boolean, boolean, boolean] = [...prev] as [boolean, boolean, boolean];
          next[col] = false;
          return next;
        });

        setReelLanding((prev) => {
          const next: [number, number, number] = [...prev] as [number, number, number];
          next[col] = prev[col] + 1;
          return next;
        });

        const colSyms = [apiRes.grid[0][col], apiRes.grid[1][col], apiRes.grid[2][col]];
        const hasHighlight = colSyms.includes("WHISKY") || colSyms.includes("WEED") || colSyms.includes("CIGARETTE");
        if (soundOnRef.current) {
          slotAudio.playReelStop(col, hasHighlight);
        }

        if (col === 2) {
          if (tickTimerRef.current) {
            clearInterval(tickTimerRef.current);
            tickTimerRef.current = null;
          }
          setSpinning(false);
          spinningRef.current = false;
          onDemoBalanceUpdate(apiRes.balanceAfter);

          const winCells = getWinningCells(apiRes.grid, apiRes.winType);
          const bonusHit = Boolean(apiRes.bonusTriggered);

          if (apiRes.winAmount > 0) {
            setLastWin({
              winAmount: apiRes.winAmount,
              multiplier: apiRes.multiplier,
              winType: apiRes.winType,
              bonusTriggered: bonusHit,
              winCells,
            });
            setStatusText(
              bonusHit
                ? `WEED BONUS ${apiRes.multiplier}x!`
                : `WIN ${formatEtb(apiRes.winAmount)}`,
            );
            if (soundOnRef.current) slotAudio.playWin(apiRes.multiplier);
            setConfettiActive(true);
            setWinCelebration({
              id: Date.now(),
              amountText: formatEtb(apiRes.winAmount),
              multiplierText: `${apiRes.multiplier}x`,
              title: bonusHit ? "BONUS WIN" : apiRes.multiplier >= 10 ? "BIG WIN" : "WINNER",
              detail: "Addis Bar Slots",
            });
            onToast(
              bonusHit
                ? `WEED BONUS TRIGGERED! ${apiRes.multiplier}x (+${formatEtb(apiRes.winAmount)})`
                : `WIN +${formatEtb(apiRes.winAmount)} (${apiRes.multiplier}x)`,
            );
          } else {
            setLastWin({
              winAmount: 0,
              multiplier: 0,
              winType: null,
              bonusTriggered: false,
              winCells: new Set(),
            });
            setStatusText("GOOD LUCK!");
            if (soundOnRef.current) slotAudio.playMiss();
          }

          if (autoRemainingRef.current > 0) {
            const nextLeft = autoRemainingRef.current - 1;
            setAutoRemaining(nextLeft);
            autoRemainingRef.current = nextLeft;
            if (nextLeft > 0 && apiRes.balanceAfter >= betAmount) {
              autoTimerRef.current = setTimeout(() => {
                runSpin();
              }, SPEED_CONFIG[speedRef.current].gapMs);
            } else {
              setAutoRemaining(0);
              autoRemainingRef.current = 0;
              if (apiRes.balanceAfter < betAmount) {
                onToast("Auto-Spin stopped: Demo balance low — tap Reset.", true);
              }
            }
          }
        }
      }, delay);
      timeoutsRef.current.push(tId);
    };

    scheduleStop(0, d0);
    scheduleStop(1, d1);
    scheduleStop(2, d2);
  }, [betAmount, token, onDemoBalanceUpdate, onToast, stopAutoSpin]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "BUTTON") {
        e.preventDefault();
        runSpin();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [runSpin]);

  const startAutoSpin = (count: number) => {
    slotAudio.unlock();
    if (soundOn) slotAudio.playButtonClick();
    setAutoMenuOpen(false);
    setAutoRemaining(count);
    autoRemainingRef.current = count;
    if (!spinningRef.current) runSpin();
  };

  const allowedBetSteps = useMemo(() => {
    const filtered = BET_STEPS.filter(
      (amt) => !slotConfig || (amt >= slotConfig.minBetSantim && amt <= slotConfig.maxBetSantim),
    );
    return filtered.length > 0 ? filtered : [slotConfig?.minBetSantim ?? 500];
  }, [slotConfig]);

  const stepBet = (dir: -1 | 1) => {
    slotAudio.unlock();
    if (soundOn) slotAudio.playButtonClick();
    const idx = allowedBetSteps.indexOf(betAmount);
    const nextIdx = Math.min(allowedBetSteps.length - 1, Math.max(0, (idx === -1 ? 0 : idx) + dir));
    setBetAmount(allowedBetSteps[nextIdx]);
  };

  const handleReset = async () => {
    slotAudio.unlock();
    stopAutoSpin();
    if (!token) {
      onDemoBalanceUpdate(100000);
      onToast("Demo balance reset to 1,000.00 ETB");
      return;
    }
    try {
      const res = await apiFetch<{ balance: number }>("/games/demo-slot/reset", { method: "POST", token });
      onDemoBalanceUpdate(res.balance);
      onToast("Demo balance reset to 1,000.00 ETB");
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const handleConfettiDone = useCallback(() => setConfettiActive(false), []);

  const isWin = (lastWin?.winAmount ?? 0) > 0;
  const weedCountOnStopped = useMemo(() => {
    let c = 0;
    if (!reelSpinning[0]) for (let r = 0; r < 3; r++) if (grid[r][0] === "WEED") c++;
    if (!reelSpinning[1]) for (let r = 0; r < 3; r++) if (grid[r][1] === "WEED") c++;
    return c;
  }, [grid, reelSpinning]);

  const anticipationCol2 =
    reelSpinning[2] &&
    !reelSpinning[0] &&
    !reelSpinning[1] &&
    (grid[1][0] === grid[1][1] ||
      grid[1][0] === "CIGARETTE" ||
      grid[1][1] === "CIGARETTE" ||
      weedCountOnStopped >= 2);

  const scrollClass =
    speed === "turbo"
      ? "animate-reel-scroll-turbo"
      : speed === "fast"
        ? "animate-reel-scroll-fast"
        : "animate-reel-scroll-normal";

  const winTierLabel = useMemo(() => {
    if (!lastWin || lastWin.winAmount <= 0) return null;
    if (lastWin.bonusTriggered) return `WEED BONUS ${lastWin.multiplier}x!`;
    if (lastWin.multiplier >= 50) return "MEGA WIN!";
    if (lastWin.multiplier >= 10) return "BIG WIN!";
    return "WIN!";
  }, [lastWin]);

  return (
    <div className="max-w-6xl mx-auto space-y-3">
      <ConfettiCannon active={confettiActive} onDone={handleConfettiDone} />
      <HiLoWinVfx celebration={winCelebration} onDone={() => setWinCelebration(null)} />

      {/* PRAGMATIC PLAY / FUGASO FULL-BLEED LIQUOR BAR STAGE (LARGE PANORAMIC BACKDROP) */}
      <div
        className="relative rounded-md overflow-hidden border-2 border-amber-500/70 dark:border-[#F5B82E]/50 shadow-2xl bg-cover bg-center min-h-[470px] sm:min-h-[600px] lg:min-h-[660px] flex flex-col justify-between"
        style={{ backgroundImage: "url('/images/game-background.png')" }}
      >
        {/* Subtle Atmospheric Vignette so the Bar Lamps, Shelves & Neon Sign remain clearly visible */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/20 to-black/75 pointer-events-none" />

        <div className="relative z-10 flex-1 p-3 sm:p-6 lg:p-10 flex flex-col items-center justify-between gap-4 sm:gap-6">
          {/* TOP JACKPOT TIERS BAR + TITLE CREST */}
          <div className="w-full max-w-xl grid grid-cols-5 gap-1 sm:gap-2 items-end mt-1 sm:mt-4">
            <div className="rounded bg-gradient-to-b from-sky-600 to-blue-900 border-2 border-amber-400 px-1 py-1 text-center shadow-lg">
              <div className="text-[8px] sm:text-[9px] font-black text-sky-200 tracking-wider">MINI</div>
              <div className="text-[10px] sm:text-xs font-black font-mono-num text-white truncate">
                {formatEtb(betAmount * 25)}
              </div>
            </div>
            <div className="rounded bg-gradient-to-b from-emerald-600 to-emerald-950 border-2 border-amber-400 px-1 py-1 text-center shadow-lg">
              <div className="text-[8px] sm:text-[9px] font-black text-emerald-200 tracking-wider">MINOR</div>
              <div className="text-[10px] sm:text-xs font-black font-mono-num text-white truncate">
                {formatEtb(betAmount * 50)}
              </div>
            </div>
            <div className="rounded bg-gradient-to-b from-amber-400 via-amber-500 to-amber-700 border-2 border-yellow-200 px-1.5 py-1.5 text-center shadow-xl">
              <div className="text-[9px] sm:text-[11px] font-black text-slate-950 leading-tight uppercase tracking-tight">
                Addis Bar
              </div>
              <div className="text-[8px] font-extrabold text-amber-950 uppercase">Demo Slots</div>
            </div>
            <div className="rounded bg-gradient-to-b from-purple-600 to-purple-950 border-2 border-amber-400 px-1 py-1 text-center shadow-lg">
              <div className="text-[8px] sm:text-[9px] font-black text-purple-200 tracking-wider">MAJOR</div>
              <div className="text-[10px] sm:text-xs font-black font-mono-num text-white truncate">
                {formatEtb(betAmount * 100)}
              </div>
            </div>
            <div className="rounded bg-gradient-to-b from-rose-600 to-red-950 border-2 border-amber-400 px-1 py-1 text-center shadow-lg">
              <div className="text-[8px] sm:text-[9px] font-black text-amber-200 tracking-wider">BONUS</div>
              <div className="text-[10px] sm:text-xs font-black font-mono-num text-yellow-300 truncate">
                {formatEtb(betAmount * 700)}
              </div>
            </div>
          </div>

          {/* ORNATE GOLD METALLIC REEL CABINET */}
          <div className="relative w-full max-w-xl rounded-md p-[5px] sm:p-2 bg-gradient-to-b from-yellow-300 via-amber-500 to-amber-800 shadow-[0_14px_45px_rgba(0,0,0,0.88)]">
            <div className="relative rounded bg-[#140A1C]/92 backdrop-blur-sm overflow-hidden border border-amber-950">
              {/* Top & Bottom Reel Drum Vignettes */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-7 bg-gradient-to-b from-black/65 to-transparent z-10" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-black/65 to-transparent z-10" />

              {/* Glowing Horizontal Center Payline Rail */}
              <div
                className={`pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-10 h-[3px] overflow-hidden transition-opacity ${
                  isWin ? "opacity-100" : spinning ? "opacity-80" : "opacity-30"
                }`}
              >
                <div
                  className={`h-full w-full ${
                    isWin
                      ? "bg-gradient-to-r from-amber-300 via-emerald-400 to-amber-300 shadow-[0_0_18px_rgba(16,185,129,0.95)]"
                      : "bg-amber-400/60"
                  }`}
                />
                {(spinning || isWin) && (
                  <div className="animate-payline-sweep absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white to-transparent" />
                )}
              </div>

              {/* 3 BORDERLESS VELVET REEL COLUMNS */}
              <div className="grid grid-cols-3 divide-x divide-amber-500/35 h-[246px] sm:h-[312px]">
                {([0, 1, 2] as const).map((col) => {
                  const isColSpinning = reelSpinning[col];
                  const isAnticipating = col === 2 && anticipationCol2;

                  return (
                    <div
                      key={col}
                      className={`relative h-full overflow-hidden transition-all ${
                        isAnticipating
                          ? "bg-amber-500/15 shadow-[inset_0_0_28px_rgba(245,184,46,0.5)]"
                          : isColSpinning
                            ? "shadow-[inset_0_0_20px_rgba(245,184,46,0.22)]"
                            : ""
                      }`}
                    >
                      {isColSpinning ? (
                        <div className={`${scrollClass} flex flex-col items-center will-change-transform blur-[0.8px]`}>
                          {[...REEL_STRIP_DEMO, ...REEL_STRIP_DEMO].map((sym, idx) => (
                            <div key={idx} className="w-full h-[82px] sm:h-[104px] shrink-0 p-0.5 sm:p-1 flex items-center justify-center">
                              <SlotSymbolArtwork symbol={sym} className="w-full h-full" />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div
                          key={`land-${col}-${reelLanding[col]}`}
                          className="animate-reel-land h-full flex flex-col justify-between"
                        >
                          {([0, 1, 2] as const).map((row) => {
                            const sym = grid[row][col];
                            const cellKey = `${row}-${col}`;
                            const isWinnerCell = isWin && Boolean(lastWin?.winCells.has(cellKey));
                            const isCenter = row === 1;

                            return (
                              <div
                                key={row}
                                className={`relative h-[82px] sm:h-[104px] p-0.5 sm:p-1 flex items-center justify-center transition-all ${
                                  isWinnerCell
                                    ? "z-20"
                                    : isWin
                                      ? "opacity-45"
                                      : isCenter
                                        ? "opacity-100"
                                        : "opacity-85"
                                }`}
                              >
                                {isWinnerCell && (
                                  <div className="pointer-events-none absolute inset-1 rounded-full bg-amber-400/30 blur-md animate-pulse" />
                                )}
                                <div className={`w-full h-full ${isWinnerCell ? "animate-symbol-win" : ""}`}>
                                  <SlotSymbolArtwork symbol={sym} className="w-full h-full" />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* FLOATING BIG WIN / BONUS OVERLAY */}
              {winTierLabel && lastWin && (
                <div className="pointer-events-none absolute inset-x-0 bottom-2 z-30 flex justify-center px-3">
                  <div className="animate-win-modal inline-flex items-center gap-2 px-4 py-1.5 rounded bg-gradient-to-r from-amber-500 via-yellow-300 to-emerald-500 text-slate-950 font-black text-xs sm:text-sm shadow-2xl border-2 border-white">
                    <Trophy className="w-4 h-4 shrink-0" />
                    <span>{winTierLabel}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-950 text-amber-300 font-mono-num text-[11px]">
                      {lastWin.multiplier}x
                    </span>
                    <span className="font-mono-num">+{formatEtb(lastWin.winAmount)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* DEDICATED FIXED-HEIGHT STATUS BANNER BETWEEN REEL CABINET & CONTROLS */}
          <div className="w-full max-w-xl h-10 sm:h-11 rounded-md bg-black/80 backdrop-blur-md border border-amber-500/40 px-3 sm:px-4 flex items-center justify-between gap-3 text-white shadow-lg overflow-hidden">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  spinning
                    ? "bg-amber-400 animate-ping"
                    : isWin
                      ? "bg-emerald-400 animate-pulse"
                      : "bg-amber-300/70"
                }`}
              />
              <span
                className={`text-xs sm:text-sm font-black tracking-wide uppercase font-mono-num truncate ${
                  isWin ? "text-amber-300" : "text-white"
                }`}
              >
                {statusText}
              </span>
            </div>
            <div className="text-[10px] text-amber-200/85 font-extrabold uppercase tracking-wider shrink-0 font-mono-num">
              {speed} {autoRemaining > 0 ? `• AUTO ${autoRemaining}` : ""}
            </div>
          </div>

          {/* PRAGMATIC PLAY BOTTOM HUD BAR OVER WOODEN BAR COUNTER */}
          <div className="w-full max-w-xl rounded-md bg-black/80 backdrop-blur-md border border-amber-500/40 px-2.5 sm:px-4 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-white shadow-xl">
            {/* Left Cluster: Sound, Info, Reset, Credit & Bet */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => {
                    slotAudio.unlock();
                    setSoundOn((v) => !v);
                  }}
                  className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition active:scale-90"
                  title={soundOn ? "Mute" : "Unmute"}
                >
                  {soundOn ? <Volume2 className="w-3.5 h-3.5 text-amber-300" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
                </button>
                <button
                  onClick={() => setShowPaytable((v) => !v)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition active:scale-90 ${
                    showPaytable ? "bg-amber-400 text-slate-950" : "bg-white/10 hover:bg-white/20 text-white"
                  }`}
                  title="Paytable & Rules"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handleReset}
                  className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition active:scale-90"
                  title="Reset Demo Balance"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-emerald-300" />
                </button>
              </div>

              <div className="leading-tight font-mono-num min-w-0">
                <div className="text-[10px] sm:text-xs font-extrabold text-slate-200 truncate">
                  <span className="text-amber-400 mr-1">CREDIT</span>
                  {formatEtb(demoBalance)}
                </div>
                <div className="text-[10px] sm:text-xs font-extrabold text-slate-300 truncate">
                  <span className="text-amber-400 mr-1">BET</span>
                  {formatEtb(betAmount)}
                </div>
              </div>
            </div>

            {/* Right Cluster: Speed + - / Circular Pragmatic Spin / + + Auto */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
              {/* Speed Pill */}
              <div className="flex items-center bg-white/10 rounded p-0.5 border border-white/15 shrink-0">
                {(
                  [
                    { id: "normal", icon: <Play className="w-3 h-3" />, title: "Normal Speed" },
                    { id: "fast", icon: <Gauge className="w-3 h-3" />, title: "Fast Speed" },
                    { id: "turbo", icon: <Zap className="w-3 h-3" />, title: "Turbo Speed" },
                  ] as const
                ).map((sp) => (
                  <button
                    key={sp.id}
                    title={sp.title}
                    onClick={() => {
                      slotAudio.unlock();
                      if (soundOn) slotAudio.playButtonClick();
                      setSpeed(sp.id);
                    }}
                    className={`p-1 rounded transition active:scale-90 ${
                      speed === sp.id
                        ? sp.id === "turbo"
                          ? "bg-rose-600 text-white"
                          : sp.id === "fast"
                            ? "bg-amber-400 text-slate-950"
                            : "bg-white text-slate-950"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    {sp.icon}
                  </button>
                ))}
              </div>

              <button
                disabled={spinning || autoRemaining > 0}
                onClick={() => stepBet(-1)}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 flex items-center justify-center disabled:opacity-40 active:scale-90 transition shrink-0"
                title="Decrease Bet"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>

              {/* Pragmatic Play Circular Spin Button + Nested Autoplay */}
              <div className="flex flex-col items-center shrink-0">
                <button
                  disabled={spinning || (slotConfig !== null && !slotConfig.enabled)}
                  onClick={runSpin}
                  className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 rounded-full bg-gradient-to-b from-amber-300 via-[#F5B82E] to-amber-600 hover:brightness-110 active:scale-95 disabled:opacity-70 text-slate-950 border-2 border-white shadow-[0_0_20px_rgba(245,184,46,0.65)] flex items-center justify-center transition"
                  title={slotConfig && !slotConfig.enabled ? "Paused by Admin" : "SPIN (Spacebar)"}
                >
                  <RefreshCw className={`w-6 h-6 stroke-[2.6] ${spinning ? "animate-spin" : ""}`} />
                </button>
                {autoRemaining > 0 ? (
                  <button
                    onClick={stopAutoSpin}
                    className="-mt-2 px-2 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black border border-white/60 shadow flex items-center gap-0.5 active:scale-90"
                  >
                    <Square className="w-2.5 h-2.5 fill-current" />
                    {autoRemaining}
                  </button>
                ) : (
                  <button
                    disabled={spinning}
                    onClick={() => {
                      slotAudio.unlock();
                      if (soundOn) slotAudio.playButtonClick();
                      setAutoMenuOpen((v) => !v);
                    }}
                    className="-mt-2 px-2 py-0.5 rounded bg-slate-950 hover:bg-slate-800 text-amber-300 text-[9px] font-black border border-amber-400/70 shadow flex items-center gap-0.5 active:scale-90 disabled:opacity-50"
                  >
                    <Repeat className="w-2.5 h-2.5" />
                    AUTO
                  </button>
                )}
              </div>

              <button
                disabled={spinning || autoRemaining > 0}
                onClick={() => stepBet(1)}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 flex items-center justify-center disabled:opacity-40 active:scale-90 transition"
                title="Increase Bet"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              {/* Autoplay Count Popover */}
              {autoMenuOpen && autoRemaining === 0 && (
                <div className="animate-tab-in absolute bottom-full right-0 mb-3 w-44 rounded-md bg-slate-950/95 border border-amber-400/60 p-2 shadow-2xl z-40 space-y-1.5">
                  <div className="text-[9px] font-black uppercase tracking-wider text-amber-300 px-1">
                    Autoplay Spins
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {AUTO_COUNTS.map((cnt) => (
                      <button
                        key={cnt}
                        onClick={() => startAutoSpin(cnt)}
                        className="py-1.5 rounded bg-white/10 hover:bg-[#F5B82E] hover:text-slate-950 text-white font-black font-mono-num text-xs border border-white/15 transition active:scale-95"
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* COLLAPSIBLE PAYTABLE DRAWER */}
      {showPaytable && (
        <div className="animate-tab-in rounded-md bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/10 p-3 space-y-2 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="font-extrabold text-slate-900 dark:text-white">
              Liquor Bar Paytable (3×3 Center Payline • Wild &amp; Scatter Bonus)
            </span>
            <span className="font-mono-num text-amber-700 dark:text-[#F5B82E] font-bold">
              3× Weed Leaf = 30x–700x Random Bonus • 2× Weed = 2x
            </span>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 text-center">
            {PAYTABLE_LIST.map((item) => (
              <div
                key={item.sym}
                className="bg-slate-50 dark:bg-[#141B2D] border border-slate-200 dark:border-white/[0.08] rounded p-1.5 flex flex-col items-center"
              >
                <div className="w-10 h-10">
                  <SlotSymbolArtwork symbol={item.sym} />
                </div>
                <div className="text-[10px] font-bold text-slate-800 dark:text-slate-200 mt-0.5">{item.name}</div>
                <div className="text-[10px] font-black font-mono-num text-amber-600 dark:text-[#F5B82E]">{item.mult}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
