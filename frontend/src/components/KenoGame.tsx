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
    (
      sequence: number[],
      activePicks: number[],
      onComplete?: () => void,
    ) => {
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
    socket.on("keno:settled", (payload: { templateId: string; drawSequence?: number[]; drawnNumbers: number[] }) => {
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
    });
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
          setTimeout(() => setConfetti(false), 2600);
          onToast(`Keno WIN! ${res.matchesCount} hits (${res.multiplier}x) → +${formatEtb(res.payoutAmount)}`);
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
      const res = await apiFetch<{ ticketId: string; roundId: string; balanceAfter?: number }>("/keno/tickets", {
        method: "POST",
        token,
        body: JSON.stringify({
          roundId: activeRoom.round.id,
          mode,
          betAmount,
          picks,
        }),
      });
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
    if (!activeRoom) return [1000, 2000, 5000, 10000];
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
      <div className="text-[10px] font-black uppercase tracking-widest text-amber-300/80 px-0.5">{label}</div>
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
              className={`h-9 sm:h-10 rounded-md font-mono-num text-xs sm:text-sm font-black border transition-all duration-150 ${
                hit
                  ? `bg-gradient-to-br from-emerald-400 to-emerald-600 text-slate-950 border-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.75)] ${isLatest ? "scale-110" : ""}`
                  : picked
                    ? "bg-gradient-to-br from-[#F5B82E] to-amber-500 text-slate-950 border-amber-200 shadow-md scale-[1.03]"
                    : drawn
                      ? `bg-sky-500/30 text-sky-200 border-sky-400/70 ${isLatest ? "scale-110 ring-2 ring-sky-300" : ""}`
                      : "bg-[#131C33] hover:bg-[#1E2A4A] text-slate-200 border-white/10 active:scale-95"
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
    <div className="space-y-4">
      <ConfettiCannon active={confetti} />

      {/* Top Fast Keno Control Strip */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 mr-2">
            <Grid3X3 className="w-4 h-4 text-[#F5B82E]" />
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
              Fast Keno (1–80)
            </span>
          </div>

          <div className="flex bg-slate-100 dark:bg-[#07090F] p-1 rounded border border-slate-200 dark:border-white/10 text-xs font-bold">
            <button
              onClick={() => setPlayMode("instant")}
              className={`px-3 py-1 rounded inline-flex items-center gap-1 transition ${
                playMode === "instant" ? "bg-[#F5B82E] text-slate-950" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Instant Fast Draw
            </button>
            <button
              onClick={() => setPlayMode("live")}
              className={`px-3 py-1 rounded inline-flex items-center gap-1 transition ${
                playMode === "live" ? "bg-sky-500 text-slate-950" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Live Rooms
            </button>
          </div>

          {playMode === "live" &&
            rooms.map((r) => (
              <button
                key={r.template.id}
                onClick={() => setSelectedTplId(r.template.id)}
                className={`px-2.5 py-1 rounded text-xs font-bold border transition ${
                  activeRoom?.template.id === r.template.id
                    ? "bg-[#F5B82E] border-amber-400 text-slate-950"
                    : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300"
                }`}
              >
                {r.template.name} ({r.template.drawIntervalSec}s)
              </button>
            ))}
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
              disabled={drawing}
              onClick={() => setMode("demo")}
              className={`px-3 py-1 rounded transition ${
                mode === "demo" ? "bg-[#F5B82E] text-slate-950" : "text-slate-600 dark:text-slate-400"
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
              className={`px-3 py-1 rounded transition ${
                mode === "real" ? "bg-emerald-500 text-slate-950" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Real ({formatEtb(walletSpendable)})
            </button>
          </div>
        </div>
      </div>

      {activeRoom && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left 8 Cols: Animated Ball Chute + 1-80 Board + Hot/Cold */}
          <div className="lg:col-span-8 space-y-3">
            {/* Animated 20-Ball Chute Stage */}
            <div className="rounded-xl border-2 border-amber-500/30 bg-gradient-to-r from-[#080D1B] via-[#0F172A] to-[#080D1B] p-3.5 sm:p-4 shadow-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  {drawing ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 font-black animate-pulse">
                      Drawing Ball {revealedBalls.length} / 20
                    </span>
                  ) : playMode === "live" ? (
                    <span className="inline-flex items-center gap-1.5 text-sky-300 font-bold">
                      <Clock className="w-4 h-4" />
                      Next Live Draw: <span className="font-mono-num text-sm text-white">{countdownSec}s</span>
                    </span>
                  ) : (
                    <span className="text-amber-300 font-bold">
                      Instant Draw Ready — Pick 1–10 spots &amp; hit Play!
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-mono-num font-bold">
                    Hits: {liveHitsCount}/{picks.length}
                  </span>
                </div>

                {lastResultBanner && !drawing && (
                  <div
                    className={`px-3 py-1 rounded-full text-xs font-black font-mono-num ${
                      lastResultBanner.status === "won"
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {lastResultBanner.status === "won"
                      ? `WON ${formatEtb(lastResultBanner.payoutAmount)} (${lastResultBanner.multiplier}x)`
                      : `${lastResultBanner.matchesCount} Hits — Try Again`}
                  </div>
                )}
              </div>

              {/* Ball Chute Display (1..20 balls popping in order) */}
              <div className="min-h-[48px] bg-[#060913] border border-white/10 rounded-lg p-2 flex flex-wrap items-center gap-1.5">
                {visibleDrawn.length === 0 ? (
                  <span className="text-xs text-slate-500 px-2">20 drawn balls will pop out here one by one…</span>
                ) : (
                  visibleDrawn.map((num, i) => {
                    const isHit = picks.includes(num);
                    return (
                      <div
                        key={`${num}-${i}`}
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-mono-num font-black shadow-md border animate-keno-ball ${
                          isHit
                            ? "bg-gradient-to-br from-emerald-300 to-emerald-600 text-slate-950 border-white ring-2 ring-emerald-400/60"
                            : "bg-gradient-to-br from-amber-200 to-amber-500 text-slate-950 border-amber-100"
                        }`}
                      >
                        {num}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 1-80 Board (Split 1-40 / 41-80) */}
            <div className="rounded-xl border-2 border-amber-500/25 bg-gradient-to-br from-[#080D18] to-[#11192E] p-4 sm:p-5 space-y-4 shadow-2xl">
              {/* Quick Pick & Hot/Cold Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    disabled={drawing}
                    onClick={() => quickPick(6)}
                    className="px-2.5 py-1.5 rounded bg-[#F5B82E] hover:brightness-105 text-slate-950 font-black inline-flex items-center gap-1"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Quick Pick 6
                  </button>
                  <button
                    disabled={drawing}
                    onClick={() => pickFromList(activeRoom.hotNumbers, 5)}
                    className="px-2.5 py-1.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-300 font-bold inline-flex items-center gap-1"
                  >
                    <Flame className="w-3.5 h-3.5" />
                    Hot 5
                  </button>
                  <button
                    disabled={drawing}
                    onClick={() => pickFromList(activeRoom.coldNumbers, 5)}
                    className="px-2.5 py-1.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-300 font-bold inline-flex items-center gap-1"
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    Cold 5
                  </button>
                  <button
                    disabled={drawing}
                    onClick={() => setPicks([])}
                    className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 text-slate-300 font-bold inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>

                <div className="text-[11px] font-mono-num font-bold text-slate-300">
                  Selected: <span className="text-[#F5B82E]">{picks.length}/10</span>
                </div>
              </div>

              {renderHalfGrid(1, 40, "Top Field (1 – 40)")}
              {renderHalfGrid(41, 80, "Bottom Field (41 – 80)")}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-2 border-t border-white/10">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  RTP Target: {((config?.targetRtpBps ?? 9500) / 100).toFixed(2)}%
                </span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F5B82E]" /> Picked</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-sky-500/70" /> Drawn</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Hit</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right 4 Cols: Betting Slip + Live Paytable + My Tickets */}
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-4 space-y-4 shadow-sm">
              {/* Current Ticket Slip Preview */}
              <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <span>Your Ticket ({picks.length} Spots)</span>
                  <span className="font-mono-num text-amber-500">{formatEtb(betAmount)}</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {picks.length === 0 ? (
                    <span className="text-[11px] text-slate-400">Tap numbers on the grid to build your ticket</span>
                  ) : (
                    picks.map((n) => (
                      <span
                        key={n}
                        className={`px-2 py-0.5 rounded text-xs font-mono-num font-black ${
                          drawnSet.has(n)
                            ? "bg-emerald-500 text-slate-950"
                            : "bg-amber-500/20 text-amber-400 border border-amber-400/40"
                        }`}
                      >
                        {n}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  <span>Stake ({mode.toUpperCase()})</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {chipAmounts.map((amt) => (
                    <button
                      key={amt}
                      disabled={drawing}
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

              {/* Live Paytable */}
              <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 rounded-lg p-3 space-y-1.5">
                <div className="flex justify-between text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <span>Payouts ({picks.length} Spots)</span>
                  <span>Win</span>
                </div>
                {Object.keys(currentPaytable).length === 0 ? (
                  <div className="text-xs text-slate-400">Pick 1–10 numbers</div>
                ) : (
                  <div className="space-y-1 text-xs">
                    {Object.entries(currentPaytable).map(([hits, mult]) => (
                      <div
                        key={hits}
                        className={`flex justify-between font-mono-num px-1.5 py-0.5 rounded ${
                          Number(hits) === liveHitsCount && visibleDrawn.length > 0
                            ? "bg-emerald-500/20 ring-1 ring-emerald-400/50"
                            : ""
                        }`}
                      >
                        <span className="text-slate-700 dark:text-slate-300">{hits} Hits</span>
                        <span className="font-black text-emerald-500">
                          {mult}x ({formatEtb(Math.floor(betAmount * mult))})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {playMode === "instant" ? (
                <button
                  disabled={busy || drawing || picks.length === 0}
                  onClick={handleInstantPlay}
                  className="w-full py-4 rounded-lg bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <Zap className="w-4 h-4" />
                  {drawing ? "DRAWING 20 BALLS…" : `PLAY FAST DRAW (${formatEtb(betAmount)})`}
                </button>
              ) : (
                <button
                  disabled={busy || drawing || picks.length === 0}
                  onClick={handlePlaceRoomTicket}
                  className="w-full py-4 rounded-lg bg-gradient-to-r from-sky-500 to-cyan-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <Ticket className="w-4 h-4" />
                  JOIN LIVE DRAW ({formatEtb(betAmount)})
                </button>
              )}
            </div>

            {/* My Keno Tickets History */}
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 space-y-2.5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#F5B82E]" />
                  My Keno Tickets
                </span>
                <span className="text-[10px] text-slate-400">{combinedTickets.length} recent</span>
              </div>
              {combinedTickets.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">Your Keno tickets will appear here</div>
              ) : (
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {combinedTickets.map((t) => {
                    const tDrawn = new Set(t.drawnNumbers ?? []);
                    return (
                      <div
                        key={t.id}
                        className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono-num text-[11px] text-slate-500">
                            {formatEtb(t.betAmount)} · {t.mode.toUpperCase()}
                          </span>
                          <div className="flex items-center gap-2">
                            {t.status === "pending" ? (
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[10px] font-bold">
                                Pending Draw
                              </span>
                            ) : t.status === "won" ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[10px] font-black font-mono-num">
                                +{formatEtb(t.payoutAmount)} ({t.matchesCount}✓)
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[10px] font-mono-num">{t.matchesCount}✓ Lost</span>
                            )}
                            <button
                              disabled={drawing}
                              onClick={() => {
                                setPicks(t.picks);
                                setBetAmount(t.betAmount);
                              }}
                              title="Repeat these numbers"
                              className="text-slate-400 hover:text-[#F5B82E]"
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
                                  : "bg-white dark:bg-[#0E131F] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10"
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
  );
}
