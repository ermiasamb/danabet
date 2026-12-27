"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Grid3X3,
  Sparkles,
  Clock,
  ShieldCheck,
  Wand2,
  Trash2,
  Ticket,
  Flame,
  Snowflake,
  Zap,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { gameAudio } from "@/lib/gameAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";
import { HiLoWinVfx, HiLoWinVfxState } from "@/components/HiLoWinVfx";

interface KenoTicketItem {
  id: string;
  roundId: string;
  mode: "demo" | "real";
  betAmount: number;
  picks: number[];
  drawnNumbers: number[];
  matchesCount: number;
  multiplier: number;
  payoutAmount: number;
  status: "pending" | "won" | "lost";
  createdAt: string;
}

interface KenoRoom {
  template: {
    id: string;
    name: string;
    minBet: number;
    maxBet: number;
    drawIntervalSec: number;
  };
  round: {
    id: string;
    status: "open" | "settled";
    drawsAt: string;
    serverSeedHash: string;
    ticketsCount: number;
  };
  hotNumbers: number[];
  coldNumbers: number[];
  lastSettled: {
    id: string;
    drawnNumbers: number[];
    drawSequence?: number[];
    serverSeedHash: string;
    serverSeed: string | null;
    settledAt: string | null;
  } | null;
  myTickets: KenoTicketItem[];
}

interface KenoConfig {
  enabled: boolean;
  targetRtpBps: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
}

/** Perforated golden/emerald ticket stub pill for selected spots */
function TicketSpotStub({ num, hit }: { num: number; hit: boolean }) {
  return (
    <span
      className={`relative inline-flex items-center justify-center min-w-[30px] h-7 px-2 rounded-md font-mono-num text-xs font-black shadow-sm transition ${
        hit
          ? "bg-gradient-to-b from-[#34D399] to-[#059669] text-slate-950 border border-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.5)]"
          : "bg-gradient-to-b from-[#FCE181] via-[#F5B82E] to-[#C8820A] text-[#111315] border border-amber-200/80"
      }`}
    >
      {/* Left & right circular ticket perforations */}
      <span className="pointer-events-none absolute -left-[3px] top-1/2 -translate-y-1/2 w-1.5 h-2 rounded-r-full bg-[#061A14]" />
      <span className="pointer-events-none absolute -right-[3px] top-1/2 -translate-y-1/2 w-1.5 h-2 rounded-l-full bg-[#061A14]" />
      {num}
    </span>
  );
}

export function KenoGame({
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
  const [rooms, setRooms] = useState<KenoRoom[]>([]);
  const [config, setConfig] = useState<KenoConfig | null>(null);
  const [paytables, setPaytables] = useState<Record<number, Record<number, number>>>({});
  const [selectedTplId, setSelectedTplId] = useState<string | null>(null);
  const [playMode, setPlayMode] = useState<"instant" | "live">("instant");
  const [mode, setMode] = useState<"demo" | "real">("demo");
  const [betAmount, setBetAmount] = useState<number>(1000);
  const [picks, setPicks] = useState<number[]>([7, 14, 21, 35, 55, 72]);
  const [busy, setBusy] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [winCelebration, setWinCelebration] = useState<HiLoWinVfxState | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [sfxOn, setSfxOn] = useState(true);

  // One-by-one animated draw state
  const [drawing, setDrawing] = useState(false);
  const [revealedBalls, setRevealedBalls] = useState<number[]>([]);
  const [latestBall, setLatestBall] = useState<number | null>(null);
  const [localTickets, setLocalTickets] = useState<KenoTicketItem[]>([]);
  const [lastResultBanner, setLastResultBanner] = useState<{
    matchesCount: number;
    multiplier: number;
    payoutAmount: number;
    status: "won" | "lost";
  } | null>(null);

  const drawTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearDrawAnimation = () => {
    if (drawTimerRef.current) {
      clearInterval(drawTimerRef.current);
      drawTimerRef.current = null;
    }
  };

  useEffect(() => () => clearDrawAnimation(), []);

  const animateDrawSequence = useCallback(
    (sequence: number[], activePicks: number[], onComplete?: () => void) => {
      clearDrawAnimation();
      setDrawing(true);
      setRevealedBalls([]);
      setLatestBall(null);
      setLastResultBanner(null);

      const picksSet = new Set(activePicks);
      let idx = 0;

      drawTimerRef.current = setInterval(() => {
        if (idx >= sequence.length) {
          clearDrawAnimation();
          setDrawing(false);
          onComplete?.();
          return;
        }
        const ball = sequence[idx];
        const hit = picksSet.has(ball);
        gameAudio.playBallPop(hit, idx);
        setLatestBall(ball);
        setRevealedBalls((prev) => [...prev, ball]);
        idx++;
      }, 155);
    },
    [],
  );

  const loadRooms = useCallback(async () => {
    try {
      const data = await apiFetch<{
        config: KenoConfig;
        paytables: Record<number, Record<number, number>>;
        rooms: KenoRoom[];
      }>("/keno/rooms", { token });
      setConfig(data.config);
      setPaytables(data.paytables);
      setRooms(data.rooms);
      setSelectedTplId((prev) => prev || data.rooms[0]?.template.id || null);
    } catch {
      /* soft fail */
    }
  }, [token]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const socket = io("/keno", { transports: ["websocket", "polling"] });
    socket.on(
      "keno:settled",
      (payload: { templateId: string; drawSequence?: number[]; drawnNumbers: number[] }) => {
        if (playMode === "live" && payload.templateId === selectedTplId) {
          const seq = payload.drawSequence ?? payload.drawnNumbers;
          animateDrawSequence(seq, picks, () => {
            loadRooms();
            if (token) onWalletRefresh();
          });
        } else {
          loadRooms();
          if (token) onWalletRefresh();
        }
      },
    );
    socket.on("keno:round_created", () => loadRooms());
    socket.on("keno:ticket_placed", () => loadRooms());
    return () => {
      socket.disconnect();
    };
  }, [loadRooms, token, onWalletRefresh, playMode, selectedTplId, picks, animateDrawSequence]);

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

  const countdownSec = activeRoom
    ? Math.max(0, Math.ceil((new Date(activeRoom.round.drawsAt).getTime() - nowMs) / 1000))
    : 0;

  const visibleDrawn = useMemo(() => {
    if (drawing || revealedBalls.length > 0) return revealedBalls;
    return activeRoom?.lastSettled?.drawnNumbers ?? [];
  }, [drawing, revealedBalls, activeRoom?.lastSettled]);

  const drawnSet = useMemo(() => new Set(visibleDrawn), [visibleDrawn]);
  const liveHitsCount = useMemo(() => picks.filter((p) => drawnSet.has(p)).length, [picks, drawnSet]);

  useEffect(() => {
    if (drawing) {
      gameAudio.setIntensity("climax");
    } else if (localTickets.some((t) => t.status === "pending")) {
      gameAudio.setIntensity("tension");
    } else {
      gameAudio.setIntensity("calm");
    }
  }, [drawing, localTickets]);

  const toggleNumber = (n: number) => {
    if (drawing) return;
    gameAudio.playNumberSelect();
    setPicks((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n);
      if (prev.length >= 10) {
        onToast("Maximum 10 numbers per Keno ticket", true);
        return prev;
      }
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  const quickPick = (count = 6) => {
    if (drawing) return;
    gameAudio.playNumberSelect();
    const pool = Array.from({ length: 80 }, (_, i) => i + 1);
    const chosen: number[] = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      chosen.push(pool[idx]);
      pool.splice(idx, 1);
    }
    setPicks(chosen.sort((a, b) => a - b));
  };

  const pickFromList = (source: number[], count = 5) => {
    if (drawing || source.length === 0) return;
    gameAudio.playNumberSelect();
    setPicks(source.slice(0, count).sort((a, b) => a - b));
  };

  const handleInstantPlay = async () => {
    if (!activeRoom || drawing) return;
    if (picks.length < 1) {
      onToast("Select 1 to 10 numbers first", true);
      return;
    }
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
      const res = await apiFetch<{
        ticketId: string;
        roundId: string;
        mode: "demo" | "real";
        betAmount: number;
        picks: number[];
        drawnNumbers: number[];
        drawSequence: number[];
        matchesCount: number;
        multiplier: number;
        payoutAmount: number;
        status: "won" | "lost";
        settledAt: string;
        balanceAfter?: number;
      }>("/keno/instant", {
        method: "POST",
        token,
        body: JSON.stringify({
          templateId: activeRoom.template.id,
          mode,
          betAmount,
          picks,
        }),
      });

      if (mode === "demo" && !token) {
        onDemoBalanceUpdate(demoBalance - betAmount);
      }

      animateDrawSequence(res.drawSequence, res.picks, async () => {
        setLastResultBanner({
          matchesCount: res.matchesCount,
          multiplier: res.multiplier,
          payoutAmount: res.payoutAmount,
          status: res.status,
        });
        setLocalTickets((prev) => [
          {
            id: res.ticketId,
            roundId: res.roundId,
            mode: res.mode,
            betAmount: res.betAmount,
            picks: res.picks,
            drawnNumbers: res.drawnNumbers,
            matchesCount: res.matchesCount,
            multiplier: res.multiplier,
            payoutAmount: res.payoutAmount,
            status: res.status,
            createdAt: res.settledAt,
          },
          ...prev.slice(0, 14),
        ]);

        if (res.mode === "demo") {
          if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
          else onDemoBalanceUpdate(demoBalance - betAmount + res.payoutAmount);
        } else {
          await onWalletRefresh();
        }

        if (res.status === "won") {
          gameAudio.playCashoutChing(res.multiplier);
          setConfetti(true);
          setWinCelebration({
            id: Date.now(),
            amountText: formatEtb(res.payoutAmount),
            multiplierText: `${res.multiplier}x`,
            title: "KENO WIN",
            detail: `${res.matchesCount} numbers matched`,
          });
          onToast(
            `Keno WIN! ${res.matchesCount} hits (${res.multiplier}x) → +${formatEtb(res.payoutAmount)}`,
          );
        }
        await loadRooms();
      });
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceRoomTicket = async () => {
    if (!activeRoom) return;
    if (picks.length < 1) {
      onToast("Select 1 to 10 numbers first", true);
      return;
    }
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
      const res = await apiFetch<{ ticketId: string; roundId: string; balanceAfter?: number }>(
        "/keno/tickets",
        {
          method: "POST",
          token,
          body: JSON.stringify({
            roundId: activeRoom.round.id,
            mode,
            betAmount,
            picks,
          }),
        },
      );
      gameAudio.playNumberSelect();
      if (mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance - betAmount);
      } else {
        await onWalletRefresh();
      }
      setLocalTickets((prev) => [
        {
          id: res.ticketId,
          roundId: res.roundId,
          mode,
          betAmount,
          picks: [...picks],
          drawnNumbers: [],
          matchesCount: 0,
          multiplier: 0,
          payoutAmount: 0,
          status: "pending",
          createdAt: new Date().toISOString(),
        },
        ...prev.slice(0, 14),
      ]);
      await loadRooms();
      onToast(`Live Keno ticket locked (${picks.length} spots • ${formatEtb(betAmount)})!`);
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const currentPaytable = paytables[picks.length] ?? {};

  const chipAmounts = useMemo(() => {
    if (!activeRoom) return [1000, 2000, 5000, 10000, 25000];
    const min = activeRoom.template.minBet;
    const max = activeRoom.template.maxBet;
    return [min, min * 2, min * 5, min * 10, min * 25].filter((v) => v <= max);
  }, [activeRoom]);

  const combinedTickets = useMemo(() => {
    const map = new Map<string, KenoTicketItem>();
    for (const t of activeRoom?.myTickets ?? []) map.set(t.id, t);
    for (const t of localTickets) if (!map.has(t.id)) map.set(t.id, t);
    return Array.from(map.values()).slice(0, 12);
  }, [activeRoom?.myTickets, localTickets]);

  const renderHalfGrid = (start: number, end: number, label: string) => (
    <div className="space-y-1.5">
      <div className="text-[10px] font-black uppercase tracking-widest text-[#F7C348]/85 px-0.5">
        {label}
      </div>
      <div className="grid grid-cols-10 gap-1 sm:gap-1.5">
        {Array.from({ length: end - start + 1 }, (_, i) => {
          const num = start + i;
          const picked = picks.includes(num);
          const drawn = drawnSet.has(num);
          const hit = picked && drawn;
          const isLatest = latestBall === num;

          return (
            <button
              key={num}
              disabled={drawing}
              onClick={() => toggleNumber(num)}
              className={`h-8 sm:h-10 rounded-lg font-mono-num text-[11px] sm:text-sm font-black border transition-all duration-150 ${
                hit
                  ? `bg-gradient-to-b from-[#34D399] to-[#059669] text-slate-950 border-emerald-200 ring-2 ring-emerald-300/70 shadow-[0_0_16px_rgba(16,185,129,0.75)] ${
                      isLatest ? "scale-110" : ""
                    }`
                  : picked
                    ? "bg-gradient-to-b from-[#FFD873] via-[#F5B82E] to-[#C8820A] text-[#111315] border-[#FFE8A3] shadow-[0_0_14px_rgba(247,195,72,0.5)] scale-[1.03]"
                    : drawn
                      ? `bg-gradient-to-b from-[#1A6B6A]/85 to-[#0E4345]/95 text-teal-100 border-[#2DD4BF]/70 shadow-[0_0_10px_rgba(45,212,191,0.28)] ${
                          isLatest ? "scale-110 ring-2 ring-teal-300" : ""
                        }`
                      : "bg-[#0D2720]/90 hover:bg-[#13382E] text-slate-100 border-[#2A584A]/65 hover:border-[#F5B942]/45 shadow-inner active:scale-95"
              }`}
            >
              {num}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto">
      <ConfettiCannon active={confetti} onDone={() => setConfetti(false)} />
      <HiLoWinVfx celebration={winCelebration} onDone={() => setWinCelebration(null)} />

      {/* LUXURY EMERALD & GOLD KENO CASINO CABINET */}
      <div
        className="relative rounded-2xl border border-[#F5B942]/30 p-3 sm:p-4 lg:p-5 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.82)] text-white overflow-hidden"
        style={{
          background:
            "radial-gradient(ellipse 85% 75% at 50% 35%, #062319 0%, #031A12 58%, #02110C 100%)",
        }}
      >
        <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-[#F5B942]/15" />

        {/* TOP HEADER CARD */}
        <div
          className="relative z-10 rounded-xl border border-[#F5B942]/25 p-3 sm:p-3.5 space-y-2.5 shadow-lg"
          style={{
            background: "rgba(8, 28, 22, 0.78)",
            backdropFilter: "blur(12px)",
          }}
        >
          {/* Row 1: Title + Play Mode Switcher + Live Room Pills */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <div className="flex items-center gap-1.5 mr-1">
              <Grid3X3 className="w-4 h-4 text-[#F7C348]" />
              <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-amber-100">
                FAST KENO (1–80)
              </span>
            </div>

            <div className="inline-flex rounded-lg bg-[#051410]/90 border border-[#F5B942]/20 p-0.5 text-[11px] font-bold">
              <button
                onClick={() => setPlayMode("instant")}
                className={`px-2.5 sm:px-3 py-1 rounded-md inline-flex items-center gap-1.5 transition ${
                  playMode === "instant"
                    ? "bg-gradient-to-b from-[#1A6B5C] to-[#0E4A3E] text-emerald-100 border border-[#2DD4BF]/50 shadow"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-[#F7C348]" />
                <span>Instant Fast Draw</span>
              </button>
              <button
                onClick={() => setPlayMode("live")}
                className={`px-2.5 sm:px-3 py-1 rounded-md inline-flex items-center gap-1.5 transition ${
                  playMode === "live"
                    ? "bg-gradient-to-b from-[#1A6B5C] to-[#0E4A3E] text-emerald-100 border border-[#2DD4BF]/50 shadow"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-teal-300" />
                <span>Live Rooms</span>
              </button>
            </div>

            {playMode === "live" &&
              rooms.map((r) => {
                const isSelected = activeRoom?.template.id === r.template.id;
                return (
                  <button
                    key={r.template.id}
                    onClick={() => setSelectedTplId(r.template.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold border transition ${
                      isSelected
                        ? "bg-gradient-to-b from-[#F7C348] to-[#D9931E] border-amber-200/80 text-[#111315] shadow-[0_0_16px_rgba(247,195,72,0.4)]"
                        : "bg-[#0D2820]/80 border-[#F5B942]/25 text-slate-200 hover:border-[#F5B942]/60"
                    }`}
                  >
                    {r.template.name} ({r.template.drawIntervalSec}s)
                  </button>
                );
              })}
          </div>

          {/* Row 2: Sound Toggle + Demo/Real Balance Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const next = !sfxOn;
                  setSfxOn(next);
                  gameAudio.setSfxEnabled(next);
                }}
                title={sfxOn ? "Sound Effects ON" : "Sound Effects OFF"}
                aria-label="Toggle Sound Effects"
                className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 transition ${
                  sfxOn
                    ? "bg-[#152E25] border-[#F5B942]/45 text-[#F7C348]"
                    : "bg-[#061812] border-white/15 text-slate-400"
                }`}
              >
                {sfxOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>

              <div className="inline-flex rounded-lg bg-[#051410]/90 border border-[#F5B942]/20 p-0.5 text-[11px] font-extrabold">
                <button
                  disabled={drawing}
                  onClick={() => setMode("demo")}
                  className={`px-3 py-1 rounded-md transition ${
                    mode === "demo"
                      ? "bg-gradient-to-b from-[#F7C348] to-[#D9931E] text-[#111315] shadow-[0_0_12px_rgba(247,195,72,0.35)]"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Demo ({formatEtb(demoBalance)})
                </button>
                <button
                  disabled={drawing}
                  onClick={() => {
                    if (!token) onRequireAuth();
                    else setMode("real");
                  }}
                  className={`px-3 py-1 rounded-md transition ${
                    mode === "real"
                      ? "bg-gradient-to-b from-[#16A366] to-[#0E7447] text-white shadow-[0_0_12px_rgba(22,163,102,0.4)]"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Real ({formatEtb(walletSpendable)})
                </button>
              </div>
            </div>

            {config && !config.enabled && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/40 text-[10px] font-black text-rose-300 uppercase">
                PAUSED BY ADMIN
              </span>
            )}
          </div>
        </div>

        {/* MAIN CONTENT GRID */}
        {activeRoom && (
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT 8 COLS: BALL CHUTE + 1-80 BOARD */}
            <div className="lg:col-span-8 space-y-3.5">
              {/* 20-BALL CHUTE PANEL */}
              <div
                className="rounded-xl border border-[#F5B942]/25 p-3.5 sm:p-4 space-y-3 shadow-xl"
                style={{
                  background: "rgba(8, 28, 22, 0.78)",
                  backdropFilter: "blur(12px)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    {drawing ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 border border-[#F7C348]/60 text-[#F7C348] font-black animate-pulse">
                        Drawing Ball {revealedBalls.length} / 20
                      </span>
                    ) : playMode === "live" ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-200 font-bold">
                        <Clock className="w-3.5 h-3.5 text-teal-300" />
                        <span>Next Live Draw:</span>
                        <span className="font-mono-num text-sm font-black text-white">
                          {countdownSec}s
                        </span>
                      </span>
                    ) : (
                      <span className="text-[#F7C348] font-bold">
                        Instant Draw Ready — Pick 1–10 spots &amp; hit Play!
                      </span>
                    )}
                    <span className="px-2.5 py-0.5 rounded-md bg-[#0E3B2E] border border-[#16A366]/55 text-emerald-300 font-mono-num font-bold">
                      Hits: {liveHitsCount}/{picks.length}
                    </span>
                  </div>

                  {lastResultBanner && !drawing && (
                    <div
                      className={`px-3 py-1 rounded-full text-xs font-black font-mono-num ${
                        lastResultBanner.status === "won"
                          ? "bg-gradient-to-r from-[#16A366] to-[#0E7447] text-white border border-emerald-300/60 shadow"
                          : "bg-[#0B221B] text-slate-300 border border-white/15"
                      }`}
                    >
                      {lastResultBanner.status === "won"
                        ? `WON ${formatEtb(lastResultBanner.payoutAmount)} (${lastResultBanner.multiplier}x)`
                        : `${lastResultBanner.matchesCount} Hits — Try Again`}
                    </div>
                  )}
                </div>

                {/* Recessed Felt Ball Well with 3D Metallic Gold & Emerald Spheres */}
                <div className="min-h-[54px] bg-[#04140F]/85 border border-[#F5B942]/15 rounded-xl p-2.5 flex flex-wrap items-center gap-1.5 sm:gap-2 shadow-inner">
                  {visibleDrawn.length === 0 ? (
                    <span className="text-xs text-slate-400 px-1.5">
                      20 drawn balls will pop out here one by one…
                    </span>
                  ) : (
                    visibleDrawn.map((num, i) => {
                      const isHit = picks.includes(num);
                      return (
                        <div
                          key={`${num}-${i}`}
                          className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-xs sm:text-[13px] font-mono-num font-black animate-keno-ball ${
                            isHit
                              ? "text-slate-950 border border-emerald-200 ring-2 ring-emerald-400/60 shadow-[0_4px_14px_rgba(16,185,129,0.65)]"
                              : "text-[#111315] border border-amber-200/70 shadow-[0_4px_12px_rgba(0,0,0,0.6)]"
                          }`}
                          style={{
                            background: isHit
                              ? "radial-gradient(circle at 32% 28%, #A7F3D0 0%, #34D399 40%, #059669 85%, #064E3B 100%)"
                              : "radial-gradient(circle at 32% 28%, #FFF7C8 0%, #F7C348 38%, #C47D11 82%, #784805 100%)",
                          }}
                        >
                          {num}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* 1–80 KENO BOARD PANEL */}
              <div
                className="rounded-xl border border-[#F5B942]/25 p-3.5 sm:p-4 space-y-3.5 shadow-xl"
                style={{
                  background: "rgba(8, 28, 22, 0.78)",
                  backdropFilter: "blur(12px)",
                }}
              >
                {/* Quick Pick / Hot / Cold / Clear Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      disabled={drawing}
                      onClick={() => quickPick(6)}
                      className="px-3 py-1.5 rounded-lg text-[#111315] font-black inline-flex items-center gap-1.5 border border-amber-200/80 shadow-[0_0_14px_rgba(247,195,72,0.35)] hover:brightness-105 transition active:scale-95"
                      style={{
                        background: "linear-gradient(180deg, #F7C348 0%, #D9931E 100%)",
                      }}
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Quick Pick 6</span>
                    </button>
                    <button
                      disabled={drawing}
                      onClick={() => pickFromList(activeRoom.hotNumbers, 5)}
                      className="px-3 py-1.5 rounded-lg bg-[#3A1920]/85 hover:bg-[#4D202A] border border-[#E14938]/45 text-rose-200 font-bold inline-flex items-center gap-1.5 transition active:scale-95"
                    >
                      <Flame className="w-3.5 h-3.5 text-[#F87171]" />
                      <span>Hot 5</span>
                    </button>
                    <button
                      disabled={drawing}
                      onClick={() => pickFromList(activeRoom.coldNumbers, 5)}
                      className="px-3 py-1.5 rounded-lg bg-[#102E3D]/85 hover:bg-[#163D52] border border-sky-400/45 text-sky-200 font-bold inline-flex items-center gap-1.5 transition active:scale-95"
                    >
                      <Snowflake className="w-3.5 h-3.5 text-sky-300" />
                      <span>Cold 5</span>
                    </button>
                    <button
                      disabled={drawing}
                      onClick={() => setPicks([])}
                      className="px-3 py-1.5 rounded-lg bg-[#0D2720]/90 hover:bg-[#14372E] border border-white/15 text-slate-200 font-bold inline-flex items-center gap-1.5 transition active:scale-95"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-slate-300" />
                      <span>Clear</span>
                    </button>
                  </div>

                  <div className="text-xs font-mono-num font-bold text-slate-300">
                    Selected: <span className="text-[#F7C348] font-black">{picks.length}/10</span>
                  </div>
                </div>

                {renderHalfGrid(1, 40, "TOP FIELD (1 – 40)")}
                {renderHalfGrid(41, 80, "BOTTOM FIELD (41 – 80)")}

                <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-slate-300/80 pt-2 border-t border-[#F5B942]/15">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#F5B82E]" /> Picked
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#2DD4BF]" /> Drawn
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> Hit
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT 4 COLS: TICKET SLIP + STAKE + PAYOUTS + MY TICKETS */}
            <div className="lg:col-span-4 space-y-3.5">
              {/* Ticket & Betting Slip Card */}
              <div
                className="rounded-xl border border-[#F5B942]/25 p-4 space-y-4 shadow-xl"
                style={{
                  background: "rgba(8, 28, 22, 0.78)",
                  backdropFilter: "blur(12px)",
                }}
              >
                {/* Ticket Stubs Preview */}
                <div className="bg-[#051510]/85 border border-[#F5B942]/15 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-100">Your Ticket ({picks.length} Spots)</span>
                    <span className="font-mono-num font-black text-[#F7C348]">
                      {formatEtb(betAmount)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {picks.length === 0 ? (
                      <span className="text-[11px] text-slate-400">
                        Tap numbers on the grid to build your ticket
                      </span>
                    ) : (
                      picks.map((n) => (
                        <TicketSpotStub key={n} num={n} hit={drawnSet.has(n)} />
                      ))
                    )}
                  </div>
                </div>

                {/* Stake Chips */}
                <div>
                  <div className="text-xs font-bold text-slate-200 mb-2">
                    Stake ({mode.toUpperCase()})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {chipAmounts.map((amt) => {
                      const active = betAmount === amt;
                      return (
                        <button
                          key={amt}
                          disabled={drawing}
                          onClick={() => setBetAmount(amt)}
                          className={`min-w-[44px] px-2.5 py-1.5 rounded-lg text-xs font-black font-mono-num border transition active:scale-95 ${
                            active
                              ? "bg-[#1A2F26] text-[#F7C348] border-[#F7C348] shadow-[0_0_12px_rgba(247,195,72,0.3)]"
                              : "bg-[#092019] text-slate-200 border-[#2A584A]/65 hover:border-[#F5B942]/50"
                          }`}
                        >
                          {(amt / 100).toFixed(0)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Payouts Box */}
                <div className="bg-[#051510]/85 border border-[#F5B942]/15 rounded-xl p-3 space-y-2">
                  <div className="flex justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span>PAYOUTS ({picks.length} SPOTS)</span>
                    <span>WIN</span>
                  </div>
                  {Object.keys(currentPaytable).length === 0 ? (
                    <div className="text-xs text-slate-400">Pick 1–10 numbers</div>
                  ) : (
                    <div className="space-y-1 text-xs">
                      {Object.entries(currentPaytable).map(([hits, mult]) => {
                        const isMatched =
                          Number(hits) === liveHitsCount && visibleDrawn.length > 0;
                        return (
                          <div
                            key={hits}
                            className={`flex justify-between font-mono-num px-2 py-1 rounded-md transition ${
                              isMatched
                                ? "bg-emerald-500/20 ring-1 ring-emerald-400/60"
                                : ""
                            }`}
                          >
                            <span className="text-slate-200 font-semibold">{hits} Hits</span>
                            <span className="font-black text-[#34D399]">
                              {mult}x ({formatEtb(Math.floor(betAmount * mult))})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Primary Play / Join CTA */}
                {playMode === "instant" ? (
                  <button
                    disabled={busy || drawing || picks.length === 0}
                    onClick={handleInstantPlay}
                    className="w-full py-3.5 rounded-xl text-[#111315] font-black text-sm border border-amber-200/80 shadow-[0_8px_24px_rgba(217,147,30,0.4)] hover:brightness-105 disabled:opacity-50 transition flex items-center justify-center gap-2 active:scale-[0.98]"
                    style={{
                      background: "linear-gradient(180deg, #F7C348 0%, #D9931E 100%)",
                    }}
                  >
                    <Zap className="w-4 h-4" />
                    <span>
                      {drawing ? "DRAWING 20 BALLS…" : `PLAY FAST DRAW (${formatEtb(betAmount)})`}
                    </span>
                  </button>
                ) : (
                  <button
                    disabled={busy || drawing || picks.length === 0}
                    onClick={handlePlaceRoomTicket}
                    className="w-full py-3.5 rounded-xl text-white font-black text-sm border border-teal-200/50 shadow-[0_0_24px_rgba(37,184,154,0.42)] hover:brightness-110 disabled:opacity-50 transition flex items-center justify-center gap-2 active:scale-[0.98]"
                    style={{
                      background: "linear-gradient(180deg, #27BA9D 0%, #0E7866 100%)",
                    }}
                  >
                    <Ticket className="w-4 h-4" />
                    <span>JOIN LIVE DRAW ({formatEtb(betAmount)})</span>
                  </button>
                )}
              </div>

              {/* My Keno Tickets Card */}
              <div
                className="rounded-xl border border-[#F5B942]/25 p-3.5 space-y-2.5 shadow-xl"
                style={{
                  background: "rgba(8, 28, 22, 0.78)",
                  backdropFilter: "blur(12px)",
                }}
              >
                <div className="flex items-center justify-between text-xs font-bold text-slate-200">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#F7C348]" />
                    <span>My Keno Tickets</span>
                  </span>
                  <span className="text-[11px] font-mono-num text-slate-400">
                    {combinedTickets.length} recent
                  </span>
                </div>

                {combinedTickets.length === 0 ? (
                  <div className="py-4 px-3 rounded-lg bg-[#051510]/75 border border-white/10 text-center text-xs text-slate-400">
                    Your Keno tickets will appear here
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto space-y-2 pr-0.5">
                    {combinedTickets.map((t) => {
                      const tDrawn = new Set(t.drawnNumbers ?? []);
                      return (
                        <div
                          key={t.id}
                          className="p-2.5 rounded-lg bg-[#051510]/85 border border-[#F5B942]/15 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono-num text-[11px] text-slate-400">
                              {formatEtb(t.betAmount)} · {t.mode.toUpperCase()}
                            </span>
                            <div className="flex items-center gap-2">
                              {t.status === "pending" ? (
                                <span className="px-2 py-0.5 rounded bg-amber-500/20 text-[#F7C348] text-[10px] font-bold">
                                  Pending Draw
                                </span>
                              ) : t.status === "won" ? (
                                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black font-mono-num">
                                  +{formatEtb(t.payoutAmount)} ({t.matchesCount}✓)
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[10px] font-mono-num">
                                  {t.matchesCount}✓ Lost
                                </span>
                              )}
                              <button
                                disabled={drawing}
                                onClick={() => {
                                  setPicks(t.picks);
                                  setBetAmount(t.betAmount);
                                }}
                                title="Repeat these numbers"
                                className="text-slate-400 hover:text-[#F7C348] transition"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {t.picks.map((num) => (
                              <span
                                key={num}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num font-bold ${
                                  tDrawn.has(num)
                                    ? "bg-emerald-500 text-slate-950"
                                    : "bg-[#0D2720] text-slate-200 border border-[#2A584A]/65"
                                }`}
                              >
                                {num}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
