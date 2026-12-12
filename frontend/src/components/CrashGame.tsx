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
  Sparkles,
  Volume2,
  VolumeX,
  Music,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { gameAudio } from "@/lib/gameAudio";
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
  { id: 1, top: "14%", scale: 1.1, opacity: 0.22, cls: "animate-cloud-slow", delay: "-4s" },
  { id: 2, top: "32%", scale: 0.78, opacity: 0.16, cls: "animate-cloud-med", delay: "-9s" },
  { id: 3, top: "56%", scale: 1.25, opacity: 0.2, cls: "animate-cloud-slow", delay: "-15s" },
  { id: 4, top: "22%", scale: 0.65, opacity: 0.14, cls: "animate-cloud-fast", delay: "-2s" },
  { id: 5, top: "70%", scale: 0.9, opacity: 0.18, cls: "animate-cloud-med", delay: "-6s" },
];

const STARS = [
  { x: 12, y: 12, r: 1.4 },
  { x: 24, y: 26, r: 1.0 },
  { x: 37, y: 9, r: 1.6 },
  { x: 52, y: 19, r: 1.2 },
  { x: 66, y: 11, r: 1.5 },
  { x: 78, y: 28, r: 1.1 },
  { x: 89, y: 15, r: 1.7 },
  { x: 18, y: 44, r: 1.0 },
  { x: 61, y: 39, r: 1.3 },
  { x: 84, y: 48, r: 1.2 },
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

  // 60 FPS interpolated state
  const [liveMult, setLiveMult] = useState<number>(1.0);
  const [countdownFloat, setCountdownFloat] = useState<number>(0);

  const [guestBetId, setGuestBetId] = useState<string | null>(null);
  const [guestBetRoundId, setGuestBetRoundId] = useState<string | null>(null);
  const [floatingCashout, setFloatingCashout] = useState<{ text: string; key: number } | null>(null);

  const demoBalanceRef = useRef(demoBalance);
  demoBalanceRef.current = demoBalance;
  const serverOffsetRef = useRef<number>(0);
  const guestBetIdRef = useRef<string | null>(null);
  guestBetIdRef.current = guestBetId;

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
      gameAudio.playJetTakeoff();
      setRooms((prev) =>
        prev.map((r) =>
          r.template.id === payload.templateId && r.round.id === payload.roundId
            ? { ...r, round: { ...r.round, status: "flying", startedAt: payload.startedAt, currentMultiplier: 1 } }
            : r,
        ),
      );
    });

    socket.on("crash:crashed", (payload: { templateId: string; roundId: string; crashPoint: number }) => {
      gameAudio.playCrashBoom();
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
        if (payload.betId === guestBetIdRef.current) {
          gameAudio.playCashoutChing(payload.cashoutMultiplier);
          if (payload.balanceAfter !== undefined) {
            onDemoBalanceUpdate(payload.balanceAfter);
          } else if (!token && payload.mode === "demo") {
            onDemoBalanceUpdate(demoBalanceRef.current + payload.payoutAmount);
          }
          setGuestBetId(null);
        }
        if (payload.mode === "real" && token) onWalletRefresh();
        loadRooms();
      },
    );

    socket.on("crash:bet_placed", () => loadRooms());
    socket.on("crash:round_created", () => loadRooms());

    return () => {
      socket.disconnect();
    };
  }, [loadRooms, token, onDemoBalanceUpdate, onWalletRefresh]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.template.id === selectedTplId) ?? rooms[0] ?? null,
    [rooms, selectedTplId],
  );

  // Smooth 60fps local animation loop synced with server clock
  useEffect(() => {
    let rafId = 0;
    const step = () => {
      if (activeRoom) {
        const nowAdjusted = Date.now() + serverOffsetRef.current;
        if (activeRoom.round.status === "flying" && activeRoom.round.startedAt) {
          const elapsedSec = Math.max(0, (nowAdjusted - new Date(activeRoom.round.startedAt).getTime()) / 1000);
          const smooth = Math.min(
            activeRoom.template.maxMultiplier,
            Math.max(activeRoom.round.currentMultiplier, Math.exp(0.115 * elapsedSec)),
          );
          setLiveMult(smooth);
        } else if (activeRoom.round.status === "crashed") {
          setLiveMult(activeRoom.round.currentMultiplier);
        } else {
          setLiveMult(1.0);
          const rem = Math.max(0, (new Date(activeRoom.round.bettingEndsAt).getTime() - nowAdjusted) / 1000);
          setCountdownFloat(rem);
        }
      }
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
  const curveProgress = status === "betting" ? 0 : Math.min(1, Math.log(Math.max(1, liveMult)) / Math.log(14));

  useEffect(() => {
    if (status === "flying") {
      gameAudio.setIntensity(liveMult >= 2.0 ? "climax" : "tension");
    } else {
      gameAudio.setIntensity("calm");
    }
  }, [status, liveMult]);
  const jetX = 32 + curveProgress * 318;
  const jetY = 185 - Math.pow(curveProgress, 1.25) * 145;
  const bankAngle = status === "crashed" ? 28 : status === "flying" ? -12 - curveProgress * 10 : 0;

  // Dynamic sky atmosphere by altitude
  const skyTheme =
    status === "crashed"
      ? "from-[#1A080C] via-[#280D16] to-[#110609]"
      : liveMult >= 10
        ? "from-[#1A0D2E] via-[#2B1248] to-[#0C192E]"
        : liveMult >= 4
          ? "from-[#0A1026] via-[#131F44] to-[#0E2B38]"
          : liveMult >= 2
            ? "from-[#091224] via-[#0F1E3D] to-[#13294B]"
            : "from-[#0B1222] via-[#13203A] to-[#1E2B48]";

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

      {/* Top Room + Audio + Mode Bar */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 mr-2">
            <Plane className="w-4 h-4 text-[#F5B82E]" />
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
              Addis Jet 3D
            </span>
          </div>
          {rooms.map((r) => (
            <button
              key={r.template.id}
              onClick={() => setSelectedTplId(r.template.id)}
              className={`px-3 py-1.5 rounded text-xs font-bold border transition ${
                activeRoom?.template.id === r.template.id
                  ? "bg-gradient-to-r from-[#F5B82E] to-amber-400 border-amber-300 text-slate-950 shadow"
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

        <div className="flex flex-wrap items-center gap-2">
          {/* Audio & Music Toggles */}
          <button
            onClick={() => {
              const next = !sfxOn;
              setSfxOn(next);
              gameAudio.setSfxEnabled(next);
            }}
            title={sfxOn ? "Mute SFX" : "Enable SFX"}
            className={`px-2.5 py-1.5 rounded border text-xs font-bold inline-flex items-center gap-1 transition ${
              sfxOn
                ? "bg-amber-500/15 border-amber-400/40 text-amber-500"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-400"
            }`}
          >
            {sfxOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>SFX</span>
          </button>

          <button
            onClick={() => setMusicOn(gameAudio.toggleMusic())}
            title="Toggle Ambient Sky Music"
            className={`px-2.5 py-1.5 rounded border text-xs font-bold inline-flex items-center gap-1 transition ${
              musicOn
                ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-400"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-500 dark:text-slate-400"
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            <span>{musicOn ? "Music On" : "Music"}</span>
          </button>

          {/* Demo / Real Switch */}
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

      {/* Main Crash Stage */}
      {activeRoom && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 space-y-3">
            {/* History Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 shrink-0 mr-1">
                History:
              </span>
              {activeRoom.history.map((h) => (
                <span
                  key={h.id}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono-num font-black shrink-0 border ${
                    h.crashPoint >= 10
                      ? "bg-amber-500/25 border-amber-300/60 text-amber-300 shadow-[0_0_10px_rgba(245,184,46,0.3)]"
                      : h.crashPoint >= 2
                        ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
                        : "bg-rose-500/20 border-rose-500/40 text-rose-400"
                  }`}
                >
                  {h.crashPoint.toFixed(2)}x
                </span>
              ))}
            </div>

            {/* 3D Animated Flight Cockpit Stage */}
            <div
              className={`relative rounded-xl border-2 ${
                status === "crashed" ? "border-rose-500/60 animate-mine-shake" : "border-amber-500/35"
              } bg-gradient-to-br ${skyTheme} p-4 sm:p-6 overflow-hidden min-h-[300px] sm:min-h-[340px] flex flex-col justify-between shadow-2xl transition-colors duration-700`}
            >
              {/* Animated Parallax Clouds */}
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                {CLOUDS.map((c) => (
                  <div
                    key={c.id}
                    className={`absolute left-0 ${c.cls}`}
                    style={{
                      top: c.top,
                      opacity: status === "flying" ? c.opacity * 1.4 : c.opacity * 0.6,
                      animationDelay: c.delay,
                      animationPlayState: status === "crashed" ? "paused" : "running",
                    }}
                  >
                    <svg
                      width={130 * c.scale}
                      height={54 * c.scale}
                      viewBox="0 0 130 54"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M25 44 H105 C115 44 122 37 122 28 C122 20 115 14 107 14 C104 6 95 2 85 4 C78 -1 64 0 58 9 C50 6 39 10 36 19 C25 19 17 26 17 34 C17 40 20 44 25 44 Z"
                        fill="white"
                      />
                    </svg>
                  </div>
                ))}
              </div>

              {/* Floating Cashout Callout */}
              {floatingCashout && (
                <div
                  key={floatingCashout.key}
                  className="absolute top-4 right-4 z-20 px-3 py-1.5 rounded-full bg-emerald-500/90 text-slate-950 font-black text-xs shadow-lg animate-float-badge"
                >
                  {floatingCashout.text}
                </div>
              )}

              {/* Trajectory + 3D Perspective Jet SVG */}
              <svg viewBox="0 0 400 215" className="relative z-10 w-full h-56 sm:h-64" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="crashAreaGrad3d" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={status === "crashed" ? "#EF4444" : "#F5B82E"} stopOpacity="0.42" />
                    <stop offset="100%" stopColor={status === "crashed" ? "#EF4444" : "#F5B82E"} stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="jetBodyGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#FFFBEB" />
                    <stop offset="45%" stopColor="#F5B82E" />
                    <stop offset="100%" stopColor="#B45309" />
                  </linearGradient>
                  <radialGradient id="explosionGrad" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.95" />
                    <stop offset="45%" stopColor="#EF4444" stopOpacity="0.7" />
                    <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
                  </radialGradient>
                </defs>

                {/* Altitude Stars */}
                {STARS.map((s, idx) => (
                  <circle
                    key={idx}
                    cx={`${s.x}%`}
                    cy={`${s.y}%`}
                    r={s.r}
                    fill="#FEF08A"
                    opacity={liveMult >= 2 ? 0.55 : 0.22}
                  />
                ))}

                {/* Horizon & Altitude Reference Grid */}
                {[45, 92, 138, 185].map((y, idx) => (
                  <g key={y}>
                    <line x1="20" y1={y} x2="385" y2={y} stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="4 4" />
                    <text x="6" y={y + 3} fontSize="8" fill="rgba(255,255,255,0.35)" fontFamily="monospace">
                      {["10x", "5x", "2x", "1x"][idx]}
                    </text>
                  </g>
                ))}

                {status !== "betting" && (
                  <>
                    {/* Glowing Area Under Curve */}
                    <path
                      d={`M 32 185 Q ${32 + curveProgress * 200} 185 ${jetX} ${jetY} L ${jetX} 185 Z`}
                      fill="url(#crashAreaGrad3d)"
                    />
                    {/* Neon Curve Stroke */}
                    <path
                      d={`M 32 185 Q ${32 + curveProgress * 200} 185 ${jetX} ${jetY}`}
                      fill="none"
                      stroke={status === "crashed" ? "#EF4444" : "#FACC15"}
                      strokeWidth="4"
                      strokeLinecap="round"
                    />

                    {/* 3D Perspective Jet or Crash Shockwave */}
                    {status === "crashed" ? (
                      <g transform={`translate(${jetX - 24}, ${jetY - 24})`}>
                        <circle cx="24" cy="24" r="24" fill="url(#explosionGrad)" />
                        <path
                          d="M24 3 L28 16 L41 12 L32 23 L44 31 L29 31 L31 44 L22 33 L10 40 L16 27 L4 22 L17 17 Z"
                          fill="#FACC15"
                          stroke="#DC2626"
                          strokeWidth="1.5"
                        />
                      </g>
                    ) : (
                      <g transform={`translate(${jetX - 26}, ${jetY - 18}) rotate(${bankAngle}, 26, 18)`}>
                        {/* Plasma Afterburner */}
                        <path
                          d="M 4 17 L -18 13 L -12 17 L -20 20 L 4 21 Z"
                          fill="#38BDF8"
                          className="animate-afterburner"
                        />
                        <path
                          d="M 5 18 L -11 16 L -8 19 L 5 20 Z"
                          fill="#FEF08A"
                          className="animate-afterburner"
                        />
                        {/* Far Wing (3D depth) */}
                        <path d="M 18 14 L 10 3 L 28 12 Z" fill="#92400E" />
                        {/* Tail Fin with Ethiopian Accent */}
                        <path d="M 6 15 L 2 4 L 13 14 Z" fill="#16A34A" stroke="#FACC15" strokeWidth="0.7" />
                        {/* Fuselage */}
                        <path
                          d="M 4 18 C 12 12, 34 11, 50 18 C 36 24, 14 24, 4 18 Z"
                          fill="url(#jetBodyGrad)"
                          stroke="#FFFBEB"
                          strokeWidth="1"
                        />
                        {/* Cockpit Canopy */}
                        <ellipse cx="34" cy="15.5" rx="7" ry="2.7" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="0.8" />
                        {/* Near Swept Delta Wing (3D perspective) */}
                        <path d="M 16 19 L 8 30 L 31 21 Z" fill="#DC2626" stroke="#FACC15" strokeWidth="0.8" />
                      </g>
                    )}
                  </>
                )}
              </svg>

              {/* Center Live Multiplier / Boarding HUD */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-20">
                {status === "betting" ? (
                  <div className="text-center space-y-2 bg-slate-950/75 px-7 py-5 rounded-2xl border border-amber-400/40 backdrop-blur-md shadow-2xl">
                    <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-amber-300">
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      Boarding Next Flight
                    </div>
                    <div className="text-4xl sm:text-5xl font-black font-mono-num text-white">
                      {countdownFloat.toFixed(1)}s
                    </div>
                    <div className="w-44 h-1.5 bg-white/10 rounded-full overflow-hidden mx-auto">
                      <div
                        className="h-full bg-gradient-to-r from-[#F5B82E] to-emerald-400 transition-all duration-75"
                        style={{
                          width: `${Math.min(100, (countdownFloat / activeRoom.template.bettingWindowSec) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-center">
                    <div
                      className={`text-5xl sm:text-7xl font-black font-mono-num tracking-tight drop-shadow-[0_6px_24px_rgba(0,0,0,0.95)] ${
                        status === "crashed"
                          ? "text-rose-500"
                          : liveMult >= 5
                            ? "text-emerald-400"
                            : "text-[#F5B82E]"
                      }`}
                    >
                      {liveMult.toFixed(2)}x
                    </div>
                    <div
                      className={`mt-1 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-black uppercase tracking-widest ${
                        status === "crashed"
                          ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                          : "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                      }`}
                    >
                      {status === "crashed" ? "FLEW AWAY • CRASHED!" : "ADDIS JET FLYING"}
                    </div>
                  </div>
                )}
              </div>

              {/* Provably Fair Footer */}
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300/80 pt-2 border-t border-white/10">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Commit Hash: <code className="font-mono">{activeRoom.round.serverSeedHash.slice(0, 18)}…</code>
                </span>
                <span>RTP Target: {((config?.targetRtpBps ?? 9600) / 100).toFixed(2)}%</span>
              </div>
            </div>
          </div>

          {/* Bet Controls & Live Bets */}
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-4 space-y-4 shadow-sm">
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  <span>Stake ({mode.toUpperCase()})</span>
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
                  <button
                    disabled={Boolean(myActiveBet)}
                    onClick={() => setBetAmount(Math.max(activeRoom.template.minBet, Math.floor(betAmount / 2 / 100) * 100))}
                    className="px-2 py-1 rounded text-xs font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
                  >
                    1/2
                  </button>
                  <button
                    disabled={Boolean(myActiveBet)}
                    onClick={() => setBetAmount(Math.min(activeRoom.template.maxBet, betAmount * 2))}
                    className="px-2 py-1 rounded text-xs font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
                  >
                    2x
                  </button>
                </div>
              </div>

              {/* Auto Cashout */}
              <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 rounded-lg p-3 space-y-2">
                <label className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <span>Auto Cashout Target</span>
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
                    {["1.50", "2.00", "5.00"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAutoCashout(preset)}
                        className="px-2 py-1.5 rounded bg-slate-200 dark:bg-white/10 text-[11px] font-mono-num font-bold text-slate-700 dark:text-slate-200"
                      >
                        {preset}x
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Main Action CTA */}
              {myActiveBet && status === "flying" ? (
                <button
                  disabled={busy}
                  onClick={handleCashout}
                  className="w-full py-4 rounded-lg bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-400 hover:brightness-105 text-slate-950 font-black text-base shadow-[0_0_24px_rgba(16,185,129,0.45)] transition flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <Coins className="w-5 h-5" />
                  CASH OUT {formatEtb(Math.floor((myActiveBet.betAmount * Math.round(liveMult * 10000)) / 10000))}
                </button>
              ) : myActiveBet && status === "betting" ? (
                <div className="w-full py-3.5 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-400 font-bold text-xs text-center">
                  Bet Locked ({formatEtb(myActiveBet.betAmount)}) — Takeoff in {countdownFloat.toFixed(1)}s
                </div>
              ) : (
                <button
                  disabled={busy || status !== "betting"}
                  onClick={handlePlaceBet}
                  className="w-full py-4 rounded-lg bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <Zap className="w-4 h-4" />
                  {status === "betting" ? `PLACE BET (${formatEtb(betAmount)})` : "WAIT FOR TAKEOFF"}
                </button>
              )}
            </div>

            {/* Live Players Table */}
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 space-y-2 shadow-sm">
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
