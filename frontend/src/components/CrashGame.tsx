"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Plane,
  Coins,
  ShieldCheck,
  Zap,
  Clock,
  Users,
  Volume2,
  VolumeX,
  Music,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { gameAudio } from "@/lib/gameAudio";
import { lottieCache, LOTTIE_ASSETS } from "@/lib/lottieCache";
import { CachedLottie } from "@/components/CachedLottie";
import { WinCelebrationOverlay, WinCelebrationState } from "@/components/WinCelebrationOverlay";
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

const CLOUDS = [
  { id: 1, top: "12%", scale: 1.0, opacity: 0.22, speedFactor: 0.55, offset: 15 },
  { id: 2, top: "32%", scale: 0.78, opacity: 0.17, speedFactor: 0.85, offset: 65 },
  { id: 3, top: "56%", scale: 1.12, opacity: 0.2, speedFactor: 1.15, offset: 105 },
  { id: 4, top: "24%", scale: 0.65, opacity: 0.14, speedFactor: 1.35, offset: 40 },
];

const WIND_STREAKS = [
  { id: 1, top: "18%", width: 90, speedFactor: 2.2, offset: 10 },
  { id: 2, top: "38%", width: 130, speedFactor: 2.8, offset: 45 },
  { id: 3, top: "52%", width: 75, speedFactor: 2.4, offset: 82 },
  { id: 4, top: "68%", width: 115, speedFactor: 3.1, offset: 25 },
  { id: 5, top: "80%", width: 95, speedFactor: 2.6, offset: 68 },
];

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
  const [sfxOn, setSfxOn] = useState(true);
  const [musicOn, setMusicOn] = useState(() => gameAudio.isMusicEnabled());

  const [liveMult, setLiveMult] = useState<number>(1.0);
  const [countdownFloat, setCountdownFloat] = useState<number>(0);

  const [guestBetId, setGuestBetId] = useState<string | null>(null);
  const [guestBetRoundId, setGuestBetRoundId] = useState<string | null>(null);
  const [floatingCashout, setFloatingCashout] = useState<{ text: string; key: number } | null>(null);
  const [celebration, setCelebration] = useState<WinCelebrationState | null>(null);
  const [crashDisplay, setCrashDisplay] = useState<{
    roundId: string;
    templateId: string;
    crashPoint: number;
    curveProgress: number;
    jetX: number;
    jetY: number;
  } | null>(null);

  const demoBalanceRef = useRef(demoBalance);
  demoBalanceRef.current = demoBalance;
  const serverOffsetRef = useRef<number>(0);
  const guestBetIdRef = useRef<string | null>(null);
  guestBetIdRef.current = guestBetId;
  const myBetIdsRef = useRef<Set<string>>(new Set());
  const celebratedBetIdsRef = useRef<Set<string>>(new Set());
  const crashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedTplIdRef = useRef<string | null>(null);
  selectedTplIdRef.current = selectedTplId;
  const cloudElRefs = useRef<Array<HTMLDivElement | null>>([]);
  const streakElRefs = useRef<Array<HTMLDivElement | null>>([]);
  const scrollPhaseRef = useRef<number>(0);
  const lastRafTsRef = useRef<number>(0);
  const liveMultRef = useRef<number>(1.0);
  const crashDisplayRef = useRef<typeof crashDisplay>(null);
  crashDisplayRef.current = crashDisplay;

  const triggerCelebration = useCallback(
    (betId: string, cashoutMultiplier: number, payoutAmount: number) => {
      if (celebratedBetIdsRef.current.has(betId)) return;
      celebratedBetIdsRef.current.add(betId);
      setCelebration({
        id: Date.now(),
        multiplierText: `${cashoutMultiplier.toFixed(2)}x`,
        amountText: formatEtb(payoutAmount),
        showBanner: cashoutMultiplier >= 3.0,
      });
    },
    [],
  );

  const loadRooms = useCallback(async () => {
    try {
      const data = await apiFetch<{ config: CrashConfig; serverNow?: string; rooms: CrashRoom[] }>("/crash/rooms", { token });
      if (data.serverNow) {
        serverOffsetRef.current = new Date(data.serverNow).getTime() - Date.now();
      }
      setConfig(data.config);
      setRooms(data.rooms);
      setSelectedTplId((prev) => prev || data.rooms[0]?.template.id || null);
    } catch {
      /* ignore softly */
    }
  }, [token]);

  useEffect(() => {
    loadRooms();
    void lottieCache.preload([
      LOTTIE_ASSETS.ADDIS_JET_3D,
      LOTTIE_ASSETS.ADDIS_JET_CRASH,
      LOTTIE_ASSETS.BIG_WIN_BANNER,
      LOTTIE_ASSETS.ETHIOPIA_BIRR_COINS,
    ]);
  }, [loadRooms]);

  useEffect(() => {
    setMusicOn(gameAudio.isMusicEnabled());
    return gameAudio.subscribe(() => setMusicOn(gameAudio.isMusicEnabled()));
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
      if (payload.templateId === selectedTplIdRef.current) {
        if (crashTimerRef.current) {
          clearTimeout(crashTimerRef.current);
          crashTimerRef.current = null;
        }
        setCrashDisplay(null);
        gameAudio.playJetTakeoff();
        gameAudio.startJetEngine(1.0);
      }
      setRooms((prev) =>
        prev.map((r) =>
          r.template.id === payload.templateId && r.round.id === payload.roundId
            ? { ...r, round: { ...r.round, status: "flying", startedAt: payload.startedAt, currentMultiplier: 1 } }
            : r,
        ),
      );
    });

    socket.on("crash:crashed", (payload: { templateId: string; roundId: string; crashPoint: number }) => {
      if (payload.templateId === selectedTplIdRef.current) {
        gameAudio.playCrashBoom();
        const prog = Math.min(1, Math.log(Math.max(1, payload.crashPoint)) / Math.log(10));
        const cx = 34 + prog * 318;
        const cy = 186 - Math.pow(prog, 1.25) * 145;
        setCrashDisplay({
          roundId: payload.roundId,
          templateId: payload.templateId,
          crashPoint: payload.crashPoint,
          curveProgress: prog,
          jetX: cx,
          jetY: cy,
        });
        if (crashTimerRef.current) clearTimeout(crashTimerRef.current);
        crashTimerRef.current = setTimeout(() => {
          setCrashDisplay(null);
          crashTimerRef.current = null;
        }, 2000);
      }
      setRooms((prev) =>
        prev.map((r) =>
          r.template.id === payload.templateId && r.round.id === payload.roundId
            ? { ...r, round: { ...r.round, status: "crashed", currentMultiplier: payload.crashPoint } }
            : r,
        ),
      );
      loadRooms();
    });

    socket.on(
      "crash:cashed_out",
      (payload: {
        betId: string;
        mode: "demo" | "real";
        cashoutMultiplier: number;
        payoutAmount: number;
        balanceAfter?: number;
      }) => {
        setFloatingCashout({
          text: `Cashed @ ${payload.cashoutMultiplier.toFixed(2)}x (+${formatEtb(payload.payoutAmount)})`,
          key: Date.now(),
        });
        const isMyBet = payload.betId === guestBetIdRef.current || myBetIdsRef.current.has(payload.betId);
        if (isMyBet) {
          gameAudio.playCashoutChing(payload.cashoutMultiplier);
          triggerCelebration(payload.betId, payload.cashoutMultiplier, payload.payoutAmount);
          if (payload.balanceAfter !== undefined) {
            onDemoBalanceUpdate(payload.balanceAfter);
          } else if (!token && payload.mode === "demo") {
            onDemoBalanceUpdate(demoBalanceRef.current + payload.payoutAmount);
          }
          if (payload.betId === guestBetIdRef.current) {
            setGuestBetId(null);
          }
        }
        if (payload.mode === "real" && token) onWalletRefresh();
        loadRooms();
      },
    );

    socket.on("crash:bet_placed", () => loadRooms());
    socket.on("crash:round_created", () => loadRooms());

    return () => {
      socket.disconnect();
      if (crashTimerRef.current) clearTimeout(crashTimerRef.current);
      gameAudio.stopJetEngine();
    };
  }, [loadRooms, token, onDemoBalanceUpdate, onWalletRefresh, triggerCelebration]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.template.id === selectedTplId) ?? rooms[0] ?? null,
    [rooms, selectedTplId],
  );

  useEffect(() => {
    let rafId = 0;
    lastRafTsRef.current = performance.now();
    const step = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0, (ts - lastRafTsRef.current) / 1000));
      lastRafTsRef.current = ts;

      let currentMult = 1.0;
      let isFlying = false;
      let isCrashedState = Boolean(crashDisplayRef.current);

      if (activeRoom) {
        const nowAdjusted = Date.now() + serverOffsetRef.current;
        if (activeRoom.round.status === "flying" && activeRoom.round.startedAt) {
          isFlying = true;
          const elapsedSec = Math.max(0, (nowAdjusted - new Date(activeRoom.round.startedAt).getTime()) / 1000);
          const smooth = Math.min(
            activeRoom.template.maxMultiplier,
            Math.max(activeRoom.round.currentMultiplier, Math.exp(0.115 * elapsedSec)),
          );
          currentMult = smooth;
          setLiveMult(smooth);
        } else if (activeRoom.round.status === "crashed") {
          isCrashedState = true;
          currentMult = activeRoom.round.currentMultiplier;
          setLiveMult(activeRoom.round.currentMultiplier);
        } else {
          setLiveMult(1.0);
          const rem = Math.max(0, (new Date(activeRoom.round.bettingEndsAt).getTime() - nowAdjusted) / 1000);
          setCountdownFloat(rem);
        }
      }

      liveMultRef.current = currentMult;

      // Smooth 60fps cloud & wind-streak acceleration (accelerates even faster at 10x+)
      const speedFactor = isCrashedState
        ? 0
        : isFlying
          ? currentMult >= 10
            ? 5.2 + Math.min(3.5, (currentMult - 10) * 0.18)
            : 1.0 + Math.log(Math.max(1, currentMult)) * 1.82
          : 0.25;

      scrollPhaseRef.current += dt * speedFactor * 26;

      CLOUDS.forEach((c, idx) => {
        const el = cloudElRefs.current[idx];
        if (!el) return;
        const pct = 112 - ((scrollPhaseRef.current * c.speedFactor + c.offset) % 140);
        el.style.transform = `translate3d(${pct}%, 0, 0)`;
      });

      WIND_STREAKS.forEach((s, idx) => {
        const el = streakElRefs.current[idx];
        if (!el) return;
        const pct = 110 - ((scrollPhaseRef.current * s.speedFactor + s.offset) % 135);
        el.style.transform = `translate3d(${pct}%, 0, 0)`;
      });

      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [activeRoom]);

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

  const status = activeRoom?.round.status ?? "betting";
  const showingCrash = Boolean(crashDisplay && crashDisplay.templateId === activeRoom?.template.id);
  const visualStatus: "betting" | "flying" | "crashed" = showingCrash ? "crashed" : status;

  // Climb from 1x to 10x (0..1), then hold 40deg climb angle for 10x+
  const p10 = visualStatus === "betting" ? 0 : Math.min(1, Math.log(Math.max(1, liveMult)) / Math.log(10));
  const curveProgress = showingCrash && crashDisplay ? crashDisplay.curveProgress : p10;

  useEffect(() => {
    if (status === "flying" && !showingCrash) {
      gameAudio.setIntensity(liveMult >= 2.0 ? "climax" : "tension");
      if (sfxOn) {
        gameAudio.startJetEngine(liveMult);
        gameAudio.updateJetEngine(liveMult);
      } else {
        gameAudio.stopJetEngine();
      }
    } else {
      gameAudio.setIntensity("calm");
      gameAudio.stopJetEngine();
    }
  }, [status, showingCrash, liveMult, sfxOn]);

  const jetX = showingCrash && crashDisplay ? crashDisplay.jetX : 34 + curveProgress * 318;
  const jetY = showingCrash && crashDisplay ? crashDisplay.jetY : 186 - Math.pow(curveProgress, 1.25) * 145;
  // jet_body.png artwork nose is ~34deg upward: +19deg CSS => 15deg start pitch; -6deg CSS => 40deg at 10x+
  const bankAngle = visualStatus === "crashed" ? 0 : 19 - p10 * 25;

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
      gameAudio.playTileTap();
      if (mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance - betAmount);
      } else {
        await onWalletRefresh();
      }
      myBetIdsRef.current.add(res.betId);
      setGuestBetId(res.betId);
      setGuestBetRoundId(res.roundId);
      await loadRooms();
      onToast(`Ticket locked (${formatEtb(betAmount)}) — Addis Jet boarding!`);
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
      gameAudio.playCashoutChing(res.cashoutMultiplier);
      triggerCelebration(betId, res.cashoutMultiplier, res.payoutAmount);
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
    return [min, min * 2, min * 5, min * 10].filter((v) => v <= max);
  }, [activeRoom]);

  const clearCelebration = useCallback(() => setCelebration(null), []);

  return (
    <div className="space-y-3">
      <ConfettiCannon active={confetti} />
      <WinCelebrationOverlay celebration={celebration} onDone={clearCelebration} />

      {/* Compact Single-Row Room + Mode + Audio Strip */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white mr-1">
            <Plane className="w-4 h-4 text-[#F5B82E]" />
            Addis Jet
          </span>
          {rooms.map((r) => (
            <button
              key={r.template.id}
              onClick={() => setSelectedTplId(r.template.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-bold border transition ${
                activeRoom?.template.id === r.template.id
                  ? "bg-[#F5B82E] border-amber-300 text-slate-950 shadow-sm"
                  : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-amber-400/60"
              }`}
            >
              {r.template.name.replace(" Jet", "")}
              <span className="ml-1 opacity-75 font-mono-num">
                ({(r.template.minBet / 100).toFixed(0)}–{(r.template.maxBet / 100).toFixed(0)})
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => {
              const next = !sfxOn;
              setSfxOn(next);
              gameAudio.setSfxEnabled(next);
            }}
            className={`px-2 py-1 rounded border text-[11px] font-bold inline-flex items-center gap-1 ${
              sfxOn
                ? "bg-amber-500/15 border-amber-400/40 text-amber-500"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-400"
            }`}
          >
            {sfxOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            SFX
          </button>
          <button
            onClick={() => setMusicOn(gameAudio.toggleMusic())}
            className={`px-2 py-1 rounded border text-[11px] font-bold inline-flex items-center gap-1 ${
              musicOn
                ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-400"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-400"
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            {musicOn ? "Music" : "Muted"}
          </button>

          <div className="flex bg-slate-100 dark:bg-[#07090F] p-0.5 rounded border border-slate-200 dark:border-white/10 text-[11px] font-bold">
            <button
              onClick={() => setMode("demo")}
              className={`px-2.5 py-1 rounded transition ${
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
              className={`px-2.5 py-1 rounded transition ${
                mode === "real" ? "bg-emerald-500 text-slate-950" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Real ({formatEtb(walletSpendable)})
            </button>
          </div>
        </div>
      </div>

      {activeRoom && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left 9 Cols: Immersive Custom Runway/Jet Stage + Compact Unified Control Dock */}
          <div className="lg:col-span-9 space-y-2.5">
            {/* Stage with Custom /images/crash-bg.jpg */}
            <div
              className={`relative rounded-xl border-2 ${
                visualStatus === "crashed" ? "border-rose-500/70 animate-mine-shake" : "border-amber-500/40"
              } overflow-hidden min-h-[270px] sm:min-h-[320px] flex flex-col justify-between shadow-2xl bg-[#070B14]`}
            >
              {/* Custom Runway & Jet Background Image */}
              <div
                className={`absolute inset-0 bg-cover bg-center transition-transform duration-1000 ${
                  visualStatus === "flying" ? "scale-105" : "scale-100"
                }`}
                style={{ backgroundImage: "url('/images/crash-bg.jpg')" }}
              />
              {/* Readability & Altitude Vignette Overlay */}
              <div
                className={`absolute inset-0 transition-colors duration-700 ${
                  visualStatus === "crashed"
                    ? "bg-gradient-to-t from-rose-950/85 via-slate-950/55 to-rose-950/60"
                    : visualStatus === "flying"
                      ? "bg-gradient-to-t from-slate-950/80 via-slate-950/40 to-slate-950/55"
                      : "bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-slate-950/55"
                }`}
              />

              {/* RAF-Driven Accelerating Parallax Clouds & Supersonic Speed Streaks */}
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                {CLOUDS.map((c, idx) => (
                  <div
                    key={c.id}
                    ref={(el) => {
                      cloudElRefs.current[idx] = el;
                    }}
                    className="absolute inset-x-0 will-change-transform"
                    style={{
                      top: c.top,
                      opacity: visualStatus === "flying" ? c.opacity * (liveMult >= 10 ? 1.8 : 1.35) : c.opacity * 0.75,
                    }}
                  >
                    <svg width={120 * c.scale} height={48 * c.scale} viewBox="0 0 130 54" fill="none" aria-hidden="true">
                      <path
                        d="M25 44 H105 C115 44 122 37 122 28 C122 20 115 14 107 14 C104 6 95 2 85 4 C78 -1 64 0 58 9 C50 6 39 10 36 19 C25 19 17 26 17 34 C17 40 20 44 25 44 Z"
                        fill="white"
                      />
                    </svg>
                  </div>
                ))}

                {visualStatus === "flying" &&
                  WIND_STREAKS.map((s, idx) => (
                    <div
                      key={s.id}
                      ref={(el) => {
                        streakElRefs.current[idx] = el;
                      }}
                      className="absolute inset-x-0 will-change-transform"
                      style={{
                        top: s.top,
                        opacity: liveMult >= 10 ? 0.55 : Math.min(0.35, Math.max(0.08, (liveMult - 1) * 0.04)),
                      }}
                    >
                      <div
                        className="h-[2px] rounded-full bg-gradient-to-r from-amber-200/80 via-sky-200/60 to-transparent"
                        style={{ width: `${s.width * (liveMult >= 10 ? 1.55 : 1)}px` }}
                      />
                    </div>
                  ))}
              </div>

              {/* Top Overlay Bar: Compact Recent History Pills */}
              <div className="relative z-20 flex items-center justify-between gap-2 px-3 pt-2.5">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {activeRoom.history.slice(0, 12).map((h) => (
                    <span
                      key={h.id}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num font-black shrink-0 border backdrop-blur-sm ${
                        h.crashPoint >= 10
                          ? "bg-amber-500/30 border-amber-300/70 text-amber-200"
                          : h.crashPoint >= 2
                            ? "bg-emerald-500/25 border-emerald-400/60 text-emerald-200"
                            : "bg-rose-500/25 border-rose-400/50 text-rose-200"
                      }`}
                    >
                      {h.crashPoint.toFixed(2)}x
                    </span>
                  ))}
                </div>
                {floatingCashout && (
                  <span
                    key={floatingCashout.key}
                    className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 font-black text-[11px] shadow-lg shrink-0 animate-float-badge"
                  >
                    {floatingCashout.text}
                  </span>
                )}
              </div>

              {/* 60 FPS Curve & 3D Lottie Jet Overlay */}
              <div className="relative z-10 w-full h-48 sm:h-56">
                <svg viewBox="0 0 400 215" className="w-full h-full" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="crashAreaGradBg" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={visualStatus === "crashed" ? "#EF4444" : "#F5B82E"} stopOpacity="0.45" />
                      <stop offset="100%" stopColor={visualStatus === "crashed" ? "#EF4444" : "#F5B82E"} stopOpacity="0" />
                    </linearGradient>
                  </defs>

                  {visualStatus !== "betting" && (
                    <>
                      <path
                        d={`M 34 186 Q ${34 + curveProgress * 200} 186 ${jetX} ${jetY} L ${jetX} 186 Z`}
                        fill="url(#crashAreaGradBg)"
                      />
                      <path
                        d={`M 34 186 Q ${34 + curveProgress * 200} 186 ${jetX} ${jetY}`}
                        fill="none"
                        stroke={visualStatus === "crashed" ? "#EF4444" : "#FACC15"}
                        strokeWidth="4"
                        strokeLinecap="round"
                      />
                    </>
                  )}
                </svg>

                {/* Addis Jet 3D Lottie / 2s Crash Explosion Lottie bound to live curve coordinates */}
                <div
                  className="absolute pointer-events-none will-change-transform"
                  style={{
                    left: `${(jetX / 400) * 100}%`,
                    top: `${(jetY / 215) * 100}%`,
                    transform:
                      visualStatus === "crashed"
                        ? "translate(-50%, -50%)"
                        : `translate(-50%, -50%) rotate(${bankAngle}deg)`,
                  }}
                >
                  {visualStatus === "crashed" ? (
                    <div className="w-36 h-36 sm:w-44 sm:h-44">
                      <CachedLottie
                        key={`${crashDisplay?.roundId ?? activeRoom.round.id}-crash`}
                        src={LOTTIE_ASSETS.ADDIS_JET_CRASH}
                        loop={false}
                        autoplay
                        speed={0.3}
                        holdLastFrame
                        renderer="svg"
                        className="w-full h-full"
                      />
                    </div>
                  ) : (
                    <div className="w-24 h-24 sm:w-32 sm:h-32">
                      <CachedLottie
                        src={LOTTIE_ASSETS.ADDIS_JET_3D}
                        loop
                        autoplay
                        renderer="svg"
                        className="w-full h-full drop-shadow-[0_6px_18px_rgba(245,184,46,0.45)]"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Center Live Multiplier / Boarding HUD */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-20">
                {visualStatus === "betting" ? (
                  <div className="text-center space-y-1.5 bg-slate-950/75 px-6 py-3.5 rounded-xl border border-amber-400/45 backdrop-blur-md shadow-2xl">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-amber-300">
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      Takeoff in
                    </div>
                    <div className="text-3xl sm:text-4xl font-black font-mono-num text-white">
                      {countdownFloat.toFixed(1)}s
                    </div>
                    <div className="w-40 h-1.5 bg-white/15 rounded-full overflow-hidden mx-auto">
                      <div
                        className="h-full bg-gradient-to-r from-[#F5B82E] to-emerald-400 transition-all duration-75"
                        style={{
                          width: `${Math.min(100, (countdownFloat / activeRoom.template.bettingWindowSec) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-center bg-slate-950/35 px-5 py-2 rounded-2xl backdrop-blur-[2px]">
                    <div
                      className={`text-5xl sm:text-6xl font-black font-mono-num tracking-tight drop-shadow-[0_6px_22px_rgba(0,0,0,0.95)] ${
                        visualStatus === "crashed"
                          ? "text-rose-500"
                          : liveMult >= 5
                            ? "text-emerald-400"
                            : "text-[#F5B82E]"
                      }`}
                    >
                      {(showingCrash && crashDisplay ? crashDisplay.crashPoint : liveMult).toFixed(2)}x
                    </div>
                    <div
                      className={`mt-0.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest ${
                        visualStatus === "crashed"
                          ? "bg-rose-500/30 text-rose-200 border border-rose-400/50"
                          : "bg-emerald-500/25 text-emerald-200 border border-emerald-400/40"
                      }`}
                    >
                      {visualStatus === "crashed"
                        ? "FLEW AWAY • CRASHED!"
                        : liveMult >= 10
                          ? "SUPERSONIC CRUISE 40°"
                          : "ADDIS JET FLYING"}
                    </div>
                  </div>
                )}
              </div>

              {/* Compact Bottom Info Bar */}
              <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-950/70 backdrop-blur-sm border-t border-white/10 text-[10px] text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  Hash: <code className="font-mono">{activeRoom.round.serverSeedHash.slice(0, 14)}…</code>
                </span>
                <span>RTP {((config?.targetRtpBps ?? 9600) / 100).toFixed(1)}% · Max {activeRoom.template.maxMultiplier}x</span>
              </div>
            </div>

            {/* Compact Horizontal Bet Control Dock */}
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              {/* Stake Chips + 1/2 / 2x */}
              <div className="md:col-span-5 space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span>Stake ({mode.toUpperCase()})</span>
                  <span className="font-mono-num text-amber-600 dark:text-[#F5B82E]">{formatEtb(betAmount)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {chipAmounts.map((amt) => (
                    <button
                      key={amt}
                      disabled={Boolean(myActiveBet)}
                      onClick={() => setBetAmount(amt)}
                      className={`px-2 py-1 rounded text-[11px] font-bold font-mono-num border transition ${
                        betAmount === amt
                          ? "bg-[#F5B82E] text-slate-950 border-amber-400"
                          : "bg-slate-100 dark:bg-[#07090F] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/10"
                      }`}
                    >
                      {(amt / 100).toFixed(0)}
                    </button>
                  ))}
                  <button
                    disabled={Boolean(myActiveBet)}
                    onClick={() => setBetAmount(Math.max(activeRoom.template.minBet, Math.floor(betAmount / 2 / 100) * 100))}
                    className="px-2 py-1 rounded text-[11px] font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
                  >
                    1/2
                  </button>
                  <button
                    disabled={Boolean(myActiveBet)}
                    onClick={() => setBetAmount(Math.min(activeRoom.template.maxBet, betAmount * 2))}
                    className="px-2 py-1 rounded text-[11px] font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
                  >
                    2x
                  </button>
                </div>
              </div>

              {/* Auto-Cashout */}
              <div className="md:col-span-3 space-y-1">
                <label className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span>Auto Cashout</span>
                  <input
                    type="checkbox"
                    checked={useAuto}
                    onChange={(e) => setUseAuto(e.target.checked)}
                    className="accent-[#F5B82E]"
                  />
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    step="0.1"
                    min="1.01"
                    max="1000"
                    disabled={!useAuto}
                    value={autoCashout}
                    onChange={(e) => setAutoCashout(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-2 py-1 text-xs font-mono-num font-bold text-slate-900 dark:text-white disabled:opacity-40"
                  />
                  {["2.00", "5.00"].map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={!useAuto}
                      onClick={() => setAutoCashout(p)}
                      className="px-1.5 py-1 rounded bg-slate-200 dark:bg-white/10 text-[10px] font-mono-num font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      {p}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Action CTA */}
              <div className="md:col-span-4">
                {myActiveBet && status === "flying" ? (
                  <button
                    disabled={busy}
                    onClick={handleCashout}
                    className="w-full py-3 rounded-lg bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-400 hover:brightness-105 text-slate-950 font-black text-sm shadow-[0_0_20px_rgba(16,185,129,0.45)] transition flex items-center justify-center gap-1.5 active:scale-[0.98]"
                  >
                    <Coins className="w-4 h-4" />
                    CASH OUT {formatEtb(Math.floor((myActiveBet.betAmount * Math.round(liveMult * 10000)) / 10000))}
                  </button>
                ) : myActiveBet && status === "betting" ? (
                  <div className="w-full py-3 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-400 font-bold text-xs text-center">
                    Locked ({formatEtb(myActiveBet.betAmount)}) · {countdownFloat.toFixed(1)}s
                  </div>
                ) : (
                  <button
                    disabled={busy || status !== "betting"}
                    onClick={handlePlaceBet}
                    className="w-full py-3 rounded-lg bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-md transition flex items-center justify-center gap-1.5 active:scale-[0.98]"
                  >
                    <Zap className="w-4 h-4" />
                    {status === "betting" ? `BET ${formatEtb(betAmount)}` : "IN FLIGHT…"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right 3 Cols: Compact Live Players Feed */}
          <div className="lg:col-span-3 bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3 space-y-2 shadow-sm flex flex-col">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-white/10 pb-2">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#F5B82E]" />
                Live Bets
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 font-mono-num text-[10px]">
                {activeRoom.round.bets.length}
              </span>
            </div>
            <div className="flex-1 max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 text-[11px]">
              {activeRoom.round.bets.length === 0 ? (
                <div className="py-8 text-center text-slate-400">Waiting for bets…</div>
              ) : (
                activeRoom.round.bets.map((b) => (
                  <div
                    key={b.id}
                    className={`py-1.5 flex items-center justify-between gap-1 ${
                      b.isMine ? "bg-amber-500/10 px-1.5 rounded" : ""
                    }`}
                  >
                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                      {b.isMine ? "You" : b.playerLabel}
                    </span>
                    <div className="font-mono-num text-right shrink-0">
                      <span className="text-slate-600 dark:text-slate-300">{(b.betAmount / 100).toFixed(0)}</span>
                      {b.status === "cashed_out" && (
                        <span className="ml-1.5 text-emerald-500 font-bold">
                          @{b.cashoutMultiplier?.toFixed(2)}x
                        </span>
                      )}
                      {b.status === "lost" && <span className="ml-1.5 text-rose-500 font-bold">✕</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
