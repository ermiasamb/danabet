"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Plane,
  Coins,
  ShieldCheck,
  Zap,
  Users,
  Volume2,
  VolumeX,
  Music,
  Lock,
  Trophy,
  History,
  Layers,
  Gamepad2,
  Wallet,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { gameAudio } from "@/lib/gameAudio";
import { AircraftVariant, CrashCanvasWorld } from "@/lib/crashCanvasEngine";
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

interface LeaderboardItem {
  id: string;
  playerLabel: string;
  mode: "demo" | "real";
  roomName: string;
  betAmount: number;
  cashoutMultiplier: number;
  payoutAmount: number;
  crashPoint: number;
  settledAt: string;
}

interface SimPlayer {
  id: string;
  label: string;
  avatarBg: string;
  betAmount: number;
  targetMult: number;
  joinRemainSec: number; // Trickles in dynamically during countdown
  cashedOut: boolean;
  cashoutMult: number | null;
  payoutAmount: number;
}

interface BetSlotState {
  amount: number;
  useAuto: boolean;
  autoCashout: string;
  activeBetId: string | null;
  roundId: string | null;
  busy: boolean;
}

const AVATAR_COLORS = [
  "bg-amber-500 text-slate-950",
  "bg-emerald-500 text-slate-950",
  "bg-sky-500 text-slate-950",
  "bg-violet-500 text-white",
  "bg-rose-500 text-white",
  "bg-teal-500 text-slate-950",
];

const SIM_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

function makeRandomMaskedName(): string {
  const first = SIM_LETTERS[Math.floor(Math.random() * SIM_LETTERS.length)];
  const mid = Math.floor(Math.random() * 9) + 1;
  const last = Math.floor(Math.random() * 10);
  return Math.random() > 0.45 ? `${first}***${last}` : `${mid}***${last}${Math.floor(Math.random() * 10)}`;
}

function buildSimulatedFeed(roundId: string, minBet: number, maxBet: number, windowSec: number): SimPlayer[] {
  const count = 30 + Math.floor(Math.random() * 15); // 30–44 dynamic bets per round
  const baseMultipliers = [1, 2, 3, 5, 10, 15, 20, 30, 50, 100];
  const stakes = baseMultipliers
    .map((m) => minBet * m)
    .filter((amt) => amt >= minBet && amt <= maxBet);
  const poolStakes = stakes.length > 0 ? stakes : [minBet];

  return Array.from({ length: count }, (_, idx) => {
    const betAmount = poolStakes[Math.floor(Math.random() * poolStakes.length)];
    // >62% of players target realistic winning multipliers (1.06x–2.80x) so >50% win on typical flights
    const r = Math.random();
    let targetMult: number;
    if (r < 0.44) {
      targetMult = Number((1.06 + Math.random() * 0.69).toFixed(2)); // 1.06x - 1.75x
    } else if (r < 0.68) {
      targetMult = Number((1.76 + Math.random() * 1.34).toFixed(2)); // 1.76x - 3.10x
    } else if (r < 0.88) {
      targetMult = Number((3.15 + Math.random() * 4.35).toFixed(2)); // 3.15x - 7.50x
    } else {
      targetMult = Number((7.6 + Math.random() * 14.0).toFixed(2)); // 7.60x - 21.60x
    }

    // First ~12 join immediately, rest trickle in smoothly across countdown window
    const joinRemainSec =
      idx < 12 ? 999 : Number((0.4 + Math.random() * Math.max(1.5, windowSec - 0.6)).toFixed(2));

    return {
      id: `sim-${roundId}-${idx}-${Math.floor(Math.random() * 10000)}`,
      label: makeRandomMaskedName(),
      avatarBg: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
      betAmount,
      targetMult,
      joinRemainSec,
      cashedOut: false,
      cashoutMult: null,
      payoutAmount: 0,
    };
  });
}

function buildFakeTopWins(filter: "top_wins" | "top_x" | "daily"): LeaderboardItem[] {
  const roomNames = ["Addis Express Jet", "Abyssinia Classic Jet", "VIP Sky High Jet"];
  const dailyOffset = filter === "daily" ? 0 : filter === "top_x" ? 1 : 2;
  const presets: Array<{ label: string; betEtb: number; mult: number; roomIdx: number }> = [
    { label: "D***8", betEtb: 480, mult: 96.42, roomIdx: 2 },
    { label: "A***4", betEtb: 420, mult: 88.15, roomIdx: 1 },
    { label: "M***1", betEtb: 500, mult: 74.60, roomIdx: 2 },
    { label: "T***9", betEtb: 350, mult: 98.84, roomIdx: 1 },
    { label: "S***3", betEtb: 290, mult: 91.25, roomIdx: 0 },
    { label: "K***7", betEtb: 450, mult: 63.40, roomIdx: 2 },
    { label: "E***2", betEtb: 250, mult: 84.90, roomIdx: 1 },
    { label: "B***6", betEtb: 320, mult: 79.12, roomIdx: 0 },
    { label: "Y***0", betEtb: 180, mult: 99.50, roomIdx: 2 },
    { label: "H***5", betEtb: 390, mult: 58.75, roomIdx: 1 },
    { label: "N***8", betEtb: 140, mult: 94.18, roomIdx: 0 },
    { label: "R***4", betEtb: 220, mult: 67.33, roomIdx: 1 },
    { label: "G***1", betEtb: 110, mult: 82.64, roomIdx: 2 },
    { label: "L***6", betEtb: 75, mult: 95.10, roomIdx: 0 },
    { label: "F***3", betEtb: 45, mult: 54.80, roomIdx: 0 },
  ];

  const mapped = presets.map((p, i) => {
    // Keep strictly within 30–500 ETB and 50.00x–100.00x across filter views
    const shiftedBet = Math.min(500, Math.max(30, p.betEtb - dailyOffset * ((i % 3) * 15)));
    const shiftedMult = Number(
      Math.min(100, Math.max(50, p.mult - (filter === "daily" ? (i % 4) * 1.1 : 0))).toFixed(2),
    );
    const betAmount = shiftedBet * 100;
    const payoutAmount = Math.floor((betAmount * Math.round(shiftedMult * 100)) / 100);
    return {
      id: `fake-top-${filter}-${i}`,
      playerLabel: p.label,
      mode: "real" as const,
      roomName: roomNames[(p.roomIdx + dailyOffset) % roomNames.length],
      betAmount,
      cashoutMultiplier: shiftedMult,
      payoutAmount,
      crashPoint: Number(Math.min(120, shiftedMult + 3.4).toFixed(2)),
      settledAt: new Date(Date.now() - (i + 1) * 18 * 60 * 1000).toISOString(),
    };
  });

  return mapped.sort((a, b) =>
    filter === "top_x"
      ? b.cashoutMultiplier - a.cashoutMultiplier || b.payoutAmount - a.payoutAmount
      : b.payoutAmount - a.payoutAmount || b.cashoutMultiplier - a.cashoutMultiplier,
  );
}

function makeDefaultSlot(amount = 2000): BetSlotState {
  return {
    amount,
    useAuto: true,
    autoCashout: "2.00",
    activeBetId: null,
    roundId: null,
    busy: false,
  };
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
  const [dualMode, setDualMode] = useState<boolean>(true);
  const [slot1, setSlot1] = useState<BetSlotState>(() => makeDefaultSlot(2000));
  const [slot2, setSlot2] = useState<BetSlotState>(() => makeDefaultSlot(1000));

  const [confetti, setConfetti] = useState(false);
  const [sfxOn, setSfxOn] = useState(true);
  const [musicOn, setMusicOn] = useState(() => gameAudio.isMusicEnabled());
  const [celebration, setCelebration] = useState<WinCelebrationState | null>(null);

  // Authoritative server-driven visual state
  const [displayMult, setDisplayMult] = useState<number>(1.0);
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [flyAwayBanner, setFlyAwayBanner] = useState<{
    roundId: string;
    templateId: string;
    crashPoint: number;
  } | null>(null);

  // Sidebar 3-tab drawer
  const [sidebarTab, setSidebarTab] = useState<"players" | "rounds" | "top">("players");
  const [topFilter, setTopFilter] = useState<"top_wins" | "top_x" | "daily">("top_wins");
  const [leaderboard, setLeaderboard] = useState<LeaderboardItem[]>([]);
  const [simPlayers, setSimPlayers] = useState<SimPlayer[]>([]);

  // Refs for 60/120 FPS Canvas loop & zero-trust state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<CrashCanvasWorld | null>(null);
  if (!worldRef.current) {
    worldRef.current = new CrashCanvasWorld();
  }

  const demoBalanceRef = useRef(demoBalance);
  demoBalanceRef.current = demoBalance;
  const selectedTplIdRef = useRef<string | null>(null);
  selectedTplIdRef.current = selectedTplId;
  const craftVariantRef = useRef<AircraftVariant>("ethiopian_airliner");

  const serverMultRef = useRef<number>(1.0);
  const displayMultRef = useRef<number>(1.0);
  const serverStatusRef = useRef<"betting" | "flying" | "crashed">("betting");
  const countdownMsRef = useRef<number>(0);
  const flyAwayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flyAwayBannerRef = useRef<typeof flyAwayBanner>(null);
  flyAwayBannerRef.current = flyAwayBanner;

  const myBetIdsRef = useRef<Set<string>>(new Set());
  const celebratedBetIdsRef = useRef<Set<string>>(new Set());
  const simPlayersRef = useRef<SimPlayer[]>([]);
  simPlayersRef.current = simPlayers;
  const simRoundIdRef = useRef<string | null>(null);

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
      const data = await apiFetch<{ config: CrashConfig; serverNow?: string; rooms: CrashRoom[] }>("/crash/rooms", {
        token,
      });
      setConfig(data.config);
      setRooms(data.rooms);
      setSelectedTplId((prev) => prev || data.rooms[0]?.template.id || null);
    } catch {
      /* ignore softly */
    }
  }, [token]);

  const loadLeaderboard = useCallback(async (filter: "top_wins" | "top_x" | "daily") => {
    try {
      const res = await apiFetch<{ filter: string; items: LeaderboardItem[] }>(
        `/crash/leaderboard?filter=${filter}`,
      );
      setLeaderboard(res.items);
    } catch {
      /* ignore softly */
    }
  }, []);

  useEffect(() => {
    loadRooms();
    void worldRef.current?.preloadSprites();
  }, [loadRooms]);

  useEffect(() => {
    if (sidebarTab === "top") {
      loadLeaderboard(topFilter);
    }
  }, [sidebarTab, topFilter, loadLeaderboard]);

  useEffect(() => {
    setMusicOn(gameAudio.isMusicEnabled());
    return gameAudio.subscribe(() => setMusicOn(gameAudio.isMusicEnabled()));
  }, []);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.template.id === selectedTplId) ?? rooms[0] ?? null,
    [rooms, selectedTplId],
  );

  // Map room tier to distinct 3D aircraft design (equal size across all rooms)
  const activeCraftVariant: AircraftVariant = useMemo(() => {
    if (!activeRoom) return "ethiopian_airliner";
    const name = activeRoom.template.name.toLowerCase();
    if (name.includes("vip") || activeRoom.template.minBet >= 15000) return "spaceship";
    if (name.includes("express") || activeRoom.template.minBet <= 1500) return "fighter_jet";
    return "ethiopian_airliner";
  }, [activeRoom]);
  craftVariantRef.current = activeCraftVariant;

  const displayedTopWins = useMemo(() => {
    const fakeWins = buildFakeTopWins(topFilter);
    const merged = [...leaderboard, ...fakeWins];
    return merged
      .sort((a, b) =>
        topFilter === "top_x"
          ? b.cashoutMultiplier - a.cashoutMultiplier || b.payoutAmount - a.payoutAmount
          : b.payoutAmount - a.payoutAmount || b.cashoutMultiplier - a.cashoutMultiplier,
      )
      .slice(0, 20);
  }, [leaderboard, topFilter]);

  // Sync simulated live feed per round ID
  useEffect(() => {
    if (!activeRoom) return;
    if (simRoundIdRef.current !== activeRoom.round.id) {
      simRoundIdRef.current = activeRoom.round.id;
      const feed = buildSimulatedFeed(
        activeRoom.round.id,
        activeRoom.template.minBet,
        activeRoom.template.maxBet,
        activeRoom.template.bettingWindowSec,
      );
      setSimPlayers(feed);
      simPlayersRef.current = feed;
      if (activeRoom.round.status === "betting" && !flyAwayBannerRef.current) {
        serverStatusRef.current = "betting";
        serverMultRef.current = 1.0;
        displayMultRef.current = 1.0;
        setDisplayMult(1.0);
        worldRef.current?.resetRound();
      }
    }
  }, [
    activeRoom?.round.id,
    activeRoom?.template.minBet,
    activeRoom?.template.maxBet,
    activeRoom?.template.bettingWindowSec,
    activeRoom?.round.status,
  ]);

  // Reset visual state cleanly when switching rooms
  useEffect(() => {
    if (flyAwayTimerRef.current) {
      clearTimeout(flyAwayTimerRef.current);
      flyAwayTimerRef.current = null;
    }
    setFlyAwayBanner(null);
    worldRef.current?.resetRound();
    if (activeRoom) {
      serverStatusRef.current = activeRoom.round.status;
      const m = activeRoom.round.status === "flying" ? activeRoom.round.currentMultiplier : 1.0;
      serverMultRef.current = m;
      displayMultRef.current = m;
      setDisplayMult(m);
      if (activeRoom.round.status === "betting") {
        const rem = Math.max(0, new Date(activeRoom.round.bettingEndsAt).getTime() - Date.now());
        countdownMsRef.current = rem;
        setCountdownSec(rem / 1000);
      }
    }
  }, [selectedTplId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clamp slot stakes when switching rooms
  useEffect(() => {
    if (!activeRoom) return;
    const clampStake = (v: number) =>
      Math.max(activeRoom.template.minBet, Math.min(activeRoom.template.maxBet, v));
    setSlot1((s) => ({ ...s, amount: clampStake(s.amount) }));
    setSlot2((s) => ({ ...s, amount: clampStake(s.amount) }));
  }, [activeRoom?.template.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Authoritative WebSocket Stream (Zero-Trust: strictly driven by server events)
  useEffect(() => {
    const socket = io("/crash", { transports: ["websocket", "polling"] });

    socket.on(
      "crash:countdown",
      (payload: { templateId: string; roundId: string; remainingMs: number }) => {
        if (payload.templateId !== selectedTplIdRef.current) return;
        countdownMsRef.current = payload.remainingMs;
        setCountdownSec(Math.max(0, payload.remainingMs / 1000));
      },
    );

    socket.on("crash:started", (payload: { templateId: string; roundId: string; startedAt: string }) => {
      if (payload.templateId === selectedTplIdRef.current) {
        if (flyAwayTimerRef.current) {
          clearTimeout(flyAwayTimerRef.current);
          flyAwayTimerRef.current = null;
        }
        setFlyAwayBanner(null);
        serverStatusRef.current = "flying";
        serverMultRef.current = 1.0;
        displayMultRef.current = 1.0;
        setDisplayMult(1.0);
        worldRef.current?.resetRound();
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

    socket.on(
      "crash:tick",
      (payload: { templateId: string; roundId: string; multiplier: number; multiplierBps: number }) => {
        if (payload.templateId === selectedTplIdRef.current) {
          serverStatusRef.current = "flying";
          serverMultRef.current = payload.multiplier;

          // Trigger simulated live-feed cashouts using the EXACT authoritative server multiplier
          const exactMult = Number(payload.multiplier.toFixed(2));
          let simChanged = false;
          let spawnedThisTick = 0;
          const updatedSim = simPlayersRef.current.map((sp) => {
            if (!sp.cashedOut && exactMult >= sp.targetMult) {
              simChanged = true;
              // Exact payout = betAmount * exactMult matching Players tab 1:1
              const payout = Math.floor((sp.betAmount * Math.round(exactMult * 100)) / 100);
              if (spawnedThisTick < 2) {
                spawnedThisTick++;
                worldRef.current?.spawnParachuteDrop(
                  sp.label,
                  `${(payout / 100).toFixed(2)} ETB`,
                  `${exactMult.toFixed(2)}x`,
                  false,
                );
              }
              return { ...sp, cashedOut: true, cashoutMult: exactMult, payoutAmount: payout };
            }
            return sp;
          });
          if (simChanged) {
            simPlayersRef.current = updatedSim;
            setSimPlayers(updatedSim);
          }
        }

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
      },
    );

    socket.on("crash:crashed", (payload: { templateId: string; roundId: string; crashPoint: number }) => {
      if (payload.templateId === selectedTplIdRef.current) {
        // Instant UI lock & fly-away zoom on exact frame server crashes
        serverStatusRef.current = "crashed";
        serverMultRef.current = payload.crashPoint;
        displayMultRef.current = payload.crashPoint;
        setDisplayMult(payload.crashPoint);
        gameAudio.stopJetEngine();
        gameAudio.playJetTakeoff(); // Fly-away whoosh (no explosion)
        worldRef.current?.triggerFlyAway();

        setFlyAwayBanner({
          roundId: payload.roundId,
          templateId: payload.templateId,
          crashPoint: payload.crashPoint,
        });

        // Clear any unsettled active slots on crash
        setSlot1((s) => (s.roundId === payload.roundId ? { ...s, activeBetId: null } : s));
        setSlot2((s) => (s.roundId === payload.roundId ? { ...s, activeBetId: null } : s));

        if (flyAwayTimerRef.current) clearTimeout(flyAwayTimerRef.current);
        flyAwayTimerRef.current = setTimeout(() => {
          setFlyAwayBanner(null);
          serverStatusRef.current = "betting";
          serverMultRef.current = 1.0;
          displayMultRef.current = 1.0;
          setDisplayMult(1.0);
          worldRef.current?.resetRound();
          flyAwayTimerRef.current = null;
        }, 2200);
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
        templateId?: string;
        playerLabel?: string;
        mode: "demo" | "real";
        cashoutMultiplier: number;
        payoutAmount: number;
        balanceAfter?: number;
      }) => {
        const isMyBet = myBetIdsRef.current.has(payload.betId);
        if (!payload.templateId || payload.templateId === selectedTplIdRef.current) {
          worldRef.current?.spawnParachuteDrop(
            isMyBet ? "YOU" : payload.playerLabel || "Player",
            `${(payload.payoutAmount / 100).toFixed(2)} ETB`,
            `${payload.cashoutMultiplier.toFixed(2)}x`,
            isMyBet,
          );
        }

        if (isMyBet) {
          gameAudio.playCashoutChing(payload.cashoutMultiplier);
          triggerCelebration(payload.betId, payload.cashoutMultiplier, payload.payoutAmount);
          if (payload.balanceAfter !== undefined) {
            onDemoBalanceUpdate(payload.balanceAfter);
          } else if (!token && payload.mode === "demo") {
            onDemoBalanceUpdate(demoBalanceRef.current + payload.payoutAmount);
          }
          setSlot1((s) => (s.activeBetId === payload.betId ? { ...s, activeBetId: null } : s));
          setSlot2((s) => (s.activeBetId === payload.betId ? { ...s, activeBetId: null } : s));
        }

        if (payload.mode === "real" && token) onWalletRefresh();
        loadRooms();
      },
    );

    socket.on("crash:bet_placed", () => loadRooms());
    socket.on("crash:round_created", () => loadRooms());

    return () => {
      socket.disconnect();
      if (flyAwayTimerRef.current) clearTimeout(flyAwayTimerRef.current);
      gameAudio.stopJetEngine();
    };
  }, [loadRooms, token, onDemoBalanceUpdate, onWalletRefresh, triggerCelebration]);

  // Delta-time normalized 60/120 FPS Canvas render loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const frame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      // Sync visual status strictly from server state
      const isFlyAway = Boolean(
        flyAwayBannerRef.current && flyAwayBannerRef.current.templateId === selectedTplIdRef.current,
      );
      const effectiveStatus: "betting" | "flying" | "crashed" = isFlyAway
        ? "crashed"
        : serverStatusRef.current;

      // Smoothly interpolate toward latest authoritative server multiplier (never exceeding serverMult)
      if (effectiveStatus === "flying") {
        const target = serverMultRef.current;
        const cur = displayMultRef.current;
        const next = cur + (target - cur) * Math.min(1, dt * 16);
        const clamped = Math.min(target, next);
        displayMultRef.current = clamped;
        setDisplayMult(clamped);
      } else if (effectiveStatus === "betting" && countdownMsRef.current > 0) {
        countdownMsRef.current = Math.max(0, countdownMsRef.current - dt * 1000);
        setCountdownSec(countdownMsRef.current / 1000);
      }

      const canvas = canvasRef.current;
      const world = worldRef.current;
      if (canvas && world) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(320, Math.round(rect.width * dpr));
        const targetH = Math.max(240, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          world.render(ctx, rect.width, rect.height, dt, {
            status: effectiveStatus,
            serverMult:
              effectiveStatus === "crashed"
                ? flyAwayBannerRef.current?.crashPoint ?? serverMultRef.current
                : serverMultRef.current,
            timeSec: ts / 1000,
            craftVariant: craftVariantRef.current,
          });
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Keep serverStatusRef aligned when rooms load (e.g. joining mid-flight)
  useEffect(() => {
    if (!activeRoom) return;
    if (flyAwayBanner && flyAwayBanner.templateId === activeRoom.template.id) return;
    serverStatusRef.current = activeRoom.round.status;
    if (activeRoom.round.status === "flying") {
      serverMultRef.current = Math.max(serverMultRef.current, activeRoom.round.currentMultiplier);
    } else if (activeRoom.round.status === "betting") {
      serverMultRef.current = 1.0;
      displayMultRef.current = 1.0;
      setDisplayMult(1.0);
    }
  }, [activeRoom, flyAwayBanner]);

  const visualStatus: "betting" | "flying" | "crashed" =
    flyAwayBanner && flyAwayBanner.templateId === activeRoom?.template.id
      ? "crashed"
      : activeRoom?.round.status ?? "betting";

  // Dynamic audio intensity & rocket thruster modulation tied strictly to server status/multiplier
  useEffect(() => {
    if (visualStatus === "flying") {
      gameAudio.setIntensity(displayMult >= 2.0 ? "climax" : "tension");
      if (sfxOn) {
        gameAudio.startJetEngine(displayMult);
        gameAudio.updateJetEngine(displayMult);
      } else {
        gameAudio.stopJetEngine();
      }
    } else {
      gameAudio.setIntensity("calm");
      gameAudio.stopJetEngine();
    }
  }, [visualStatus, displayMult, sfxOn]);

  // Combined live bets for Players sidebar & active counter badge (trickles in during countdown)
  const combinedBets = useMemo(() => {
    const real = activeRoom?.round.bets ?? [];
    const activeSim =
      visualStatus === "betting"
        ? simPlayers.filter((sp) => countdownSec <= sp.joinRemainSec)
        : simPlayers;
    const simMapped: CrashBetItem[] = activeSim.map((sp) => ({
      id: sp.id,
      isMine: false,
      playerLabel: sp.label,
      mode: "real",
      betAmount: sp.betAmount,
      autoCashout: null,
      cashoutMultiplier: sp.cashoutMult,
      payoutAmount: sp.payoutAmount,
      status: sp.cashedOut ? "cashed_out" : visualStatus === "crashed" ? "lost" : "active",
    }));
    const merged = [...real, ...simMapped];
    return merged.sort((a, b) => {
      if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
      if (a.status === "cashed_out" && b.status !== "cashed_out") return -1;
      if (b.status === "cashed_out" && a.status !== "cashed_out") return 1;
      if (a.status === "cashed_out" && b.status === "cashed_out") {
        return b.payoutAmount - a.payoutAmount;
      }
      return b.betAmount - a.betAmount;
    });
  }, [activeRoom?.round.bets, simPlayers, visualStatus, countdownSec]);

  const totalWageredSantim = useMemo(
    () => combinedBets.reduce((sum, b) => sum + b.betAmount, 0),
    [combinedBets],
  );

  // Also restore active bet slot IDs if page reloaded while authenticated
  useEffect(() => {
    if (!activeRoom) return;
    const mineActive = activeRoom.round.bets.filter((b) => b.isMine && b.status === "active");
    if (mineActive[0]) {
      myBetIdsRef.current.add(mineActive[0].id);
      setSlot1((s) =>
        s.activeBetId ? s : { ...s, activeBetId: mineActive[0].id, roundId: activeRoom.round.id },
      );
    }
    if (mineActive[1]) {
      myBetIdsRef.current.add(mineActive[1].id);
      setSlot2((s) =>
        s.activeBetId ? s : { ...s, activeBetId: mineActive[1].id, roundId: activeRoom.round.id },
      );
    }
  }, [activeRoom]);

  const handlePlaceBet = async (slotNum: 1 | 2) => {
    if (!activeRoom) return;
    const slot = slotNum === 1 ? slot1 : slot2;
    const setSlot = slotNum === 1 ? setSlot1 : setSlot2;

    if (mode === "real" && !token) {
      onRequireAuth();
      return;
    }
    if (mode === "demo" && !token && demoBalance < slot.amount) {
      onToast("Demo balance too low — sign in or reset demo credits", true);
      return;
    }
    setSlot((s) => ({ ...s, busy: true }));
    try {
      const parsedAuto = slot.useAuto ? Number(slot.autoCashout) : null;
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
          betAmount: slot.amount,
          autoCashout: parsedAuto && parsedAuto >= 1.01 ? parsedAuto : null,
          slot: slotNum,
        }),
      });
      gameAudio.playTileTap();
      if (mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance - slot.amount);
      } else {
        await onWalletRefresh();
      }
      myBetIdsRef.current.add(res.betId);
      setSlot((s) => ({ ...s, activeBetId: res.betId, roundId: res.roundId, busy: false }));
      await loadRooms();
      onToast(`Bet #${slotNum} locked (${formatEtb(slot.amount)})!`);
    } catch (e) {
      setSlot((s) => ({ ...s, busy: false }));
      onToast((e as Error).message, true);
    }
  };

  const handleCashout = async (slotNum: 1 | 2) => {
    // Instant client-side lock guard if already crashed/flew away
    if (visualStatus !== "flying") return;

    const slot = slotNum === 1 ? slot1 : slot2;
    const setSlot = slotNum === 1 ? setSlot1 : setSlot2;
    if (!slot.activeBetId || !slot.roundId) return;

    setSlot((s) => ({ ...s, busy: true }));
    try {
      // Zero-Trust: send ONLY betId + roundId; server computes exact multiplier & payout
      const res = await apiFetch<{
        cashoutMultiplier: number;
        payoutAmount: number;
        mode: "demo" | "real";
        balanceAfter?: number;
      }>("/crash/cashout", {
        method: "POST",
        token,
        body: JSON.stringify({
          betId: slot.activeBetId,
          roundId: slot.roundId,
        }),
      });
      gameAudio.playCashoutChing(res.cashoutMultiplier);
      triggerCelebration(slot.activeBetId, res.cashoutMultiplier, res.payoutAmount);
      setConfetti(true);
      setTimeout(() => setConfetti(false), 2600);
      if (res.mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance + res.payoutAmount);
      } else {
        await onWalletRefresh();
      }
      setSlot((s) => ({ ...s, activeBetId: null, busy: false }));
      await loadRooms();
      onToast(`Cashed out @ ${res.cashoutMultiplier.toFixed(2)}x! Won ${formatEtb(res.payoutAmount)}`);
    } catch (e) {
      setSlot((s) => ({ ...s, busy: false }));
      onToast((e as Error).message, true);
    }
  };

  const chipAmounts = useMemo(() => {
    if (!activeRoom) return [1000, 2000, 5000, 10000];
    const min = activeRoom.template.minBet;
    const max = activeRoom.template.maxBet;
    return [1000, 2000, 5000, 10000].filter((v) => v >= min && v <= max).length >= 3
      ? [1000, 2000, 5000, 10000].filter((v) => v >= min && v <= max)
      : [min, min * 2, min * 5, min * 10].filter((v) => v <= max);
  }, [activeRoom]);

  const clearCelebration = useCallback(() => setCelebration(null), []);

  const renderBetCard = (slotNum: 1 | 2, slot: BetSlotState, setSlot: React.Dispatch<React.SetStateAction<BetSlotState>>) => {
    const lockedOut = visualStatus === "crashed";
    const hasActiveBet = Boolean(slot.activeBetId);
    const activeBetObj = activeRoom?.round.bets.find((b) => b.id === slot.activeBetId) ?? null;
    const betAmt = activeBetObj?.betAmount ?? slot.amount;
    const canBetNow = activeRoom?.round.status === "betting" && !hasActiveBet && !slot.busy;
    const canCashoutNow = visualStatus === "flying" && hasActiveBet && !slot.busy && !lockedOut;
    const minEtb = activeRoom ? Math.ceil(activeRoom.template.minBet / 100) : 5;
    const maxEtb = activeRoom ? Math.floor(activeRoom.template.maxBet / 100) : 10000;

    return (
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl px-2.5 py-2 space-y-1.5 shadow-sm">
        {/* Row 1: Quick-Stake Chips List Placed BEFORE Manual Bet Input */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {chipAmounts.map((amt) => (
              <button
                key={amt}
                disabled={hasActiveBet}
                onClick={() => setSlot((s) => ({ ...s, amount: amt }))}
                className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono-num border transition ${
                  slot.amount === amt
                    ? "bg-[#F5B82E] text-slate-950 border-amber-400"
                    : "bg-slate-100 dark:bg-[#07090F] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/10"
                }`}
              >
                {(amt / 100).toFixed(0)}
              </button>
            ))}
            <button
              disabled={hasActiveBet || !activeRoom}
              onClick={() =>
                activeRoom &&
                setSlot((s) => ({
                  ...s,
                  amount: Math.max(activeRoom.template.minBet, Math.floor(s.amount / 2 / 100) * 100),
                }))
              }
              className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
            >
              1/2
            </button>
            <button
              disabled={hasActiveBet || !activeRoom}
              onClick={() =>
                activeRoom &&
                setSlot((s) => ({
                  ...s,
                  amount: Math.min(activeRoom.template.maxBet, s.amount * 2),
                }))
              }
              className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-slate-100 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300"
            >
              2x
            </button>
          </div>
          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
            {dualMode ? `Slot #${slotNum}` : mode.toUpperCase()}
          </span>
        </div>

        {/* Row 2: Compact Half-Width Manual Bet Input + Auto Cashout + Compact Action Button */}
        <div className="flex items-center gap-1 w-full min-w-0">
          {/* Compact Manual ETB Input (half previous width) */}
          <div className="flex items-center bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded-lg px-1.5 py-1 w-14 shrink-0">
            <input
              type="number"
              min={minEtb}
              max={maxEtb}
              step={1}
              disabled={hasActiveBet}
              value={Math.round(slot.amount / 100)}
              onChange={(e) => {
                const rawEtb = Number(e.target.value);
                if (!Number.isFinite(rawEtb)) return;
                const santim = Math.round(Math.max(1, rawEtb) * 100);
                setSlot((s) => ({
                  ...s,
                  amount: activeRoom
                    ? Math.min(activeRoom.template.maxBet, Math.max(activeRoom.template.minBet, santim))
                    : santim,
                }));
              }}
              aria-label={`Bet ${slotNum} stake in ETB`}
              className="w-full min-w-0 bg-transparent text-[11px] font-mono-num font-bold text-slate-900 dark:text-white focus:outline-none disabled:opacity-50"
            />
          </div>

          {/* Compact Auto Cashout */}
          <div className="flex items-center gap-0.5 bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded-lg px-1.5 py-1 shrink-0">
            <label className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={slot.useAuto}
                disabled={hasActiveBet}
                onChange={(e) => setSlot((s) => ({ ...s, useAuto: e.target.checked }))}
                className="accent-[#F5B82E]"
              />
              Auto
            </label>
            <input
              type="number"
              step="0.1"
              min="1.01"
              max="1000"
              disabled={!slot.useAuto || hasActiveBet}
              value={slot.autoCashout}
              onChange={(e) => setSlot((s) => ({ ...s, autoCashout: e.target.value }))}
              aria-label={`Bet ${slotNum} auto cashout multiplier`}
              className="w-10 min-w-0 bg-transparent text-[11px] font-mono-num font-bold text-slate-900 dark:text-white focus:outline-none disabled:opacity-40 text-right"
            />
            <span className="text-[10px] font-bold text-slate-400">x</span>
          </div>

          {/* Compact Primary CTA (tight horizontal padding so all inputs stay intact inside card) */}
          <div className="flex-1 min-w-0">
            {lockedOut && hasActiveBet ? (
              <button
                disabled
                className="w-full py-1.5 px-2 rounded-lg bg-slate-800/80 border border-rose-500/40 text-rose-400 font-black text-[11px] cursor-not-allowed flex items-center justify-center gap-1 opacity-80 whitespace-nowrap truncate"
              >
                <Lock className="w-3 h-3 shrink-0" />
                LOCKED
              </button>
            ) : hasActiveBet && visualStatus === "flying" ? (
              <button
                disabled={!canCashoutNow}
                onClick={() => handleCashout(slotNum)}
                className="w-full py-1.5 px-2 rounded-lg bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-[11px] shadow-[0_0_16px_rgba(16,185,129,0.45)] transition flex items-center justify-center gap-1 active:scale-[0.98] whitespace-nowrap truncate"
              >
                <Coins className="w-3 h-3 shrink-0" />
                CASH {formatEtb(Math.floor((betAmt * Math.round(displayMult * 10000)) / 10000))}
              </button>
            ) : hasActiveBet && activeRoom?.round.status === "betting" ? (
              <div className="w-full py-1.5 px-2 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-400 font-bold text-[11px] text-center whitespace-nowrap truncate">
                Locked ({formatEtb(betAmt)})
              </div>
            ) : (
              <button
                disabled={!canBetNow}
                onClick={() => handlePlaceBet(slotNum)}
                className="w-full py-1.5 px-2 rounded-lg bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-black text-[11px] shadow-sm transition flex items-center justify-center gap-1 active:scale-[0.98] whitespace-nowrap truncate"
              >
                {lockedOut ? <Lock className="w-3 h-3 shrink-0" /> : <Zap className="w-3 h-3 shrink-0" />}
                {activeRoom?.round.status === "betting"
                  ? `BET ${(slot.amount / 100).toFixed(0)} ETB`
                  : lockedOut
                    ? "FLEW AWAY"
                    : "IN FLIGHT"}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <ConfettiCannon active={confetti} />
      <WinCelebrationOverlay celebration={celebration} onDone={clearCelebration} />

      {/* Compact 3-Zone Header: Left Rooms | Center Large Addis Jet Brand | Right Icon-Only Controls */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl px-2.5 py-2 grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] items-center gap-2 shadow-sm">
        {/* Left: Unique-Shaped Room Selector Pills with Plane Icon + Title Above Range */}
        <div className="flex flex-wrap items-center justify-center lg:justify-start gap-1.5 min-w-0">
          {rooms.map((r, idx) => {
            const isSelected = activeRoom?.template.id === r.template.id;
            const iconColor = isSelected
              ? "text-slate-950"
              : idx === 0
                ? "text-sky-400"
                : idx === 2
                  ? "text-purple-400"
                  : "text-[#F5B82E]";
            return (
              <button
                key={r.template.id}
                onClick={() => setSelectedTplId(r.template.id)}
                className={`px-2.5 py-1 rounded-tl-2xl rounded-br-2xl rounded-tr-md rounded-bl-md border transition flex items-center gap-1.5 text-left ${
                  isSelected
                    ? "bg-gradient-to-r from-[#F5B82E] to-amber-300 border-amber-200 text-slate-950 shadow-[0_2px_12px_rgba(245,184,46,0.35)]"
                    : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-amber-400/60"
                }`}
              >
                <Plane className={`w-3.5 h-3.5 shrink-0 ${iconColor}`} />
                <div className="leading-tight">
                  <div className="text-[10px] font-black tracking-tight whitespace-nowrap">
                    {r.template.name.replace(/\s*Jet$/i, "")}
                  </div>
                  <div
                    className={`text-[9px] font-mono-num font-bold ${
                      isSelected ? "text-slate-900/80" : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {(r.template.minBet / 100).toFixed(0)}–{(r.template.maxBet / 100).toFixed(0)} ETB
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Center: Larger Game Name & Plane Icon */}
        <div className="flex items-center justify-center gap-2 px-2">
          <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#F5B82E]/25 to-amber-500/10 border border-[#F5B82E]/45 flex items-center justify-center shadow-inner">
            <Plane className="w-5 h-5 text-[#F5B82E]" />
          </span>
          <span className="text-base sm:text-lg font-black uppercase tracking-widest text-slate-900 dark:text-white whitespace-nowrap">
            Addis <span className="text-[#F5B82E]">Jet</span>
          </span>
        </div>

        {/* Right: Compact Icon-Only Controls (Dual Bet, SFX, Music, Demo/Real) */}
        <div className="flex items-center justify-center lg:justify-end gap-1.5">
          <button
            onClick={() => setDualMode((v) => !v)}
            title={dualMode ? "Dual Bet ON (Click for Single)" : "Dual Bet OFF (Click for Dual)"}
            aria-label={dualMode ? "Disable Dual Bet" : "Enable Dual Bet"}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition ${
              dualMode
                ? "bg-violet-500/20 border-violet-400/60 text-violet-300 shadow-sm"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-white"
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              const next = !sfxOn;
              setSfxOn(next);
              gameAudio.setSfxEnabled(next);
            }}
            title={sfxOn ? "SFX On" : "SFX Muted"}
            aria-label={sfxOn ? "Mute SFX" : "Unmute SFX"}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition ${
              sfxOn
                ? "bg-amber-500/15 border-amber-400/50 text-amber-400"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-400"
            }`}
          >
            {sfxOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setMusicOn(gameAudio.toggleMusic())}
            title={musicOn ? "Music On" : "Music Muted"}
            aria-label={musicOn ? "Mute Music" : "Unmute Music"}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition ${
              musicOn
                ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-400"
                : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-400"
            }`}
          >
            <Music className="w-4 h-4" />
          </button>

          <div className="flex items-center bg-slate-100 dark:bg-[#07090F] p-0.5 rounded-lg border border-slate-200 dark:border-white/10 gap-0.5">
            <button
              onClick={() => setMode("demo")}
              title={`Demo Mode (${formatEtb(demoBalance)})`}
              aria-label={`Demo Mode (${formatEtb(demoBalance)})`}
              className={`w-8 h-7 rounded-md flex items-center justify-center transition ${
                mode === "demo"
                  ? "bg-[#F5B82E] text-slate-950 shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-white"
              }`}
            >
              <Gamepad2 className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                if (!token) onRequireAuth();
                else setMode("real");
              }}
              title={`Real Wallet (${formatEtb(walletSpendable)})`}
              aria-label={`Real Wallet (${formatEtb(walletSpendable)})`}
              className={`w-8 h-7 rounded-md flex items-center justify-center transition ${
                mode === "real"
                  ? "bg-emerald-500 text-slate-950 shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-white"
              }`}
            >
              <Wallet className="w-4 h-4" />
            </button>
            <span className="px-1.5 text-[10px] font-mono-num font-black text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {formatEtb(mode === "demo" ? demoBalance : walletSpendable)}
            </span>
          </div>
        </div>
      </div>

      {activeRoom && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_272px] xl:grid-cols-[minmax(0,1fr)_292px] gap-2.5">
          {/* Expanded Gameplay Window + Betting Panel(s) */}
          <div className="min-w-0 space-y-2.5">
            <div
              className={`relative rounded-xl border-2 ${
                visualStatus === "crashed" ? "border-rose-500/70" : "border-amber-500/40"
              } overflow-hidden h-[370px] sm:h-[440px] lg:h-[470px] flex flex-col justify-between shadow-2xl bg-[#070B14]`}
            >
              {/* 60/120 FPS Delta-Time Multi-Stage Canvas */}
              <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />

              {/* Top Overlay: Color-Coded History Pill Bar */}
              <div className="relative z-20 flex items-center justify-between gap-2 px-3 pt-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {activeRoom.history.slice(0, 14).map((h) => (
                    <span
                      key={h.id}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num font-black shrink-0 border backdrop-blur-sm ${
                        h.crashPoint >= 10
                          ? "bg-amber-500/35 border-amber-300/80 text-amber-200"
                          : h.crashPoint >= 2
                            ? "bg-emerald-500/30 border-emerald-400/70 text-emerald-200"
                            : "bg-indigo-500/30 border-purple-400/60 text-purple-200"
                      }`}
                    >
                      {h.crashPoint.toFixed(2)}x
                    </span>
                  ))}
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded bg-slate-950/65 border border-white/10 text-[10px] font-bold text-slate-300">
                  {displayMult > 5.0
                    ? "Deep Space"
                    : displayMult > 3.0
                      ? "Cloud Layer"
                      : "Runway Ascent"}
                </span>
              </div>

              {/* Unobstructed HUD: Upper Sky during Runway Countdown, Lower Zone during Flight */}
              <div
                className={`relative z-20 flex-1 flex flex-col items-center pointer-events-none ${
                  visualStatus === "betting"
                    ? "justify-start pt-5 sm:pt-7"
                    : "justify-end pb-4 sm:pb-6"
                }`}
              >
                {visualStatus === "betting" ? (
                  <div className="text-center space-y-1 bg-slate-950/75 px-5 py-2.5 rounded-xl border border-amber-400/45 backdrop-blur-md shadow-2xl">
                    <div className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                      TAKEOFF IN {countdownSec.toFixed(1)}s
                    </div>
                    <div className="w-40 h-1.5 bg-white/15 rounded-full overflow-hidden mx-auto">
                      <div
                        className="h-full bg-gradient-to-r from-[#F5B82E] to-emerald-400 transition-all duration-75"
                        style={{
                          width: `${Math.min(100, (countdownSec / activeRoom.template.bettingWindowSec) * 100)}%`,
                        }}
                      />
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-[10px] font-mono-num font-bold text-slate-300">
                      <Users className="w-3 h-3 text-[#F5B82E]" />
                      {combinedBets.length} Active Bets • {formatEtb(totalWageredSantim)}
                    </div>
                  </div>
                ) : visualStatus === "crashed" ? (
                  <div className="text-center space-y-1 bg-slate-950/65 px-6 py-2 rounded-2xl border border-rose-500/50 backdrop-blur-sm">
                    <div className="text-xs sm:text-sm font-black uppercase tracking-widest text-rose-400">
                      Flew Away!
                    </div>
                    <div className="text-4xl sm:text-5xl font-black font-mono-num tracking-tight text-rose-500 drop-shadow-[0_6px_20px_rgba(0,0,0,0.95)]">
                      {(flyAwayBanner?.crashPoint ?? displayMult).toFixed(2)}x
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-[10px] font-mono-num font-bold text-slate-300">
                      <Users className="w-3 h-3 text-rose-400" />
                      {combinedBets.filter((b) => b.status === "cashed_out").length} Winners • {combinedBets.length} Bets
                    </div>
                  </div>
                ) : (
                  <div className="text-center space-y-1">
                    <div className="text-4xl sm:text-5xl font-black font-mono-num tracking-tight text-white drop-shadow-[0_6px_22px_rgba(0,0,0,0.95)]">
                      {displayMult.toFixed(2)}x
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-slate-950/70 border border-white/15 text-[10px] font-mono-num font-bold text-slate-200 backdrop-blur-sm">
                      <Users className="w-3 h-3 text-emerald-400" />
                      {combinedBets.length} Active Bets • {formatEtb(totalWageredSantim)}
                    </div>
                  </div>
                )}
              </div>

              {/* Provably Fair Hash Footer */}
              <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-950/75 backdrop-blur-sm border-t border-white/10 text-[10px] text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  Provably Fair Hash: <code className="font-mono">{activeRoom.round.serverSeedHash.slice(0, 16)}…</code>
                </span>
                <span>
                  RTP {((config?.targetRtpBps ?? 9600) / 100).toFixed(1)}% · Max {activeRoom.template.maxMultiplier}x
                </span>
              </div>
            </div>

            {/* Single or Dual Independent Bet Control Panels */}
            <div className={`grid gap-2.5 ${dualMode ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
              {renderBetCard(1, slot1, setSlot1)}
              {dualMode && renderBetCard(2, slot2, setSlot2)}
            </div>
          </div>

          {/* Narrowed Right Sidebar: 3-Tab Drawer (Players | Rounds | Top) */}
          <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-xl p-2.5 space-y-2 shadow-sm flex flex-col min-w-0">
            {/* Drawer Tabs */}
            <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-[#07090F] p-1 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] font-bold">
              <button
                onClick={() => setSidebarTab("players")}
                className={`py-1.5 rounded flex items-center justify-center gap-1 transition ${
                  sidebarTab === "players"
                    ? "bg-[#F5B82E] text-slate-950 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-white"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Players
              </button>
              <button
                onClick={() => setSidebarTab("rounds")}
                className={`py-1.5 rounded flex items-center justify-center gap-1 transition ${
                  sidebarTab === "rounds"
                    ? "bg-[#F5B82E] text-slate-950 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-white"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Rounds
              </button>
              <button
                onClick={() => setSidebarTab("top")}
                className={`py-1.5 rounded flex items-center justify-center gap-1 transition ${
                  sidebarTab === "top"
                    ? "bg-[#F5B82E] text-slate-950 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-white"
                }`}
              >
                <Trophy className="w-3.5 h-3.5" />
                Top
              </button>
            </div>

            {sidebarTab === "players" && (
              <>
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 px-1">
                  <span>{combinedBets.length} Active Bets</span>
                  <span className="font-mono-num text-[#F5B82E]">{formatEtb(totalWageredSantim)}</span>
                </div>
                <div className="flex-1 max-h-[470px] overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 text-[11px]">
                  {combinedBets.map((b, idx) => (
                    <div
                      key={b.id}
                      className={`py-2 px-1.5 flex items-center justify-between gap-2 ${
                        b.isMine
                          ? "bg-amber-500/10 rounded"
                          : b.status === "cashed_out"
                            ? "bg-emerald-500/5"
                            : ""
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                            b.isMine
                              ? "bg-[#F5B82E] text-slate-950"
                              : AVATAR_COLORS[idx % AVATAR_COLORS.length]
                          }`}
                        >
                          {(b.isMine ? "Y" : b.playerLabel[0] || "P").toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate">
                            {b.isMine ? "You" : b.playerLabel}
                          </div>
                          <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                            {formatEtb(b.betAmount)}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono-num">
                        {b.status === "cashed_out" && b.cashoutMultiplier ? (
                          <div className="space-y-0.5">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-400 font-black text-[10px]">
                              {b.cashoutMultiplier.toFixed(2)}x
                            </span>
                            <div className="text-emerald-400 font-bold text-[10px]">
                              +{formatEtb(b.payoutAmount)}
                            </div>
                          </div>
                        ) : b.status === "lost" ? (
                          <span className="text-rose-400 font-bold text-[10px]">Flew Away</span>
                        ) : (
                          <span className="text-slate-400 text-[10px]">In flight</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {sidebarTab === "rounds" && (
              <div className="flex-1 max-h-[410px] overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 text-[11px]">
                {activeRoom.history.length === 0 ? (
                  <div className="py-10 text-center text-slate-400">No settled rounds yet</div>
                ) : (
                  activeRoom.history.map((h) => (
                    <div key={h.id} className="py-2 px-1 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono text-[10px] text-slate-400">
                          Hash {h.serverSeedHash.slice(0, 10)}…
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {h.crashedAt ? new Date(h.crashedAt).toLocaleTimeString() : "Settled"}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full font-mono-num font-black text-[11px] border ${
                          h.crashPoint >= 10
                            ? "bg-amber-500/25 border-amber-400/60 text-amber-300"
                            : h.crashPoint >= 2
                              ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-400"
                              : "bg-indigo-500/20 border-purple-400/50 text-purple-300"
                        }`}
                      >
                        {h.crashPoint.toFixed(2)}x
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {sidebarTab === "top" && (
              <div className="space-y-2 flex-1 flex flex-col">
                <div className="grid grid-cols-3 gap-1 text-[10px] font-bold">
                  {(
                    [
                      { id: "top_wins", label: "Top Wins" },
                      { id: "top_x", label: "Top X" },
                      { id: "daily", label: "Daily" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setTopFilter(f.id)}
                      className={`py-1 rounded border transition ${
                        topFilter === f.id
                          ? "bg-amber-500/20 border-amber-400/60 text-amber-300"
                          : "bg-slate-50 dark:bg-[#07090F] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 max-h-[370px] overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 text-[11px]">
                  {displayedTopWins.map((item, idx) => (
                    <div key={item.id} className="py-2 px-1 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-amber-500/20 text-[#F5B82E] font-black text-[10px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate">
                            {item.playerLabel}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            Bet {formatEtb(item.betAmount)} · {item.roomName}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-black text-[10px]">
                          {item.cashoutMultiplier.toFixed(2)}x
                        </span>
                        <div className="font-bold text-[#F5B82E] text-[10px]">
                          {formatEtb(item.payoutAmount)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
