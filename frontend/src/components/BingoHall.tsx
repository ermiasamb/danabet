"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import {
  Sparkles,
  Users,
  Trophy,
  ShieldCheck,
  Ticket,
  Clock,
  Copy,
  Check,
  Volume2,
  VolumeX,
  Shuffle,
  Eye,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  Grid3X3,
  Zap,
  X,
  ArrowRight,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, t, formatEtb } from "@/lib/i18n";
import { bingoAudio, numberToAmharicText, VoiceLangMode } from "@/lib/bingoAudio";
import { gameAudio } from "@/lib/gameAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";

interface BingoCard {
  id: string;
  roundId: string;
  cardNumber: number | null;
  numbers: (number | null)[][];
  isWinner: boolean;
  winningStage?: string | null;
  wonAmount?: number;
  createdAt?: string;
}

interface ActiveCardItem extends BingoCard {
  roundStatus: string;
  roundPool: number;
  templateName: string;
  stake: number;
}

interface BingoRound {
  id: string;
  templateId: string;
  templateName: string;
  status: string;
  settings: {
    ticketPrice: number;
    houseBps: number;
    minPlayers: number;
    maxCardsPerPlayer: number;
    stages: { name: string; bps: number }[];
  };
  serverSeedHash: string;
  drawnNumbers: number[];
  currentBall: number | null;
  pool: number;
  playerCount: number;
  startsAt: string | null;
  totalSlots: number;
  cardsSold: number;
  takenCardNumbers: number[];
  myCards: BingoCard[];
}

interface WinCelebration {
  cardId: string;
  cardNumber: number | null;
  stage: string;
  rewardEtb: number;
  roomName: string;
}

type MobileTab = "cartela" | "cards" | "board";

const BINGO_ROWS = [
  {
    letter: "B",
    min: 1,
    max: 15,
    hdr: "bg-sky-600 text-white",
    cellOn: "bg-sky-500 text-white",
    ring: "ring-sky-400/50",
    ballGrad: "from-sky-400 to-blue-600",
  },
  {
    letter: "I",
    min: 16,
    max: 30,
    hdr: "bg-rose-600 text-white",
    cellOn: "bg-rose-500 text-white",
    ring: "ring-rose-400/50",
    ballGrad: "from-rose-400 to-red-600",
  },
  {
    letter: "N",
    min: 31,
    max: 45,
    hdr: "bg-fuchsia-600 text-white",
    cellOn: "bg-fuchsia-500 text-white",
    ring: "ring-fuchsia-400/50",
    ballGrad: "from-fuchsia-400 to-purple-600",
  },
  {
    letter: "G",
    min: 46,
    max: 60,
    hdr: "bg-emerald-600 text-white",
    cellOn: "bg-emerald-500 text-white",
    ring: "ring-emerald-400/50",
    ballGrad: "from-emerald-400 to-emerald-600",
  },
  {
    letter: "O",
    min: 61,
    max: 75,
    hdr: "bg-amber-500 text-slate-950",
    cellOn: "bg-amber-400 text-slate-950",
    ring: "ring-amber-400/50",
    ballGrad: "from-amber-300 to-amber-600",
  },
];

function ballMeta(n: number) {
  if (n <= 15) return BINGO_ROWS[0];
  if (n <= 30) return BINGO_ROWS[1];
  if (n <= 45) return BINGO_ROWS[2];
  if (n <= 60) return BINGO_ROWS[3];
  return BINGO_ROWS[4];
}

function cardContainsBall(numbers: (number | null)[][], ball: number) {
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (numbers[r][c] === ball) return true;
    }
  }
  return false;
}

function analyzeCard(numbers: (number | null)[][], drawnSet: Set<number>) {
  const isMarked = (v: number | null) => v === null || drawnSet.has(v);
  let matchedCount = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const val = numbers[r][c];
      if (val !== null && drawnSet.has(val)) matchedCount++;
    }
  }

  const lines: Array<Array<[number, number]>> = [];
  for (let r = 0; r < 5; r++) lines.push([0, 1, 2, 3, 4].map((c) => [r, c]));
  for (let c = 0; c < 5; c++) lines.push([0, 1, 2, 3, 4].map((r) => [r, c]));
  lines.push([0, 1, 2, 3, 4].map((i) => [i, i]));
  lines.push([0, 1, 2, 3, 4].map((i) => [i, 4 - i]));

  let bestLineHit = 0;
  let hasLineWin = false;
  const nearWinCells = new Set<string>();

  for (const line of lines) {
    const missing: Array<[number, number]> = [];
    for (const [r, c] of line) {
      if (!isMarked(numbers[r][c])) missing.push([r, c]);
    }
    const hits = 5 - missing.length;
    if (hits > bestLineHit) bestLineHit = hits;
    if (missing.length === 0) hasLineWin = true;
    if (missing.length === 1) {
      nearWinCells.add(`${missing[0][0]}-${missing[0][1]}`);
    }
  }

  return {
    matchedCount,
    bestLineHit,
    oneToGoLine: !hasLineWin && nearWinCells.size > 0,
    oneToGoFull: matchedCount === 23,
    nearWinCells,
  };
}

function PatternMiniIcon({ type }: { type: string }) {
  const lit = (r: number, c: number) => {
    if (type === "FULL_HOUSE") return true;
    if (type === "LINE") return r === 2 || c === 2;
    return r === c || r + c === 4;
  };
  return (
    <div className="grid grid-cols-5 gap-[1px] p-0.5 rounded bg-slate-200 dark:bg-[#07090F] border border-slate-300 dark:border-white/10">
      {Array.from({ length: 25 }, (_, i) => {
        const r = Math.floor(i / 5);
        const c = i % 5;
        return (
          <span
            key={i}
            className={`w-1 h-1 rounded-[1px] ${lit(r, c) ? "bg-amber-500 dark:bg-[#F5B82E]" : "bg-slate-400/40 dark:bg-slate-700"}`}
          />
        );
      })}
    </div>
  );
}

function useCountdown(iso: string | null) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const update = () => {
      if (!iso) return setSec(0);
      setSec(Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 1000)));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [iso]);
  return sec;
}

export function BingoHall({
  locale,
  token,
  onBalanceChange,
  onRequireAuth,
  onToast,
}: {
  locale: Locale;
  token: string | null;
  onBalanceChange: () => void;
  onRequireAuth: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [rounds, setRounds] = useState<BingoRound[]>([]);
  const [activeCards, setActiveCards] = useState<ActiveCardItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSlots, setSelectedSlots] = useState<number[]>([]);
  const [previewCard, setPreviewCard] = useState<{ cardNumber: number; taken: boolean; numbers: (number | null)[][] } | null>(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [buying, setBuying] = useState(false);
  const [voiceMode, setVoiceMode] = useState<VoiceLangMode>("both");
  const [copiedHash, setCopiedHash] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("cartela");
  const [expandRoomsGrid, setExpandRoomsGrid] = useState(false);
  const [showOtherRooms, setShowOtherRooms] = useState(false);
  const [compactCardsOnMobile, setCompactCardsOnMobile] = useState(true);
  const [lastBallFeedback, setLastBallFeedback] = useState<"hit" | "miss" | null>(null);
  const [confettiActive, setConfettiActive] = useState(false);
  const [winCelebration, setWinCelebration] = useState<WinCelebration | null>(null);

  const roundsRef = useRef<BingoRound[]>([]);
  const voiceModeRef = useRef<VoiceLangMode>("both");
  const celebratedCardsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const celebrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevStatusRef = useRef<string | null>(null);
  const lastPingSecRef = useRef<number | null>(null);
  const lastProcessedRoundRef = useRef<string | null>(null);
  const lastProcessedCountRef = useRef<number>(0);

  useEffect(() => {
    roundsRef.current = rounds;
  }, [rounds]);

  useEffect(() => {
    voiceModeRef.current = voiceMode;
  }, [voiceMode]);

  useEffect(() => {
    const unlockOnce = () => bingoAudio.unlock();
    window.addEventListener("pointerdown", unlockOnce, { passive: true });
    return () => window.removeEventListener("pointerdown", unlockOnce);
  }, []);

  const dismissCelebration = useCallback(() => {
    if (celebrationTimerRef.current) {
      clearTimeout(celebrationTimerRef.current);
      celebrationTimerRef.current = null;
    }
    setConfettiActive(false);
    setWinCelebration(null);
  }, []);

  const triggerWinCelebration = useCallback(
    (info: WinCelebration) => {
      if (celebratedCardsRef.current.has(info.cardId)) return;
      celebratedCardsRef.current.add(info.cardId);
      setConfettiActive(true);
      setWinCelebration(info);
      if (voiceModeRef.current !== "off") {
        bingoAudio.playWinFanfare();
      }
      if (celebrationTimerRef.current) clearTimeout(celebrationTimerRef.current);
      celebrationTimerRef.current = setTimeout(() => {
        setConfettiActive(false);
        setWinCelebration(null);
        celebrationTimerRef.current = null;
      }, 5000);
    },
    [],
  );

  // Deduplicate room cards per template: keep drawing/settled (if user is in it or active) ahead of fresh empty lobby
  const displayRounds = useMemo(() => {
    const byTemplate = new Map<string, BingoRound>();
    const rank = (r: BingoRound) => {
      let score = 0;
      if (r.id === selectedId) score += 100;
      if (r.myCards.length > 0) score += 50;
      if (r.status === "drawing") score += 20;
      else if (r.status === "settled") score += 15;
      else if (r.status === "lobby") score += 10;
      return score;
    };
    for (const r of rounds) {
      const existing = byTemplate.get(r.templateId);
      if (!existing || rank(r) > rank(existing)) {
        byTemplate.set(r.templateId, r);
      }
    }
    return Array.from(byTemplate.values()).sort((a, b) => a.settings.ticketPrice - b.settings.ticketPrice);
  }, [rounds, selectedId]);

  const loadRooms = useCallback(async () => {
    try {
      const res = await apiFetch<{ rounds: BingoRound[]; activeCards?: ActiveCardItem[] }>("/bingo/rooms", { token });
      setRounds(res.rounds);
      setActiveCards(res.activeCards ?? []);

      setSelectedId((prev) => {
        if (prev && res.rounds.some((r) => r.id === prev)) return prev;
        // If previously watched round just left the 12s settled window, smoothly jump to the next round for the same template
        const prevObj = roundsRef.current.find((r) => r.id === prev);
        if (prevObj) {
          const nextSameTpl = res.rounds.find((r) => r.templateId === prevObj.templateId);
          if (nextSameTpl) return nextSameTpl.id;
        }
        return res.rounds[0]?.id ?? null;
      });

      // On first mount, silently mark existing settled winners so page load never triggers old celebrations
      if (!initializedRef.current) {
        initializedRef.current = true;
        for (const c of res.activeCards ?? []) {
          if (c.isWinner) celebratedCardsRef.current.add(c.id);
        }
        return;
      }

      // After initial load, celebrate only newly-settled winning cards that haven't been celebrated yet
      for (const c of res.activeCards ?? []) {
        if (c.isWinner && (c.wonAmount ?? 0) > 0 && !celebratedCardsRef.current.has(c.id)) {
          triggerWinCelebration({
            cardId: c.id,
            cardNumber: c.cardNumber,
            stage: c.winningStage || "BINGO",
            rewardEtb: c.wonAmount ?? 0,
            roomName: c.templateName,
          });
          break;
        }
      }
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, onToast, triggerWinCelebration]);

  const activeRound = useMemo(() => rounds.find((r) => r.id === selectedId) ?? displayRounds[0] ?? null, [rounds, displayRounds, selectedId]);

  useEffect(() => {
    if (activeRound?.status === "drawing") {
      gameAudio.setIntensity("climax");
    } else if ((activeRound?.myCards?.length ?? 0) > 0) {
      gameAudio.setIntensity("tension");
    } else {
      gameAudio.setIntensity("calm");
    }
  }, [activeRound?.status, activeRound?.myCards?.length]);
  const countdown = useCountdown(activeRound?.status === "lobby" ? activeRound.startsAt : null);

  // Dynamic fast polling (1.2s when drawing or about to start; 3.5s in calm lobby)
  const needsFastPoll = useMemo(
    () => rounds.some((r) => r.status === "drawing") || (activeRound?.status === "lobby" && countdown > 0 && countdown <= 4),
    [rounds, activeRound?.status, countdown],
  );

  useEffect(() => {
    loadRooms();
    const timer = setInterval(loadRooms, needsFastPoll ? 1200 : 3500);
    return () => clearInterval(timer);
  }, [loadRooms, needsFastPoll]);

  useEffect(() => {
    setSelectedSlots([]);
    setPreviewCard(null);
    setShowPreviewModal(false);
    setLastBallFeedback(null);
    prevStatusRef.current = null;
    lastPingSecRef.current = null;
  }, [selectedId]);

  // Countdown ping in final 3s + Draw Start Ping when round transitions lobby -> drawing
  useEffect(() => {
    if (!activeRound) return;
    if (activeRound.status === "lobby" && countdown > 0 && countdown <= 3 && lastPingSecRef.current !== countdown) {
      lastPingSecRef.current = countdown;
      if (voiceMode !== "off") {
        bingoAudio.playCountdownPing(countdown === 1);
      }
    }
    if (prevStatusRef.current === "lobby" && activeRound.status === "drawing") {
      if (voiceMode !== "off") {
        bingoAudio.playDrawStartPing();
      }
    }
    prevStatusRef.current = activeRound.status;
  }, [activeRound, countdown, voiceMode]);

  // Unified Ball Announcer + Hit/Miss Sound (triggers identically from WebSocket OR 1.2s polling!)
  useEffect(() => {
    if (!activeRound) return;
    const count = activeRound.drawnNumbers.length;

    // When switching to a different round, seed baseline count so old balls aren't re-announced
    if (lastProcessedRoundRef.current !== activeRound.id) {
      lastProcessedRoundRef.current = activeRound.id;
      lastProcessedCountRef.current = count;
      return;
    }

    if (count > lastProcessedCountRef.current) {
      const latestBall = activeRound.drawnNumbers[count - 1];
      const wasFirstBall = lastProcessedCountRef.current === 0;
      lastProcessedCountRef.current = count;

      const mode = voiceModeRef.current;
      const myCards = activeRound.myCards;
      const drawnSetNow = new Set(activeRound.drawnNumbers);

      if (wasFirstBall && mode !== "off") {
        bingoAudio.playDrawStartPing();
      }

      if (myCards.length > 0) {
        const hit = myCards.some((c) => cardContainsBall(c.numbers, latestBall));
        const nearWin = myCards.some((c) => {
          const st = analyzeCard(c.numbers, drawnSetNow);
          return !c.isWinner && (st.oneToGoLine || st.oneToGoFull);
        });
        setLastBallFeedback(hit ? "hit" : "miss");
        if (mode !== "off") {
          if (hit) bingoAudio.playHitSound(nearWin);
          else bingoAudio.playMissSound();
        }
      } else {
        setLastBallFeedback(null);
        if (mode !== "off") {
          bingoAudio.playBallPop();
        }
      }

      const m = ballMeta(latestBall);
      bingoAudio.announceBall(m.letter, latestBall, mode);
    }
  }, [activeRound]);

  // Auto-switch mobile tab when round enters drawing/settled so player immediately sees cards & winning grid
  useEffect(() => {
    if (!activeRound) return;
    if ((activeRound.status === "drawing" || activeRound.status === "settled") && mobileTab === "cartela") {
      setMobileTab(activeRound.myCards.length > 0 ? "cards" : "board");
    } else if (activeRound.status === "lobby" && mobileTab === "board") {
      setMobileTab("cartela");
    }
  }, [activeRound?.id, activeRound?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time Socket.IO listener (updates state instantly; unified effect above handles audio/voice!)
  useEffect(() => {
    const wsUrl = typeof window !== "undefined" && window.APP_CONFIG?.WS_URL ? window.APP_CONFIG.WS_URL : "";
    const socket: Socket = io(`${wsUrl}/bingo`, { transports: ["polling", "websocket"] });
    if (selectedId) socket.emit("join:round", selectedId);

    socket.on("number:drawn", (ev: { roundId: string; ball: number; drawn: number[] }) => {
      setRounds((prev) =>
        prev.map((r) => (r.id === ev.roundId ? { ...r, currentBall: ev.ball, drawnNumbers: ev.drawn, status: "drawing" } : r)),
      );
    });

    socket.on(
      "round:updated",
      (ev: { roundId: string; pool: number; playerCount: number; cardsSold?: number; takenCardNumbers?: number[] }) => {
        setRounds((prev) =>
          prev.map((r) =>
            r.id === ev.roundId
              ? {
                  ...r,
                  pool: ev.pool,
                  playerCount: ev.playerCount,
                  cardsSold: ev.cardsSold ?? r.cardsSold,
                  takenCardNumbers: ev.takenCardNumbers ?? r.takenCardNumbers,
                }
              : r,
          ),
        );
      },
    );

    socket.on("round:finished", () => {
      loadRooms();
      onBalanceChange();
    });

    socket.on("player:won", (ev: { roundId: string; cardId?: string; stage: string; ball: number }) => {
      const r = roundsRef.current.find((x) => x.id === ev.roundId);
      const ownCard = ev.cardId ? r?.myCards.find((c) => c.id === ev.cardId) : undefined;
      if (ownCard && r) {
        const stageObj = r.settings.stages.find((s) => s.name === ev.stage);
        const netPool = Math.round(r.pool * (1 - r.settings.houseBps / 10000));
        const estReward = stageObj ? Math.round((netPool * stageObj.bps) / 10000) : netPool;
        triggerWinCelebration({
          cardId: ownCard.id,
          cardNumber: ownCard.cardNumber,
          stage: ev.stage,
          rewardEtb: estReward,
          roomName: r.templateName,
        });
      }
      onToast(`BINGO! ${ev.stage} won on ball #${ev.ball}`);
      loadRooms();
      onBalanceChange();
    });

    return () => {
      if (selectedId) socket.emit("leave:round", selectedId);
      socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const drawnSet = useMemo(() => new Set(activeRound?.drawnNumbers ?? []), [activeRound]);
  const takenSet = useMemo(() => new Set(activeRound?.takenCardNumbers ?? []), [activeRound]);

  const nextLobbyRound = useMemo(() => {
    if (!activeRound) return null;
    return rounds.find((r) => r.templateId === activeRound.templateId && r.status === "lobby" && r.id !== activeRound.id) ?? null;
  }, [rounds, activeRound]);

  const inspectSlot = async (slotNum: number) => {
    if (!activeRound) return;
    try {
      const prev = await apiFetch<{ cardNumber: number; taken: boolean; numbers: (number | null)[][] }>(
        `/bingo/rounds/${activeRound.id}/preview/${slotNum}`,
        { token },
      );
      setPreviewCard(prev);
    } catch {
      /* ignore */
    }
  };

  const toggleSlot = (slotNum: number) => {
    bingoAudio.unlock();
    dismissCelebration();
    if (!activeRound || activeRound.status !== "lobby" || takenSet.has(slotNum)) return;
    inspectSlot(slotNum);
    setSelectedSlots((prev) => {
      if (prev.includes(slotNum)) return prev.filter((n) => n !== slotNum);
      const maxAllowed = Math.max(0, activeRound.settings.maxCardsPerPlayer - activeRound.myCards.length);
      if (prev.length >= maxAllowed) {
        onToast(`Max ${activeRound.settings.maxCardsPerPlayer} cards per player in this room`, true);
        return prev;
      }
      return [...prev, slotNum];
    });
  };

  const quickPickSlots = (count: number) => {
    bingoAudio.unlock();
    dismissCelebration();
    if (!activeRound || activeRound.status !== "lobby") return;
    const maxAllowed = Math.max(0, activeRound.settings.maxCardsPerPlayer - activeRound.myCards.length);
    const target = Math.min(count, maxAllowed);
    if (target <= 0) {
      onToast(`Card limit (${activeRound.settings.maxCardsPerPlayer}) already reached`, true);
      return;
    }
    const open: number[] = [];
    for (let s = 1; s <= (activeRound.totalSlots || 100); s++) {
      if (!takenSet.has(s)) open.push(s);
    }
    for (let i = open.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [open[i], open[j]] = [open[j], open[i]];
    }
    const picked = open.slice(0, target);
    setSelectedSlots(picked);
    if (picked[0]) inspectSlot(picked[0]);
  };

  const handleBuySelected = async () => {
    bingoAudio.unlock();
    dismissCelebration();
    if (!token) {
      onRequireAuth();
      return;
    }
    if (!activeRound) return;
    const slotsToBuy = selectedSlots.length > 0 ? selectedSlots : undefined;
    setBuying(true);
    try {
      await apiFetch(`/bingo/rounds/${activeRound.id}/cards`, {
        method: "POST",
        token,
        idempotent: true,
        body: JSON.stringify(slotsToBuy ? { cardNumbers: slotsToBuy } : { count: 1 }),
      });
      if (voiceMode !== "off") bingoAudio.playCountdownPing(false);
      onToast(
        slotsToBuy
          ? `Purchased Card${slotsToBuy.length > 1 ? "s" : ""} #${slotsToBuy.join(", #")} in ${activeRound.templateName}`
          : `Purchased 1 Cartela card in ${activeRound.templateName}`,
      );
      setSelectedSlots([]);
      setPreviewCard(null);
      setShowPreviewModal(false);
      await loadRooms();
      onBalanceChange();
      setMobileTab("cards");
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBuying(false);
    }
  };

  const cycleVoiceMode = () => {
    bingoAudio.unlock();
    const order: VoiceLangMode[] = ["both", "am", "en", "off"];
    const next = order[(order.indexOf(voiceMode) + 1) % order.length];
    setVoiceMode(next);
    if (next !== "off") {
      bingoAudio.announceTest(next);
    }
    const labels: Record<VoiceLangMode, string> = {
      both: "Voice & SFX: English + አማርኛ",
      am: "Voice & SFX: አማርኛ Only",
      en: "Voice & SFX: English Only",
      off: "Voice & SFX: Muted",
    };
    onToast(labels[next]);
  };

  const copyHash = () => {
    if (!activeRound) return;
    navigator.clipboard?.writeText(activeRound.serverSeedHash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 1500);
  };

  const currentMeta = activeRound?.currentBall ? ballMeta(activeRound.currentBall) : null;
  const otherRoomCards = activeCards.filter((c) => c.roundId !== activeRound?.id);

  const anyNearWin = useMemo(() => {
    if (!activeRound) return false;
    return activeRound.myCards.some((c) => {
      const st = analyzeCard(c.numbers, drawnSet);
      return !c.isWinner && (st.oneToGoLine || st.oneToGoFull);
    });
  }, [activeRound, drawnSet]);

  const anyWin = useMemo(() => {
    return activeRound?.myCards.some((c) => c.isWinner) ?? false;
  }, [activeRound]);

  const cardCountToBuy = selectedSlots.length > 0 ? selectedSlots.length : 1;
  const totalCost = activeRound ? activeRound.settings.ticketPrice * cardCountToBuy : 0;
  const atCardLimit = activeRound ? activeRound.myCards.length >= activeRound.settings.maxCardsPerPlayer : false;

  const voiceBadgeLabel =
    voiceMode === "both" ? "EN+አማ" : voiceMode === "am" ? "አማ" : voiceMode === "en" ? "EN" : "Muted";

  return (
    <div className="space-y-3 sm:space-y-4">
      <ConfettiCannon active={confettiActive} onDone={dismissCelebration} />

      {/* CELEBRATORY WIN OVERLAY MODAL (AUTO-CLOSES AFTER 5s OR ON USER INTERACTION) */}
      {winCelebration && (
        <div
          onClick={dismissCelebration}
          className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-win-modal relative w-full max-w-sm rounded-md bg-gradient-to-b from-amber-50 via-white to-emerald-50 dark:from-[#1B2236] dark:via-[#111726] dark:to-[#0B1218] border-2 border-[#F5B82E] p-6 text-center shadow-2xl space-y-4"
          >
            <button
              onClick={dismissCelebration}
              className="absolute top-2.5 right-2.5 p-1 rounded bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mx-auto w-14 h-14 rounded-full bg-gradient-to-br from-[#F5B82E] to-amber-600 text-slate-950 flex items-center justify-center shadow-lg animate-bounce">
              <Trophy className="w-7 h-7" />
            </div>

            <div className="space-y-1">
              <div className="inline-block px-2.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black uppercase tracking-widest">
                {winCelebration.stage.replace("_", " ")} WINNER
              </div>
              <h3 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                BINGO! እንኳን ደስ አለዎት!
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {winCelebration.roomName} · Cartela{" "}
                <strong className="font-mono-num">{winCelebration.cardNumber ? `#${winCelebration.cardNumber}` : ""}</strong>
              </p>
            </div>

            <div className="py-2.5 px-4 rounded-md bg-emerald-100/90 dark:bg-emerald-500/15 border border-emerald-400 dark:border-emerald-500/40">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Reward Credited
              </div>
              <div className="text-2xl sm:text-3xl font-black font-mono-num text-emerald-700 dark:text-emerald-400">
                +{formatEtb(winCelebration.rewardEtb)}
              </div>
            </div>

            <button
              onClick={dismissCelebration}
              className="w-full py-2.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm shadow-md active:scale-95 transition"
            >
              Collect &amp; Keep Playing
            </button>
          </div>
        </div>
      )}

      {/* TOP BAR + COMPACT HOUSE SWITCHER */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <h2 className="text-sm sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            {t(locale, "bingoRooms")}
          </h2>
          <span className="hidden sm:inline-block text-[11px] text-slate-500 dark:text-slate-400">
            • Live Cartela &amp; 1–75 Boards
          </span>
        </div>
        <button
          onClick={() => setExpandRoomsGrid((v) => !v)}
          className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/10 text-[11px] font-bold text-slate-700 dark:text-slate-200 active:scale-95 transition"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" />
          {expandRoomsGrid ? "Compact Strip" : "All Boards"}
        </button>
      </div>

      {/* COMPACT HOUSE SWITCHER */}
      <div
        className={
          expandRoomsGrid
            ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
            : "flex lg:grid lg:grid-cols-4 gap-2.5 overflow-x-auto lg:overflow-visible snap-x snap-mandatory no-scrollbar pb-1 lg:pb-0"
        }
      >
        {displayRounds.map((r) => {
          const isSelected = activeRound?.id === r.id;
          const isDrawingOrSettled = r.status === "drawing" || r.status === "settled";
          const roomDrawnSet = new Set(r.drawnNumbers);
          const roomTakenSet = new Set(r.takenCardNumbers ?? []);
          const mySlotSet = new Set(r.myCards.map((c) => c.cardNumber).filter((n): n is number => typeof n === "number"));

          return (
            <button
              key={r.id}
              onClick={() => {
                bingoAudio.unlock();
                dismissCelebration();
                setSelectedId(r.id);
              }}
              className={`snap-start text-left rounded-md p-2.5 sm:p-3 border transition-all active:scale-[0.98] space-y-2 ${
                expandRoomsGrid ? "w-full" : "min-w-[232px] sm:min-w-[250px] lg:min-w-0 shrink-0"
              } ${
                isSelected
                  ? "bg-amber-50/90 dark:bg-gradient-to-b dark:from-[#1A2338] dark:to-[#111726] border-amber-500 dark:border-[#F5B82E] shadow-md ring-1 ring-amber-400/40 dark:ring-[#F5B82E]/30"
                  : "bg-white dark:bg-[#0E131F] border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20"
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    {r.templateName}
                  </div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400 font-mono-num">
                    Stake <strong className="text-slate-900 dark:text-slate-100">{formatEtb(r.settings.ticketPrice)}</strong> ·{" "}
                    <strong className="text-emerald-600 dark:text-emerald-400">{formatEtb(r.pool)}</strong>
                  </div>
                </div>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 text-[9px] font-black px-1.5 py-0.5 rounded border uppercase ${
                    r.status === "drawing"
                      ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40"
                      : r.status === "settled"
                        ? "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/40"
                        : "bg-amber-100 text-amber-800 border-amber-300 dark:bg-[#F5B82E]/15 dark:text-[#F5B82E] dark:border-[#F5B82E]/30"
                  }`}
                >
                  {r.status === "drawing" && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />}
                  {r.status === "drawing"
                    ? `${r.drawnNumbers.length}/75`
                    : r.status === "settled"
                      ? `RESULT`
                      : t(locale, "statusLobby")}
                </span>
              </div>

              {isDrawingOrSettled ? (
                <div className="bg-slate-100 dark:bg-[#07090F] p-1 rounded border border-slate-200 dark:border-white/[0.06] space-y-[2px]">
                  {BINGO_ROWS.map((row) => (
                    <div key={row.letter} className="grid gap-[1.5px]" style={{ gridTemplateColumns: "12px repeat(15, minmax(0, 1fr))" }}>
                      <span className={`text-[7px] font-black flex items-center justify-center rounded-[1px] ${row.hdr}`}>
                        {row.letter}
                      </span>
                      {Array.from({ length: 15 }, (_, idx) => row.min + idx).map((num) => {
                        const hit = roomDrawnSet.has(num);
                        const isCurrent = r.currentBall === num;
                        return (
                          <span
                            key={num}
                            className={`h-2 rounded-[1px] flex items-center justify-center text-[5.5px] font-mono-num font-bold ${
                              isCurrent
                                ? "bg-[#F5B82E] text-slate-950"
                                : hit
                                  ? row.cellOn
                                  : "bg-slate-200 dark:bg-[#131A29] text-slate-400 dark:text-slate-600"
                            }`}
                          >
                            {num}
                          </span>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-slate-100 dark:bg-[#07090F] p-1 rounded border border-slate-200 dark:border-white/[0.06] space-y-1">
                  <div className="flex items-center justify-between text-[9px] font-bold text-slate-500 dark:text-slate-400 px-0.5">
                    <span>Slots 1–100</span>
                    <span className="font-mono-num text-amber-700 dark:text-[#F5B82E]">
                      {r.cardsSold}/{r.totalSlots || 100}
                    </span>
                  </div>
                  <div className="grid gap-[1.5px]" style={{ gridTemplateColumns: "repeat(20, minmax(0, 1fr))" }}>
                    {Array.from({ length: 100 }, (_, i) => i + 1).map((slot) => {
                      const mine = mySlotSet.has(slot);
                      const taken = roomTakenSet.has(slot);
                      return (
                        <span
                          key={slot}
                          className={`h-1 rounded-[1px] ${
                            mine ? "bg-[#F5B82E]" : taken ? "bg-rose-500" : "bg-emerald-500/45 dark:bg-emerald-500/35"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3 h-3" />
                  <strong className="font-mono-num text-slate-800 dark:text-slate-200">{r.playerCount}</strong>
                </span>
                {r.myCards.length > 0 ? (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-[#F5B82E]/20 dark:text-[#F5B82E] font-bold font-mono-num">
                    {r.myCards.length} Mine
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {isSelected ? "Active" : "Tap to join"}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* MAIN PLAYING COCKPIT */}
      {activeRound && (
        <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-3 sm:p-4 space-y-3 shadow-sm dark:shadow-2xl">
          {/* SETTLED / WIN RESULT BANNER WITH NEXT LOBBY JUMP */}
          {(anyWin || activeRound.status === "settled") && (
            <div className="rounded-md bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-md">
              <div className="flex items-center gap-2 text-xs font-black">
                <Trophy className="w-4 h-4 text-amber-200 shrink-0" />
                <span>
                  {anyWin
                    ? `BINGO! እንኳን ደስ አለዎት! Winning numbers shown on your cards below.`
                    : `Round Complete (${activeRound.drawnNumbers.length} balls drawn) — Final winning numbers shown below.`}
                </span>
              </div>
              {nextLobbyRound && (
                <button
                  onClick={() => {
                    dismissCelebration();
                    setSelectedId(nextLobbyRound.id);
                    setMobileTab("cartela");
                  }}
                  className="px-2.5 py-1 rounded bg-white text-emerald-900 font-black text-[11px] inline-flex items-center gap-1 hover:bg-amber-100 active:scale-95 transition"
                >
                  Join Next Round <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {/* COMPACT TOP HUD + LIVE BALL STAGE */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-white/[0.08]">
            <div className="flex items-center gap-2.5">
              <div
                key={activeRound.currentBall ?? "lobby"}
                className={`animate-ball-pop w-11 h-11 sm:w-13 sm:h-13 rounded-full shrink-0 flex items-center justify-center shadow-lg ring-2 sm:ring-4 ${
                  currentMeta
                    ? `bg-gradient-to-br ${currentMeta.ballGrad} ${currentMeta.ring} text-white`
                    : "bg-slate-200 dark:bg-slate-800 ring-slate-300 dark:ring-white/10 text-slate-500"
                }`}
              >
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white text-slate-950 flex flex-col items-center justify-center shadow-inner">
                  {activeRound.currentBall && currentMeta ? (
                    <>
                      <span className="text-[7px] font-black leading-none text-slate-500">{currentMeta.letter}</span>
                      <span className="text-xs sm:text-sm font-black leading-none font-mono-num">{activeRound.currentBall}</span>
                    </>
                  ) : (
                    <span className="text-[7px] font-black text-slate-500">WAIT</span>
                  )}
                </div>
              </div>

              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">{activeRound.templateName}</span>
                  {activeRound.status === "lobby" ? (
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-black px-1.5 py-0.5 rounded font-mono-num border ${
                        countdown > 0 && countdown <= 3
                          ? "bg-rose-600 text-white border-rose-500 animate-pulse"
                          : "text-amber-800 dark:text-[#F5B82E] bg-amber-100 dark:bg-[#F5B82E]/15 border-amber-300 dark:border-[#F5B82E]/30"
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      {countdown}s
                    </span>
                  ) : (
                    <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-500/15 px-1.5 py-0.5 rounded font-mono-num">
                      {activeRound.status === "settled" ? "FINAL" : "CALL"} {activeRound.drawnNumbers.length}/75
                    </span>
                  )}

                  {activeRound.currentBall && currentMeta && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#07090F] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-white/10">
                      {currentMeta.letter} {activeRound.currentBall} · {numberToAmharicText(activeRound.currentBall)}
                    </span>
                  )}
                  {lastBallFeedback === "hit" && (
                    <span
                      key={`hit-${activeRound.currentBall}`}
                      className="animate-daub-stamp text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-600 text-white"
                    >
                      ✓ HIT!
                    </span>
                  )}
                  {lastBallFeedback === "miss" && (
                    <span
                      key={`miss-${activeRound.currentBall}`}
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                    >
                      MISS
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono-num">
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#07090F] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10">
                    Pool <strong className="text-emerald-600 dark:text-emerald-400">{formatEtb(activeRound.pool)}</strong>
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#07090F] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10">
                    Stake <strong>{formatEtb(activeRound.settings.ticketPrice)}</strong>
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#07090F] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10">
                    <Users className="w-2.5 h-2.5 inline mr-0.5" />
                    <strong>{activeRound.playerCount}</strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <div className="hidden sm:flex items-center gap-1">
                {[...activeRound.drawnNumbers].reverse().slice(1, 5).map((n) => {
                  const m = ballMeta(n);
                  return (
                    <span
                      key={n}
                      className={`animate-ball-pop w-6 h-6 rounded-full bg-gradient-to-br ${m.ballGrad} text-white text-[10px] font-black font-mono-num flex items-center justify-center shadow`}
                    >
                      {n}
                    </span>
                  );
                })}
              </div>

              <div className="hidden md:flex items-center gap-1.5">
                {activeRound.settings.stages.map((st) => (
                  <div
                    key={st.name}
                    className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 dark:bg-[#07090F] border border-slate-200 dark:border-white/10"
                  >
                    <PatternMiniIcon type={st.name} />
                    <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300">
                      {st.name === "FULL_HOUSE" ? "House" : "Line"} {st.bps / 100}%
                    </span>
                  </div>
                ))}
              </div>

              <button
                onClick={cycleVoiceMode}
                className={`px-2 py-1.5 rounded border text-[10px] font-extrabold inline-flex items-center gap-1 transition active:scale-95 ${
                  voiceMode !== "off"
                    ? "bg-[#F5B82E] text-slate-950 border-amber-500 shadow-sm"
                    : "bg-slate-100 dark:bg-[#07090F] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10"
                }`}
                title="Cycle voice & SFX mode: EN+አማ / አማ / EN / Mute"
              >
                {voiceMode !== "off" ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{voiceBadgeLabel}</span>
              </button>
            </div>
          </div>

          {/* MOBILE SEGMENTED TABS */}
          <div className="lg:hidden grid grid-cols-3 gap-1 p-1 rounded bg-slate-100 dark:bg-[#07090F] border border-slate-200 dark:border-white/[0.08]">
            <button
              onClick={() => {
                dismissCelebration();
                setMobileTab("cartela");
              }}
              disabled={activeRound.status !== "lobby"}
              className={`py-1.5 px-2 rounded text-[11px] font-extrabold flex items-center justify-center gap-1 transition active:scale-95 ${
                mobileTab === "cartela"
                  ? "bg-white dark:bg-[#1A2338] text-slate-900 dark:text-white shadow-sm border border-slate-200 dark:border-white/15"
                  : "text-slate-600 dark:text-slate-400 disabled:opacity-40"
              }`}
            >
              <Ticket className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" />
              <span>Cartela</span>
              {selectedSlots.length > 0 && (
                <span className="px-1 rounded bg-emerald-600 text-white text-[9px] font-mono-num">{selectedSlots.length}</span>
              )}
            </button>

            <button
              onClick={() => {
                dismissCelebration();
                setMobileTab("cards");
              }}
              className={`py-1.5 px-2 rounded text-[11px] font-extrabold flex items-center justify-center gap-1 transition active:scale-95 ${
                mobileTab === "cards"
                  ? "bg-white dark:bg-[#1A2338] text-slate-900 dark:text-white shadow-sm border border-slate-200 dark:border-white/15"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <Sparkles className={`w-3.5 h-3.5 ${anyNearWin ? "text-amber-500 animate-pulse" : "text-emerald-600 dark:text-emerald-400"}`} />
              <span>My Cards</span>
              <span
                className={`px-1.5 rounded text-[9px] font-mono-num ${
                  anyNearWin
                    ? "bg-amber-500 text-slate-950 animate-pulse"
                    : "bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-white"
                }`}
              >
                {activeRound.myCards.length}
              </span>
            </button>

            <button
              onClick={() => {
                dismissCelebration();
                setMobileTab("board");
              }}
              className={`py-1.5 px-2 rounded text-[11px] font-extrabold flex items-center justify-center gap-1 transition active:scale-95 ${
                mobileTab === "board"
                  ? "bg-white dark:bg-[#1A2338] text-slate-900 dark:text-white shadow-sm border border-slate-200 dark:border-white/15"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>1–75</span>
            </button>
          </div>

          {/* 1–75 MASTER CALLER BOARD */}
          <div className={`${mobileTab === "board" ? "block animate-tab-in" : "hidden lg:block"}`}>
            {activeRound.drawnNumbers.length > 0 && (
              <div className="flex sm:hidden items-center justify-between gap-2 mb-2 px-1">
                <span className="text-[10px] font-bold uppercase text-slate-500">Last Called</span>
                <div className="flex items-center gap-1">
                  {[...activeRound.drawnNumbers].reverse().slice(0, 6).map((n, idx) => {
                    const m = ballMeta(n);
                    return (
                      <span
                        key={n}
                        className={`w-6 h-6 rounded-full bg-gradient-to-br ${m.ballGrad} text-white text-[10px] font-black font-mono-num flex items-center justify-center ${
                          idx === 0 ? "ring-2 ring-amber-400 scale-110" : "opacity-85"
                        }`}
                      >
                        {n}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="sm:hidden bg-slate-100 dark:bg-[#07090F] p-2 rounded-md border border-amber-400/60 dark:border-[#F5B82E]/40">
              <div className="grid grid-cols-5 gap-1">
                {BINGO_ROWS.map((row) => (
                  <div key={row.letter} className="space-y-1">
                    <div className={`py-1 rounded text-center text-xs font-black ${row.hdr}`}>{row.letter}</div>
                    {Array.from({ length: 15 }, (_, i) => row.min + i).map((num) => {
                      const hit = drawnSet.has(num);
                      const isLatest = activeRound.currentBall === num;
                      return (
                        <div
                          key={num}
                          className={`py-0.5 rounded text-center text-[11px] font-mono-num font-bold transition ${
                            isLatest
                              ? "animate-daub-stamp bg-[#F5B82E] text-slate-950 ring-2 ring-amber-300 shadow"
                              : hit
                                ? `${row.cellOn} animate-daub-stamp`
                                : "bg-white dark:bg-[#111726] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-white/[0.06]"
                          }`}
                        >
                          {num}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            <div className="hidden sm:block bg-slate-100 dark:bg-[#07090F] p-2 rounded-md border border-amber-400/60 dark:border-[#F5B82E]/50">
              <div className="space-y-1">
                {BINGO_ROWS.map((row) => (
                  <div key={row.letter} className="grid gap-1" style={{ gridTemplateColumns: "24px repeat(15, minmax(0, 1fr))" }}>
                    <div className={`h-5 rounded flex items-center justify-center font-black text-[10px] ${row.hdr}`}>
                      {row.letter}
                    </div>
                    {Array.from({ length: 15 }, (_, i) => row.min + i).map((num) => {
                      const hit = drawnSet.has(num);
                      const isLatest = activeRound.currentBall === num;
                      return (
                        <div
                          key={num}
                          className={`h-5 rounded flex items-center justify-center text-[10px] font-mono-num font-bold transition ${
                            isLatest
                              ? "animate-daub-stamp bg-[#F5B82E] text-slate-950 ring-2 ring-white shadow"
                              : hit
                                ? row.cellOn
                                : "bg-white dark:bg-[#111726] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-white/[0.06]"
                          }`}
                        >
                          {num}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* CARTELA SLOT SELECTOR (LOBBY ONLY) */}
          {activeRound.status === "lobby" && (
            <div className={`${mobileTab === "cartela" ? "block animate-tab-in" : "hidden lg:block"}`}>
              <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/[0.08] rounded-md p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-amber-600 dark:text-[#F5B82E]" />
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                        Pick Cartela (#1–#{activeRound.totalSlots || 100})
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Tap a slot to select &amp; preview • Max {activeRound.settings.maxCardsPerPlayer} cards
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500 font-bold uppercase mr-0.5 inline-flex items-center gap-1">
                      <Shuffle className="w-3 h-3" /> Quick:
                    </span>
                    {[1, 2, 3, 4].map((n) => (
                      <button
                        key={n}
                        onClick={() => quickPickSlots(n)}
                        className="px-2.5 py-1 rounded bg-white dark:bg-[#141B2D] hover:border-amber-500 border border-slate-300 dark:border-white/10 text-xs font-bold font-mono-num text-slate-800 dark:text-slate-200 active:scale-90 transition"
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                  <div className="lg:col-span-8 grid grid-cols-10 gap-1">
                    {Array.from({ length: activeRound.totalSlots || 100 }, (_, i) => i + 1).map((slotNum) => {
                      const isMine = activeRound.myCards.some((c) => c.cardNumber === slotNum);
                      const isTaken = takenSet.has(slotNum);
                      const isChosen = selectedSlots.includes(slotNum);
                      return (
                        <button
                          key={slotNum}
                          disabled={isTaken}
                          onClick={() => toggleSlot(slotNum)}
                          className={`h-7 sm:h-8 rounded text-[11px] font-mono-num font-bold border transition-all active:scale-90 ${
                            isMine
                              ? "bg-amber-500 text-slate-950 border-amber-600 font-black cursor-default"
                              : isTaken
                                ? "bg-rose-100 text-rose-500 border-rose-200 dark:bg-rose-950/40 dark:text-rose-500 dark:border-rose-900/50 cursor-not-allowed line-through"
                                : isChosen
                                  ? "bg-[#F5B82E] text-slate-950 border-amber-600 ring-2 ring-amber-400/50 scale-[1.03] shadow-sm"
                                  : "bg-white dark:bg-[#121826] text-slate-800 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                          }`}
                        >
                          {slotNum}
                        </button>
                      );
                    })}
                  </div>

                  <div className="lg:col-span-4 bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" />
                        {previewCard ? `Cartela #${previewCard.cardNumber}` : "Tap slot to preview"}
                      </span>
                      {previewCard && (
                        <button
                          onClick={() => setShowPreviewModal((v) => !v)}
                          className="lg:hidden text-[10px] font-bold text-amber-700 dark:text-[#F5B82E] underline"
                        >
                          {showPreviewModal ? "Hide Grid" : "Show Grid"}
                        </button>
                      )}
                      <span className="hidden lg:inline font-mono-num text-[11px] text-slate-500">
                        {selectedSlots.length} selected
                      </span>
                    </div>

                    {previewCard ? (
                      <div className={`${showPreviewModal ? "block" : "hidden lg:block"} space-y-1 animate-tab-in`}>
                        <div className="grid grid-cols-5 gap-1 text-center text-[10px] font-black">
                          {BINGO_ROWS.map((r) => (
                            <span key={r.letter} className={`py-0.5 rounded ${r.hdr}`}>
                              {r.letter}
                            </span>
                          ))}
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          {previewCard.numbers.flatMap((row, rIdx) =>
                            row.map((num, cIdx) => (
                              <div
                                key={`${rIdx}-${cIdx}`}
                                className={`h-6 rounded flex items-center justify-center text-[11px] font-mono-num font-bold ${
                                  num === null
                                    ? "bg-amber-100 text-amber-800 dark:bg-[#F5B82E]/20 dark:text-[#F5B82E]"
                                    : "bg-slate-100 text-slate-800 dark:bg-[#07090F] dark:text-slate-200 border border-slate-200 dark:border-white/[0.06]"
                                }`}
                              >
                                {num === null ? "★" : num}
                              </div>
                            )),
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="hidden lg:block py-5 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-white/10 rounded">
                        Tap any Cartela #1–#100 to preview its 5×5 numbers.
                      </div>
                    )}

                    <button
                      disabled={buying || atCardLimit}
                      onClick={handleBuySelected}
                      className={`w-full py-3 px-3 rounded font-black text-xs sm:text-sm flex items-center justify-center gap-2 border-2 transition-all active:scale-[0.98] ${
                        buying || atCardLimit
                          ? "bg-slate-200 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 cursor-not-allowed"
                          : "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 dark:border-emerald-300 shadow-lg shadow-emerald-600/25 dark:shadow-emerald-500/20"
                      }`}
                    >
                      <Zap className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {atCardLimit
                          ? `Limit Reached (${activeRound.settings.maxCardsPerPlayer}/${activeRound.settings.maxCardsPerPlayer})`
                          : buying
                            ? "Purchasing..."
                            : selectedSlots.length > 0
                              ? `Buy ${selectedSlots.length} Card${selectedSlots.length > 1 ? "s" : ""} (#${selectedSlots.join(",")}) • ${formatEtb(totalCost)}`
                              : `Quick Buy 1 Card • ${formatEtb(totalCost)}`}
                      </span>
                    </button>

                    {selectedSlots.length > 0 && (
                      <button
                        onClick={() => setSelectedSlots([])}
                        className="w-full py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      >
                        Clear selection
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* COMPACT MY ACTIVE CARDS SECTION WITH PER-CARD DRAWN HIT/MISS INDICATORS */}
          <div className={`${mobileTab === "cards" ? "block animate-tab-in" : "hidden lg:block"} space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-600 dark:text-[#F5B82E]" />
                {t(locale, "myCards")}
                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white text-[11px] font-mono-num">
                  {activeRound.myCards.length}
                </span>
              </h3>

              <div className="flex items-center gap-2">
                {activeRound.myCards.length > 1 && (
                  <button
                    onClick={() => setCompactCardsOnMobile((v) => !v)}
                    className="sm:hidden px-2 py-0.5 rounded bg-slate-100 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-slate-300"
                  >
                    {compactCardsOnMobile ? "1-Col Zoom" : "2-Col Compact"}
                  </button>
                )}
                {activeRound.myCards.length > 0 && (
                  <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono-num">
                    Stake:{" "}
                    <strong className="text-slate-900 dark:text-white">
                      {formatEtb(activeRound.myCards.length * activeRound.settings.ticketPrice)}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            {activeRound.myCards.length === 0 ? (
              <div className="py-6 flex flex-col items-center justify-center text-center px-4 border border-dashed border-slate-300 dark:border-white/10 rounded-md bg-slate-50 dark:bg-[#07090F]/60">
                <Ticket className="w-5 h-5 text-amber-600 dark:text-[#F5B82E] mb-1" />
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  No active cards in {activeRound.templateName}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 max-w-sm">
                  {token
                    ? activeRound.status === "lobby"
                      ? "Switch to the Cartela tab to pick card numbers and join."
                      : "This round is drawing now. Tap an OPEN LOBBY house above to play next."
                    : "Sign in with Demo Player to buy Cartela cards in 1 tap."}
                </p>
                {!token ? (
                  <button
                    onClick={onRequireAuth}
                    className="mt-2.5 px-4 py-2 rounded bg-[#F5B82E] text-slate-950 font-extrabold text-xs active:scale-95 transition"
                  >
                    Sign In / Play Demo
                  </button>
                ) : (
                  activeRound.status === "lobby" && (
                    <button
                      onClick={() => setMobileTab("cartela")}
                      className="lg:hidden mt-2.5 px-4 py-2 rounded bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 font-extrabold text-xs active:scale-95 transition"
                    >
                      Pick Cartela Cards →
                    </button>
                  )
                )}
              </div>
            ) : (
              <div
                className={`grid gap-2 sm:gap-2.5 ${
                  compactCardsOnMobile ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" : "grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
                }`}
              >
                {activeRound.myCards.map((card, idx) => {
                  const stats = analyzeCard(card.numbers, drawnSet);
                  const isNear = !card.isWinner && (stats.oneToGoLine || stats.oneToGoFull);
                  const statusLabel = card.isWinner
                    ? `WON ${card.winningStage}`
                    : activeRound.status === "lobby"
                      ? "LOBBY"
                      : activeRound.status === "settled"
                        ? "FINAL"
                        : isNear
                          ? "1 TO GO!"
                          : "LIVE";
                  const recentBalls = [...activeRound.drawnNumbers].reverse().slice(0, 5);

                  return (
                    <div
                      key={card.id}
                      className={`rounded-md border overflow-hidden transition shadow-sm ${
                        card.isWinner
                          ? "animate-win-bounce bg-emerald-50 dark:bg-emerald-950/35 border-emerald-500 ring-2 ring-emerald-400/60"
                          : isNear
                            ? "animate-near-win bg-amber-50/70 dark:bg-[#141B2D] border-amber-500 dark:border-[#F5B82E]"
                            : "bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-white/[0.1]"
                      }`}
                    >
                      {/* Compact Card Header */}
                      <div className="px-2 py-1 bg-white dark:bg-[#0B101C] border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-1">
                        <span className="text-[11px] font-black font-mono-num text-slate-900 dark:text-white truncate">
                          Card #{card.cardNumber ?? idx + 1}
                        </span>
                        <span
                          className={`text-[8px] font-black px-1.5 py-0.5 rounded uppercase shrink-0 ${
                            card.isWinner
                              ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950"
                              : activeRound.status === "lobby"
                                ? "bg-amber-100 text-amber-800 dark:bg-[#F5B82E]/20 dark:text-[#F5B82E]"
                                : isNear
                                  ? "bg-amber-500 text-slate-950 animate-pulse"
                                  : "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300"
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      {/* Compact 5x5 Card Grid */}
                      <div className="p-1.5 space-y-0.5">
                        <div className="grid grid-cols-5 gap-0.5 text-center text-[9px] font-black">
                          {BINGO_ROWS.map((r) => (
                            <span key={r.letter} className={`py-0.5 rounded-sm ${r.hdr}`}>
                              {r.letter}
                            </span>
                          ))}
                        </div>

                        <div className="grid grid-cols-5 gap-0.5">
                          {card.numbers.flatMap((row, rIdx) =>
                            row.map((num, cIdx) => {
                              const isFree = num === null;
                              const hit = isFree || (num !== null && drawnSet.has(num));
                              const isLatestHit = num !== null && num === activeRound.currentBall;
                              const cellNear = !hit && stats.nearWinCells.has(`${rIdx}-${cIdx}`);
                              return (
                                <div
                                  key={`${rIdx}-${cIdx}`}
                                  className={`h-6 sm:h-7 rounded-sm flex items-center justify-center text-[10px] sm:text-[11px] font-extrabold font-mono-num transition ${
                                    isFree
                                      ? "bg-amber-500 text-white"
                                      : isLatestHit
                                        ? "animate-daub-stamp bg-emerald-600 text-white ring-2 ring-[#F5B82E] shadow"
                                        : hit
                                          ? "animate-daub-stamp bg-sky-600 text-white"
                                          : cellNear
                                            ? "bg-amber-200 text-amber-950 border border-amber-500 dark:bg-amber-400/30 dark:text-amber-200 dark:border-amber-400"
                                            : "bg-white text-slate-900 border border-slate-200 dark:bg-[#080C15] dark:text-slate-200 dark:border-white/[0.06]"
                                  }`}
                                >
                                  {isFree ? "★" : num}
                                </div>
                              );
                            }),
                          )}
                        </div>
                      </div>

                      {/* Per-Card Recent Drawn Hit/Miss Strip + Status */}
                      <div className="px-2 py-1 bg-white dark:bg-[#0B101C] border-t border-slate-200 dark:border-white/[0.08] space-y-1 text-[9px] font-mono-num">
                        {recentBalls.length > 0 && (
                          <div className="flex items-center gap-0.5 flex-wrap">
                            {recentBalls.map((b) => {
                              const isCardHit = cardContainsBall(card.numbers, b);
                              return (
                                <span
                                  key={b}
                                  title={isCardHit ? `Ball ${b} HIT on this card` : `Ball ${b} missed this card`}
                                  className={`px-1 py-[1px] rounded text-[8px] font-bold ${
                                    isCardHit
                                      ? "bg-emerald-600 text-white"
                                      : "bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                  }`}
                                >
                                  {isCardHit ? `✓${b}` : `✗${b}`}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                          <span>{stats.matchedCount}/24 hit</span>
                          <span>Line {stats.bestLineHit}/5</span>
                        </div>
                        <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                          <span>BET {formatEtb(activeRound.settings.ticketPrice)}</span>
                          <span className={card.wonAmount ? "text-emerald-600 dark:text-emerald-400 font-black" : ""}>
                            WON {formatEtb(card.wonAmount ?? 0)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* COLLAPSIBLE PROVABLY FAIR REF + OTHER ROOMS */}
          <div className="pt-2 border-t border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 font-mono-num">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-500" />
                REF-{activeRound.id.slice(0, 8).toUpperCase()}
              </span>
              <button onClick={copyHash} className="inline-flex items-center gap-1 text-amber-700 dark:text-[#F5B82E] font-bold">
                {copiedHash ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedHash ? "Copied" : "Seed"}
              </button>
            </div>

            {otherRoomCards.length > 0 && (
              <button
                onClick={() => setShowOtherRooms((v) => !v)}
                className="inline-flex items-center gap-1 font-sans font-bold text-amber-700 dark:text-[#F5B82E]"
              >
                <Trophy className="w-3 h-3" />
                {otherRoomCards.length} Card{otherRoomCards.length > 1 ? "s" : ""} in other rooms
                {showOtherRooms ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            )}
          </div>

          {showOtherRooms && otherRoomCards.length > 0 && (
            <div className="animate-tab-in grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {otherRoomCards.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    dismissCelebration();
                    setSelectedId(c.roundId);
                  }}
                  className="text-left px-3 py-2 rounded bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/[0.08] hover:border-amber-500 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {c.templateName} · Card {c.cardNumber ? `#${c.cardNumber}` : ""}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono-num">
                      {c.isWinner ? `WON ${formatEtb(c.wonAmount ?? 0)}` : c.roundStatus.toUpperCase()} · {formatEtb(c.stake)}
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-amber-700 dark:text-[#F5B82E]">Open →</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
