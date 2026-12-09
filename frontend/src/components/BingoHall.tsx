"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, t, formatEtb } from "@/lib/i18n";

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

const BINGO_ROWS = [
  { letter: "B", min: 1, max: 15, hdr: "bg-sky-600 text-white", cellOn: "bg-sky-500 text-white", ring: "ring-sky-400/50", ballGrad: "from-sky-400 to-blue-600", badge: "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/40" },
  { letter: "I", min: 16, max: 30, hdr: "bg-rose-600 text-white", cellOn: "bg-rose-500 text-white", ring: "ring-rose-400/50", ballGrad: "from-rose-400 to-red-600", badge: "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40" },
  { letter: "N", min: 31, max: 45, hdr: "bg-fuchsia-600 text-white", cellOn: "bg-fuchsia-500 text-white", ring: "ring-fuchsia-400/50", ballGrad: "from-fuchsia-400 to-purple-600", badge: "bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300 dark:bg-fuchsia-500/20 dark:text-fuchsia-300 dark:border-fuchsia-500/40" },
  { letter: "G", min: 46, max: 60, hdr: "bg-emerald-600 text-white", cellOn: "bg-emerald-500 text-white", ring: "ring-emerald-400/50", ballGrad: "from-emerald-400 to-emerald-600", badge: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40" },
  { letter: "O", min: 61, max: 75, hdr: "bg-amber-500 text-slate-950", cellOn: "bg-amber-400 text-slate-950", ring: "ring-amber-400/50", ballGrad: "from-amber-300 to-amber-600", badge: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40" },
];

function ballMeta(n: number) {
  if (n <= 15) return BINGO_ROWS[0];
  if (n <= 30) return BINGO_ROWS[1];
  if (n <= 45) return BINGO_ROWS[2];
  if (n <= 60) return BINGO_ROWS[3];
  return BINGO_ROWS[4];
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
    remainingCount: 24 - matchedCount,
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
    <div className="grid grid-cols-5 gap-[1.5px] p-1 rounded bg-slate-200 dark:bg-[#07090F] border border-slate-300 dark:border-white/10">
      {Array.from({ length: 25 }, (_, i) => {
        const r = Math.floor(i / 5);
        const c = i % 5;
        return <span key={i} className={`w-1.5 h-1.5 rounded-[1px] ${lit(r, c) ? "bg-[#F5B82E]" : "bg-slate-400/40 dark:bg-slate-700"}`} />;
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
  const [buying, setBuying] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  const loadRooms = useCallback(async () => {
    try {
      const res = await apiFetch<{ rounds: BingoRound[]; activeCards?: ActiveCardItem[] }>("/bingo/rooms", { token });
      setRounds(res.rounds);
      setActiveCards(res.activeCards ?? []);
      setSelectedId((prev) => {
        if (!prev && res.rounds.length > 0) return res.rounds[0].id;
        if (prev && !res.rounds.some((r) => r.id === prev) && res.rounds.length > 0) return res.rounds[0].id;
        return prev;
      });
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, onToast]);

  useEffect(() => {
    loadRooms();
    const timer = setInterval(loadRooms, 4000);
    return () => clearInterval(timer);
  }, [loadRooms]);

  useEffect(() => {
    setSelectedSlots([]);
    setPreviewCard(null);
  }, [selectedId]);

  useEffect(() => {
    const wsUrl = typeof window !== "undefined" && window.APP_CONFIG?.WS_URL ? window.APP_CONFIG.WS_URL : "";
    const socket: Socket = io(`${wsUrl}/bingo`, { transports: ["websocket", "polling"] });
    if (selectedId) socket.emit("join:round", selectedId);

    socket.on("number:drawn", (ev: { roundId: string; ball: number; drawn: number[] }) => {
      setRounds((prev) =>
        prev.map((r) => (r.id === ev.roundId ? { ...r, currentBall: ev.ball, drawnNumbers: ev.drawn, status: "drawing" } : r)),
      );
      if (soundOn && ev.roundId === selectedId && typeof window !== "undefined" && "speechSynthesis" in window) {
        const m = ballMeta(ev.ball);
        const utt = new SpeechSynthesisUtterance(`${m.letter} ${ev.ball}`);
        utt.rate = 1.05;
        window.speechSynthesis.speak(utt);
      }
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
    socket.on("player:won", (ev: { stage: string; ball: number }) => {
      onToast(`BINGO! ${ev.stage} won on ball #${ev.ball}`);
      loadRooms();
      onBalanceChange();
    });

    return () => {
      if (selectedId) socket.emit("leave:round", selectedId);
      socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, soundOn]);

  const activeRound = useMemo(() => rounds.find((r) => r.id === selectedId) ?? rounds[0] ?? null, [rounds, selectedId]);
  const drawnSet = useMemo(() => new Set(activeRound?.drawnNumbers ?? []), [activeRound]);
  const takenSet = useMemo(() => new Set(activeRound?.takenCardNumbers ?? []), [activeRound]);
  const countdown = useCountdown(activeRound?.status === "lobby" ? activeRound.startsAt : null);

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
      onToast(
        slotsToBuy
          ? `Purchased Card${slotsToBuy.length > 1 ? "s" : ""} #${slotsToBuy.join(", #")} in ${activeRound.templateName}`
          : `Purchased 1 Cartela card in ${activeRound.templateName}`,
      );
      setSelectedSlots([]);
      setPreviewCard(null);
      await loadRooms();
      onBalanceChange();
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBuying(false);
    }
  };

  const copyHash = () => {
    if (!activeRound) return;
    navigator.clipboard?.writeText(activeRound.serverSeedHash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 1500);
  };

  const currentMeta = activeRound?.currentBall ? ballMeta(activeRound.currentBall) : null;
  const otherRoomCards = activeCards.filter((c) => c.roundId !== activeRound?.id);

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Ethiopian Bingo Houses • Real-Time Cartela Boards
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {t(locale, "bingoRooms")}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Every house displays its live Cartela slot board (lobby) or 1–75 caller board (drawing) in real time.
          </p>
        </div>
      </div>

      {/* ALL ROOMS GRID — EACH ROOM DISPLAYS REAL-TIME BOARD GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {rounds.map((r) => {
          const isSelected = activeRound?.id === r.id;
          const isDrawing = r.status === "drawing";
          const roomDrawnSet = new Set(r.drawnNumbers);
          const roomTakenSet = new Set(r.takenCardNumbers ?? []);
          const mySlotSet = new Set(r.myCards.map((c) => c.cardNumber).filter((n): n is number => typeof n === "number"));

          return (
            <button
              key={r.id}
              onClick={() => setSelectedId(r.id)}
              className={`group text-left rounded-md p-3.5 border transition-all space-y-2.5 ${
                isSelected
                  ? "bg-amber-50/70 dark:bg-gradient-to-b dark:from-[#1A2338] dark:to-[#111726] border-amber-500 dark:border-[#F5B82E] shadow-md ring-1 ring-amber-400/40 dark:ring-[#F5B82E]/30"
                  : "bg-white dark:bg-[#0E131F] border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{r.templateName}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num">
                    Stake: <strong className="text-slate-800 dark:text-slate-200">{formatEtb(r.settings.ticketPrice)}</strong> · Pool:{" "}
                    <strong className="text-emerald-600 dark:text-emerald-400">{formatEtb(r.pool)}</strong>
                  </div>
                </div>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border ${
                    isDrawing
                      ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40"
                      : "bg-amber-100 text-amber-800 border-amber-300 dark:bg-[#F5B82E]/15 dark:text-[#F5B82E] dark:border-[#F5B82E]/30"
                  }`}
                >
                  {isDrawing && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />}
                  {isDrawing ? `${r.drawnNumbers.length}/75` : t(locale, "statusLobby")}
                </span>
              </div>

              {/* REAL-TIME MINI BOARD INSIDE EVERY ROOM CARD */}
              {isDrawing ? (
                <div className="bg-slate-100 dark:bg-[#07090F] p-1.5 rounded border border-slate-200 dark:border-white/[0.06] space-y-1">
                  <div className="flex items-center justify-between text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 px-0.5">
                    <span>Live 1–75 Board</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-mono-num">
                      {r.currentBall ? `Ball #${r.currentBall}` : "Drawing"}
                    </span>
                  </div>
                  <div className="space-y-[2px]">
                    {BINGO_ROWS.map((row) => (
                      <div key={row.letter} className="grid gap-[2px]" style={{ gridTemplateColumns: "14px repeat(15, minmax(0, 1fr))" }}>
                        <span className={`text-[8px] font-black flex items-center justify-center rounded-[1px] ${row.hdr}`}>
                          {row.letter}
                        </span>
                        {Array.from({ length: 15 }, (_, idx) => row.min + idx).map((num) => {
                          const hit = roomDrawnSet.has(num);
                          const isCurrent = r.currentBall === num;
                          return (
                            <span
                              key={num}
                              className={`h-2.5 rounded-[1px] flex items-center justify-center text-[6px] font-mono-num font-bold ${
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
                </div>
              ) : (
                <div className="bg-slate-100 dark:bg-[#07090F] p-1.5 rounded border border-slate-200 dark:border-white/[0.06] space-y-1">
                  <div className="flex items-center justify-between text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 px-0.5">
                    <span>Lobby Cartela Slots (1–100)</span>
                    <span className="font-mono-num text-amber-700 dark:text-[#F5B82E]">
                      {r.cardsSold}/{r.totalSlots || 100} taken
                    </span>
                  </div>
                  <div className="grid gap-[1.5px]" style={{ gridTemplateColumns: "repeat(20, minmax(0, 1fr))" }}>
                    {Array.from({ length: 100 }, (_, i) => i + 1).map((slot) => {
                      const mine = mySlotSet.has(slot);
                      const taken = roomTakenSet.has(slot);
                      return (
                        <span
                          key={slot}
                          title={`Card #${slot}`}
                          className={`h-1.5 rounded-[1px] ${
                            mine
                              ? "bg-[#F5B82E]"
                              : taken
                                ? "bg-rose-500"
                                : "bg-emerald-500/40 dark:bg-emerald-500/35"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  <strong className="font-mono-num text-slate-800 dark:text-slate-200">{r.playerCount}</strong> {t(locale, "players")}
                </span>
                {r.myCards.length > 0 ? (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-[#F5B82E]/20 dark:text-[#F5B82E] font-bold font-mono-num">
                    {r.myCards.length} Active Card{r.myCards.length > 1 ? "s" : ""}
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-slate-500">Click to open hall →</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* MAIN BINGO HOUSE PLAYING ARENA */}
      {activeRound && (
        <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-4 sm:p-5 space-y-5 shadow-sm dark:shadow-2xl">
          {/* Top HUD Strip (Inspired by Ethiopian Bingo House / Classic Bingo) */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="px-3 py-1.5 rounded bg-slate-100 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 text-center">
                <div className="text-[9px] uppercase text-slate-500 font-bold">Win Pool</div>
                <div className="text-xs font-black text-emerald-600 dark:text-emerald-400 font-mono-num">{formatEtb(activeRound.pool)}</div>
              </div>
              <div className="px-3 py-1.5 rounded bg-slate-100 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 text-center">
                <div className="text-[9px] uppercase text-slate-500 font-bold">Stake</div>
                <div className="text-xs font-black text-slate-900 dark:text-white font-mono-num">{formatEtb(activeRound.settings.ticketPrice)}</div>
              </div>
              <div className="px-3 py-1.5 rounded bg-slate-100 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 text-center">
                <div className="text-[9px] uppercase text-slate-500 font-bold">Call</div>
                <div className="text-xs font-black text-amber-600 dark:text-[#F5B82E] font-mono-num">
                  {activeRound.drawnNumbers.length} / 75
                </div>
              </div>
              <div className="px-3 py-1.5 rounded bg-slate-100 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 text-center">
                <div className="text-[9px] uppercase text-slate-500 font-bold">Players</div>
                <div className="text-xs font-black text-slate-900 dark:text-white font-mono-num">{activeRound.playerCount}</div>
              </div>
              <button
                onClick={() => setSoundOn((v) => !v)}
                className={`p-2 rounded border transition ${
                  soundOn
                    ? "bg-[#F5B82E] text-slate-950 border-[#F5B82E]"
                    : "bg-slate-100 dark:bg-[#07090F] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10"
                }`}
                title="Toggle voice ball caller"
              >
                {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            </div>

            {/* Pattern Guide Strip (Inspired by Screenshot 1) */}
            <div className="flex flex-wrap items-center gap-2.5">
              {activeRound.settings.stages.map((st) => (
                <div
                  key={st.name}
                  className="flex items-center gap-2 px-2.5 py-1 rounded bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/10"
                >
                  <PatternMiniIcon type={st.name} />
                  <div className="text-[10px]">
                    <div className="font-bold text-slate-800 dark:text-slate-200">{st.name.replace("_", " ")}</div>
                    <div className="font-mono-num text-amber-700 dark:text-[#F5B82E] font-bold">{st.bps / 100}% Pool</div>
                  </div>
                </div>
              ))}
              {activeRound.status === "lobby" && (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-[#F5B82E] bg-amber-100 dark:bg-[#F5B82E]/10 border border-amber-300 dark:border-[#F5B82E]/30 px-3 py-1.5 rounded font-mono-num">
                  <Clock className="w-3.5 h-3.5" />
                  {t(locale, "startsIn")} {countdown}s
                </span>
              )}
            </div>
          </div>

          {/* HORIZONTAL 5x15 MASTER CALLER BOARD + ACTIVE BALL STAGE (Inspired by Screenshot 2) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-9 bg-slate-100 dark:bg-[#07090F] p-2.5 sm:p-3 rounded-md border-2 border-amber-400/70 dark:border-[#F5B82E]/60 overflow-x-auto">
              <div className="min-w-[520px] space-y-1">
                {BINGO_ROWS.map((row) => (
                  <div key={row.letter} className="grid gap-1" style={{ gridTemplateColumns: "28px repeat(15, minmax(0, 1fr))" }}>
                    <div className={`h-7 rounded flex items-center justify-center font-black text-xs ${row.hdr}`}>
                      {row.letter}
                    </div>
                    {Array.from({ length: 15 }, (_, i) => row.min + i).map((num) => {
                      const hit = drawnSet.has(num);
                      const isLatest = activeRound.currentBall === num;
                      return (
                        <div
                          key={num}
                          className={`h-7 rounded flex items-center justify-center text-xs font-mono-num font-bold transition ${
                            isLatest
                              ? "bg-[#F5B82E] text-slate-950 ring-2 ring-white shadow"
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

            {/* Active Ball + Last 4 Balls + Ref */}
            <div className="lg:col-span-3 bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/[0.08] rounded-md p-4 flex flex-col items-center justify-center space-y-3">
              <div
                className={`w-20 h-20 rounded-full flex items-center justify-center shadow-lg ring-4 ${
                  currentMeta
                    ? `bg-gradient-to-br ${currentMeta.ballGrad} ${currentMeta.ring} text-white`
                    : "bg-slate-300 dark:bg-slate-800 ring-slate-200 dark:ring-white/10 text-slate-500"
                }`}
              >
                <div className="w-12 h-12 rounded-full bg-white text-slate-950 flex flex-col items-center justify-center shadow-inner">
                  {activeRound.currentBall && currentMeta ? (
                    <>
                      <span className="text-[10px] font-black leading-none text-slate-500">{currentMeta.letter}</span>
                      <span className="text-xl font-black leading-none font-mono-num">{activeRound.currentBall}</span>
                    </>
                  ) : (
                    <span className="text-xs font-black text-slate-500">LOBBY</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 min-h-[28px]">
                {[...activeRound.drawnNumbers].reverse().slice(1, 5).map((n) => {
                  const m = ballMeta(n);
                  return (
                    <span
                      key={n}
                      className={`w-7 h-7 rounded-full bg-gradient-to-br ${m.ballGrad} text-white text-[11px] font-black font-mono-num flex items-center justify-center shadow`}
                    >
                      {n}
                    </span>
                  );
                })}
              </div>

              <div className="w-full pt-2 border-t border-slate-200 dark:border-white/[0.06] flex items-center justify-between text-[10px] text-slate-500 font-mono-num">
                <span className="truncate flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-500 shrink-0" />
                  REF-{activeRound.id.slice(0, 8).toUpperCase()}
                </span>
                <button onClick={copyHash} className="inline-flex items-center gap-1 text-amber-700 dark:text-[#F5B82E] font-bold">
                  {copiedHash ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  Seed
                </button>
              </div>
            </div>
          </div>

          {/* LOBBY CARTELA SLOT BOARD (#1 - #100) WHEN ROOM IS IN LOBBY */}
          {activeRound.status === "lobby" && (
            <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/[0.08] rounded-md p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-amber-600 dark:text-[#F5B82E]" />
                    Select Your Cartela Card Numbers (1 – {activeRound.totalSlots || 100})
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    Click any open green number to inspect &amp; select your card, or Quick Pick up to {activeRound.settings.maxCardsPerPlayer} cards.
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-slate-500 font-bold uppercase mr-1 flex items-center gap-1">
                    <Shuffle className="w-3 h-3" /> Quick Pick:
                  </span>
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      onClick={() => quickPickSlots(n)}
                      className="px-2.5 py-1 rounded bg-white dark:bg-[#141B2D] hover:border-[#F5B82E] border border-slate-300 dark:border-white/10 text-xs font-bold font-mono-num text-slate-800 dark:text-slate-200"
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* 10x10 Cartela Number Grid */}
                <div className="lg:col-span-8 grid grid-cols-10 gap-1.5">
                  {Array.from({ length: activeRound.totalSlots || 100 }, (_, i) => i + 1).map((slotNum) => {
                    const isMine = activeRound.myCards.some((c) => c.cardNumber === slotNum);
                    const isTaken = takenSet.has(slotNum);
                    const isChosen = selectedSlots.includes(slotNum);
                    return (
                      <button
                        key={slotNum}
                        disabled={isTaken}
                        onClick={() => toggleSlot(slotNum)}
                        className={`py-1.5 rounded text-xs font-mono-num font-bold border transition ${
                          isMine
                            ? "bg-amber-500 text-slate-950 border-amber-400 cursor-default"
                            : isTaken
                              ? "bg-rose-100 text-rose-400 border-rose-200 dark:bg-rose-950/40 dark:text-rose-700 dark:border-rose-900/50 cursor-not-allowed line-through"
                              : isChosen
                                ? "bg-[#F5B82E] text-slate-950 border-amber-400 ring-2 ring-amber-400/40"
                                : "bg-white dark:bg-[#121826] text-slate-800 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                        }`}
                      >
                        {slotNum}
                      </button>
                    );
                  })}
                </div>

                {/* Live Cartela Preview + Purchase CTA */}
                <div className="lg:col-span-4 bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" />
                      {previewCard ? `Cartela Preview #${previewCard.cardNumber}` : "Cartela Preview"}
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-500">
                      {selectedSlots.length} selected
                    </span>
                  </div>

                  {previewCard ? (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-5 gap-1 text-center text-[10px] font-black">
                        {BINGO_ROWS.map((r) => (
                          <span key={r.letter} className={`py-0.5 rounded ${r.hdr}`}>{r.letter}</span>
                        ))}
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {previewCard.numbers.flatMap((row, rIdx) =>
                          row.map((num, cIdx) => (
                            <div
                              key={`${rIdx}-${cIdx}`}
                              className={`py-1 rounded text-center text-[11px] font-mono-num font-bold ${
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
                    <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-white/10 rounded">
                      Click any card number (#1–#100) to preview its 5×5 B-I-N-G-O numbers.
                    </div>
                  )}

                  <button
                    disabled={buying || activeRound.myCards.length >= activeRound.settings.maxCardsPerPlayer}
                    onClick={handleBuySelected}
                    className="w-full py-2.5 rounded bg-gradient-to-r from-emerald-500 to-emerald-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Ticket className="w-4 h-4" />
                    {buying
                      ? "Buying..."
                      : selectedSlots.length > 0
                        ? `Buy Card${selectedSlots.length > 1 ? "s" : ""} #${selectedSlots.join(", #")} (${formatEtb(
                            activeRound.settings.ticketPrice * selectedSlots.length,
                          )})`
                        : `Quick Buy 1 Card (${formatEtb(activeRound.settings.ticketPrice)})`}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* MY ACTIVE CARDS SECTION — DETAILED STATUS & ETHIOPIAN HOUSE CARD VIEW */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-600 dark:text-[#F5B82E]" />
                {t(locale, "myCards")} in {activeRound.templateName}
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white text-xs font-mono-num">
                  {activeRound.myCards.length}
                </span>
              </h3>
              {activeRound.myCards.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-400 font-mono-num">
                  Total Stake:{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {formatEtb(activeRound.myCards.length * activeRound.settings.ticketPrice)}
                  </strong>
                </div>
              )}
            </div>

            {activeRound.myCards.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center px-6 border border-dashed border-slate-300 dark:border-white/10 rounded-md bg-slate-50 dark:bg-[#07090F]/60">
                <Ticket className="w-6 h-6 text-amber-600 dark:text-[#F5B82E] mb-2" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">No active cards in {activeRound.templateName}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md">
                  {token
                    ? activeRound.status === "lobby"
                      ? "Pick Cartela numbers above to enter this draw."
                      : "This round is currently drawing. Pick an OPEN LOBBY room above to buy cards."
                    : "Sign in with the 1-click Demo Player account to buy cards and play live Bingo."}
                </p>
                {!token && (
                  <button
                    onClick={onRequireAuth}
                    className="mt-3 px-4 py-2 rounded bg-[#F5B82E] text-slate-950 font-bold text-xs"
                  >
                    Sign In / Play Demo
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {activeRound.myCards.map((card, idx) => {
                  const stats = analyzeCard(card.numbers, drawnSet);
                  const statusLabel = card.isWinner
                    ? `WON • ${card.winningStage}`
                    : activeRound.status === "lobby"
                      ? "IN LOBBY"
                      : stats.oneToGoFull || stats.oneToGoLine
                        ? "1 TO GO!"
                        : "LIVE AUTO-DAUB";

                  return (
                    <div
                      key={card.id}
                      className={`rounded-md border overflow-hidden transition shadow-sm ${
                        card.isWinner
                          ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-500 ring-1 ring-emerald-400/50"
                          : stats.oneToGoLine || stats.oneToGoFull
                            ? "bg-amber-50/70 dark:bg-[#141B2D] border-amber-400 dark:border-[#F5B82E]"
                            : "bg-slate-50 dark:bg-[#141B2D] border-slate-200 dark:border-white/[0.1]"
                      }`}
                    >
                      {/* Card Header */}
                      <div className="px-3 py-2 bg-white dark:bg-[#0B101C] border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-2">
                        <span className="text-xs font-black font-mono-num text-slate-900 dark:text-white">
                          Card No {card.cardNumber ? `#${card.cardNumber}` : `#${idx + 1}`}
                        </span>
                        <span
                          className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase ${
                            card.isWinner
                              ? "bg-emerald-500 text-slate-950"
                              : activeRound.status === "lobby"
                                ? "bg-amber-100 text-amber-800 dark:bg-[#F5B82E]/20 dark:text-[#F5B82E]"
                                : stats.oneToGoLine || stats.oneToGoFull
                                  ? "bg-amber-500 text-slate-950 animate-pulse"
                                  : "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300"
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      {/* Card Body: B-I-N-G-O Header + 5x5 Grid */}
                      <div className="p-2.5 space-y-1.5">
                        <div className="grid grid-cols-5 gap-1 text-center text-[11px] font-black">
                          {BINGO_ROWS.map((r) => (
                            <span key={r.letter} className={`py-1 rounded-sm ${r.hdr}`}>
                              {r.letter}
                            </span>
                          ))}
                        </div>

                        <div className="grid grid-cols-5 gap-1">
                          {card.numbers.flatMap((row, rIdx) =>
                            row.map((num, cIdx) => {
                              const isFree = num === null;
                              const hit = isFree || (num !== null && drawnSet.has(num));
                              const isNear = !hit && stats.nearWinCells.has(`${rIdx}-${cIdx}`);
                              return (
                                <div
                                  key={`${rIdx}-${cIdx}`}
                                  className={`aspect-square rounded-sm flex items-center justify-center text-xs font-extrabold font-mono-num transition ${
                                    isFree
                                      ? "bg-amber-500 text-white"
                                      : hit
                                        ? "bg-sky-600 text-white shadow-sm"
                                        : isNear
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

                      {/* Detailed Card Info & Status Footer */}
                      <div className="px-3 py-2 bg-white dark:bg-[#0B101C] border-t border-slate-200 dark:border-white/[0.08] space-y-1 text-[10px] font-mono-num">
                        <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                          <span>BET: <strong>{formatEtb(activeRound.settings.ticketPrice)}</strong></span>
                          <span className={card.wonAmount ? "text-emerald-600 dark:text-emerald-400 font-black" : ""}>
                            WON: <strong>{formatEtb(card.wonAmount ?? 0)}</strong>
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                          <span>Matched: {stats.matchedCount}/24</span>
                          <span>Best Line: {stats.bestLineHit}/5</span>
                        </div>
                        <div
                          className={`mt-1 py-1 rounded-sm text-center font-black tracking-wider uppercase ${
                            card.isWinner
                              ? "bg-emerald-500 text-slate-950"
                              : "bg-fuchsia-600/90 text-white"
                          }`}
                        >
                          {card.isWinner ? `BINGO • ${card.winningStage}` : "BINGO"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Active Cards in Other Rooms Summary */}
            {otherRoomCards.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-white/[0.08] space-y-2">
                <div className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" />
                  Your Active Cards in Other Rooms ({otherRoomCards.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {otherRoomCards.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setSelectedId(c.roundId)}
                      className="text-left px-3 py-2 rounded bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/[0.08] hover:border-[#F5B82E] flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {c.templateName} · Card {c.cardNumber ? `#${c.cardNumber}` : ""}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono-num">
                          Status: {c.isWinner ? `WON ${formatEtb(c.wonAmount ?? 0)}` : c.roundStatus.toUpperCase()} · Stake {formatEtb(c.stake)}
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-amber-700 dark:text-[#F5B82E]">View →</span>
                    </button>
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
