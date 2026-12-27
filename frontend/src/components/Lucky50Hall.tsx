"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import { Trophy, Sparkles, Dices, ShieldCheck, CheckCircle2, Users, Coins } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { ConfettiCannon } from "@/components/ConfettiCannon";
import { HiLoWinVfx, HiLoWinVfxState } from "@/components/HiLoWinVfx";
import { slotAudio } from "@/lib/slotAudio";
import { gameAudio } from "@/lib/gameAudio";

interface Lucky50Room {
  template: {
    id: string;
    name: string;
    ticketPrice: number;
    firstBps: number;
    secondBps: number;
    houseBps: number;
    totalSlots: number;
    totalPoolIfFull: number;
    firstPrizeIfFull: number;
    secondPrizeIfFull: number;
  };
  round: {
    id: string;
    status: "lobby" | "drawing" | "settled";
    pool: number;
    soldCount: number;
    remainingCount: number;
    firstNumber: number | null;
    secondNumber: number | null;
    drawStartedAt: string | null;
    settledAt: string | null;
    serverSeedHash: string;
    serverSeed: string | null;
    takenNumbers: number[];
    myNumbers: number[];
    myWonAmount: number;
    winners: Array<{ cardNumber: number; rank: number; prize: number; isMine: boolean }>;
  };
}

interface Lucky50HistoryItem {
  id: string;
  roundId: string;
  cardNumber: number;
  rank: number;
  prize: number;
  roundStatus: string;
  firstNumber: number | null;
  secondNumber: number | null;
  roomName: string;
  ticketPrice: number;
  createdAt: string;
}

export function Lucky50Hall({
  token,
  walletSpendable,
  onWalletRefresh,
  onRequireAuth,
  onToast,
}: {
  locale: Locale;
  token: string | null;
  walletSpendable: number;
  onWalletRefresh: () => Promise<void>;
  onRequireAuth: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [rooms, setRooms] = useState<Lucky50Room[]>([]);
  const [myHistory, setMyHistory] = useState<Lucky50HistoryItem[]>([]);
  const [luckyConfig, setLuckyConfig] = useState<{ enabled: boolean; drawDelayMs: number; rulesText: string } | null>(null);
  const [selectedTplId, setSelectedTplId] = useState<string | null>(null);
  const [stagedNumbers, setStagedNumbers] = useState<number[]>([]);
  const [buying, setBuying] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [winCelebration, setWinCelebration] = useState<HiLoWinVfxState | null>(null);
  const [drumDisplay, setDrumDisplay] = useState<number>(25);

  const celebratedRoundRef = useRef<string | null>(null);

  const loadRooms = useCallback(async () => {
    try {
      const data = await apiFetch<{
        rooms: Lucky50Room[];
        myHistory: Lucky50HistoryItem[];
        config?: { enabled: boolean; drawDelayMs: number; rulesText: string };
      }>("/lucky50/rooms", {
        token,
      });
      setRooms(data.rooms);
      setMyHistory(data.myHistory ?? []);
      if (data.config) setLuckyConfig(data.config);
      setSelectedTplId((prev) => prev ?? data.rooms[0]?.template.id ?? null);
    } catch {
      /* ignore transient */
    }
  }, [token]);

  useEffect(() => {
    loadRooms();
    const poll = setInterval(loadRooms, 3000);

    let sock: Socket | null = null;
    try {
      const win = window as unknown as { __DANABET_API_URL__?: string };
      const base = win.__DANABET_API_URL__ ? win.__DANABET_API_URL__.replace("/api/v1", "") : "";
      sock = io(`${base}/lucky50`, { path: "/socket.io/", transports: ["polling", "websocket"] });
      sock.on("lucky50:updated", () => loadRooms());
      sock.on("lucky50:drawing", () => loadRooms());
      sock.on("lucky50:settled", () => {
        loadRooms();
        if (token) onWalletRefresh();
      });
      sock.on("lucky50:round_created", () => loadRooms());
    } catch {
      /* polling handles fallback */
    }

    return () => {
      clearInterval(poll);
      if (sock) sock.disconnect();
    };
  }, [loadRooms, token, onWalletRefresh]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.template.id === selectedTplId) ?? rooms[0] ?? null,
    [rooms, selectedTplId],
  );

  // Clear staged numbers if they become taken or round changes
  useEffect(() => {
    if (!activeRoom) return;
    const taken = new Set(activeRoom.round.takenNumbers);
    setStagedNumbers((prev) => prev.filter((n) => !taken.has(n)));
  }, [activeRoom]);

  // Animated drum number while status === 'drawing'
  useEffect(() => {
    if (activeRoom?.round.status === "drawing") {
      gameAudio.setIntensity("climax");
    } else if ((activeRoom?.round.myNumbers.length ?? 0) > 0) {
      gameAudio.setIntensity("tension");
    } else {
      gameAudio.setIntensity("calm");
    }
  }, [activeRoom?.round.status, activeRoom?.round.myNumbers.length]);

  useEffect(() => {
    if (activeRoom?.round.status !== "drawing") return;
    const timer = setInterval(() => {
      setDrumDisplay(Math.floor(Math.random() * 50) + 1);
    }, 90);
    return () => clearInterval(timer);
  }, [activeRoom?.round.status]);

  // Celebrate when player wins on a settled round (once per roundId)
  useEffect(() => {
    if (!activeRoom) return;
    if (
      activeRoom.round.status === "settled" &&
      activeRoom.round.myWonAmount > 0 &&
      celebratedRoundRef.current !== activeRoom.round.id
    ) {
      celebratedRoundRef.current = activeRoom.round.id;
      setConfetti(true);
      setWinCelebration({
        id: activeRoom.round.id,
        amountText: formatEtb(activeRoom.round.myWonAmount),
        title: "LUCKY 50 WINNER",
        detail: activeRoom.template.name,
      });
      slotAudio.unlock();
      slotAudio.playWin(12);
      onToast(`LUCKY 50 WINNER! +${formatEtb(activeRoom.round.myWonAmount)}!`);
    }
  }, [activeRoom, onToast]);

  const toggleNumber = (num: number) => {
    if (!activeRoom || activeRoom.round.status !== "lobby") return;
    if (activeRoom.round.takenNumbers.includes(num)) return;
    setStagedNumbers((prev) => (prev.includes(num) ? prev.filter((x) => x !== num) : [...prev, num]));
  };

  const quickPick = (count: number) => {
    if (!activeRoom || activeRoom.round.status !== "lobby") return;
    const taken = new Set([...activeRoom.round.takenNumbers, ...stagedNumbers]);
    const available = Array.from({ length: 50 }, (_, i) => i + 1).filter((n) => !taken.has(n));
    if (available.length === 0) return;
    const picks: number[] = [];
    for (let i = 0; i < count && available.length > 0; i++) {
      const idx = Math.floor(Math.random() * available.length);
      picks.push(available[idx]);
      available.splice(idx, 1);
    }
    setStagedNumbers((prev) => [...prev, ...picks]);
  };

  const handleBuy = async () => {
    if (!activeRoom || stagedNumbers.length === 0 || buying) return;
    if (!token) {
      onRequireAuth();
      return;
    }
    setBuying(true);
    try {
      const res = await apiFetch<{
        boughtNumbers: number[];
        cost: number;
        status: string;
        soldCount: number;
      }>(`/lucky50/rounds/${activeRoom.round.id}/buy`, {
        method: "POST",
        token,
        idempotent: true,
        body: JSON.stringify({ cardNumbers: stagedNumbers }),
      });
      setStagedNumbers([]);
      onToast(
        res.status === "drawing"
          ? `Bought ${res.boughtNumbers.length} card(s)! 50/50 SOLD — DRAWING NOW!`
          : `Purchased ${res.boughtNumbers.length} card(s) for ${formatEtb(res.cost)}`,
      );
      await loadRooms();
      await onWalletRefresh();
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBuying(false);
    }
  };

  const handleConfettiDone = useCallback(() => setConfetti(false), []);

  if (!activeRoom) {
    return (
      <div className="rounded-md bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/10 p-8 text-center text-xs text-slate-500">
        Loading Lucky 50 rooms...
      </div>
    );
  }

  const { template: tpl, round } = activeRoom;
  const takenSet = new Set(round.takenNumbers);
  const mySet = new Set(round.myNumbers);
  const stagedSet = new Set(stagedNumbers);
  const totalCost = stagedNumbers.length * tpl.ticketPrice;
  const progressPct = Math.round((round.soldCount / tpl.totalSlots) * 100);

  return (
    <div className="max-w-6xl mx-auto space-y-3">
      <ConfettiCannon active={confetti} onDone={handleConfettiDone} />
      <HiLoWinVfx celebration={winCelebration} onDone={() => setWinCelebration(null)} />

      {/* 7-ROOM TIER SELECTOR BAR (10, 20, 50, 100, 200, 500, 1000 ETB) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {rooms.map((r) => {
          const isSelected = r.template.id === tpl.id;
          const pct = Math.round((r.round.soldCount / r.template.totalSlots) * 100);
          return (
            <button
              key={r.template.id}
              onClick={() => {
                setSelectedTplId(r.template.id);
                setStagedNumbers([]);
              }}
              className={`rounded-md p-2.5 text-left border transition ${
                isSelected
                  ? "bg-gradient-to-br from-amber-50 to-amber-100/80 dark:from-[#1B1609] dark:to-[#121726] border-[#F5B82E] shadow-md ring-1 ring-[#F5B82E]/50"
                  : "bg-white dark:bg-[#0E131F] border-slate-200 dark:border-white/[0.08] hover:border-amber-400/60"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-black text-slate-900 dark:text-white font-mono-num">
                  {r.template.ticketPrice / 100} ETB
                </span>
                <span
                  className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase ${
                    r.round.status === "drawing"
                      ? "bg-amber-500 text-slate-950 animate-pulse"
                      : r.round.status === "settled"
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {r.round.soldCount}/50
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#F5B82E] to-emerald-500 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-1 text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate">
                1st: {formatEtb(r.template.firstPrizeIfFull)}
              </div>
            </button>
          );
        })}
      </div>

      {/* MAIN LUCKY 50 STAGE */}
      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-3">
        {/* LEFT: 1-50 BOARD + PRIZE SPLIT */}
        <div className="rounded-md bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/10 p-3 sm:p-4 space-y-3 shadow-sm">
          {/* Room Header & Full-Pool Meter */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-white/[0.08]">
            <div>
              <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <span>{tpl.name}</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-[#F5B82E]/20 dark:text-[#F5B82E] font-extrabold">
                  {formatEtb(tpl.ticketPrice)} / Card
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Draw begins automatically when all <strong>50/50</strong> numbers are sold!
              </div>
            </div>

            <div className="text-right font-mono-num">
              <div className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                {round.soldCount} / 50 SOLD ({progressPct}%)
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                Full Pool: {formatEtb(tpl.totalPoolIfFull)}
              </div>
            </div>
          </div>

          {/* 60% / 20% / 20% PRIZE SPLIT STRIP */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/35 p-2">
              <div className="text-[10px] font-black text-amber-800 dark:text-amber-300 uppercase">🥇 1st Winner (60%)</div>
              <div className="text-xs sm:text-sm font-black font-mono-num text-slate-900 dark:text-white">
                {formatEtb(tpl.firstPrizeIfFull)}
              </div>
            </div>
            <div className="rounded bg-slate-100 dark:bg-white/[0.05] border border-slate-300 dark:border-white/15 p-2">
              <div className="text-[10px] font-black text-slate-700 dark:text-slate-300 uppercase">🥈 2nd Winner (20%)</div>
              <div className="text-xs sm:text-sm font-black font-mono-num text-slate-900 dark:text-white">
                {formatEtb(tpl.secondPrizeIfFull)}
              </div>
            </div>
            <div className="rounded bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 p-2">
              <div className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase">🏠 House (20%)</div>
              <div className="text-xs sm:text-sm font-black font-mono-num text-slate-700 dark:text-slate-300">
                {formatEtb(tpl.totalPoolIfFull - tpl.firstPrizeIfFull - tpl.secondPrizeIfFull)}
              </div>
            </div>
          </div>

          {/* LIVE DRAWING OR SETTLED BANNER */}
          {round.status === "drawing" && (
            <div className="rounded-md bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500 text-slate-950 p-3 flex items-center justify-between shadow-lg animate-pulse">
              <div className="flex items-center gap-2 font-black text-xs sm:text-sm">
                <Sparkles className="w-4 h-4 animate-spin" />
                50/50 POOL FILLED — DRAWING 1ST &amp; 2ND WINNERS...
              </div>
              <div className="w-10 h-10 rounded-full bg-slate-950 text-[#F5B82E] font-black font-mono-num text-base flex items-center justify-center border-2 border-white">
                {drumDisplay}
              </div>
            </div>
          )}

          {round.status === "settled" && (
            <div className="rounded-md bg-gradient-to-r from-emerald-600 via-emerald-500 to-amber-500 text-white p-3 flex flex-wrap items-center justify-between gap-2 shadow-lg">
              <div className="flex items-center gap-2 font-black text-xs sm:text-sm">
                <Trophy className="w-4 h-4 text-yellow-200" />
                ROUND SETTLED!
              </div>
              <div className="flex items-center gap-2 font-mono-num text-xs font-black">
                <span className="px-2 py-1 rounded bg-slate-950 text-amber-300">
                  🥇 #{round.firstNumber} ({formatEtb(tpl.firstPrizeIfFull)})
                </span>
                <span className="px-2 py-1 rounded bg-slate-950 text-slate-200">
                  🥈 #{round.secondNumber} ({formatEtb(tpl.secondPrizeIfFull)})
                </span>
              </div>
            </div>
          )}

          {/* 1-50 INTERACTIVE NUMBER GRID */}
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
            {Array.from({ length: 50 }, (_, i) => i + 1).map((num) => {
              const isMine = mySet.has(num);
              const isTaken = takenSet.has(num);
              const isStaged = stagedSet.has(num);
              const isFirst = round.status === "settled" && round.firstNumber === num;
              const isSecond = round.status === "settled" && round.secondNumber === num;

              let cls =
                "bg-slate-100 hover:bg-amber-100 text-slate-900 border-slate-300 dark:bg-[#141B2D] dark:hover:bg-[#1E2740] dark:text-slate-100 dark:border-white/10";
              if (isFirst) {
                cls = "bg-[#F5B82E] text-slate-950 border-white ring-2 ring-amber-300 font-black scale-105 shadow-lg";
              } else if (isSecond) {
                cls = "bg-sky-400 text-slate-950 border-white ring-2 ring-sky-200 font-black scale-105 shadow-lg";
              } else if (isMine) {
                cls = "bg-emerald-500 text-slate-950 border-emerald-300 font-black";
              } else if (isTaken) {
                cls = "bg-slate-200/60 text-slate-400 border-slate-200 dark:bg-black/40 dark:text-slate-600 dark:border-white/[0.04] cursor-not-allowed";
              } else if (isStaged) {
                cls = "bg-amber-400 text-slate-950 border-amber-200 font-black shadow";
              }

              return (
                <button
                  key={num}
                  disabled={isTaken || round.status !== "lobby"}
                  onClick={() => toggleNumber(num)}
                  className={`relative h-10 sm:h-11 rounded border font-mono-num text-xs sm:text-sm font-bold flex items-center justify-center transition ${cls}`}
                >
                  {num}
                  {isFirst && <span className="absolute -top-1.5 -right-1 text-[9px] bg-slate-950 text-amber-300 px-1 rounded">1st</span>}
                  {isSecond && <span className="absolute -top-1.5 -right-1 text-[9px] bg-slate-950 text-sky-200 px-1 rounded">2nd</span>}
                </button>
              );
            })}
          </div>

          {/* LEGEND */}
          <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-slate-500 dark:text-slate-400 pt-1">
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-slate-200 dark:bg-[#141B2D] border border-slate-400" /> Available</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-400" /> Selected</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-emerald-500" /> My Cards</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-black/40 border border-white/10" /> Sold</span>
          </div>
        </div>

        {/* RIGHT: TICKET CHECKOUT & MY CARDS */}
        <div className="space-y-3">
          <div className="rounded-md bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/10 p-3.5 sm:p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-[#F5B82E]" />
                Buy Lucky 50 Cards
              </div>
              <span className="text-[11px] font-mono-num font-bold text-slate-600 dark:text-slate-300">
                Bal: {formatEtb(walletSpendable)}
              </span>
            </div>

            {/* Quick Random Pick */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 3, 5, 10].map((cnt) => (
                <button
                  key={cnt}
                  disabled={round.status !== "lobby" || round.remainingCount === 0}
                  onClick={() => quickPick(cnt)}
                  className="px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-[#141B2D] dark:hover:bg-[#1E2740] border border-slate-200 dark:border-white/10 text-[11px] font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1 disabled:opacity-40"
                >
                  <Dices className="w-3 h-3 text-[#F5B82E]" />+{cnt}
                </button>
              ))}
              {stagedNumbers.length > 0 && (
                <button
                  onClick={() => setStagedNumbers([])}
                  className="ml-auto px-2.5 py-1.5 rounded text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline"
                >
                  Clear ({stagedNumbers.length})
                </button>
              )}
            </div>

            {/* Selected Pills */}
            <div className="min-h-[42px] rounded bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/[0.06] p-2 flex flex-wrap gap-1">
              {stagedNumbers.length === 0 ? (
                <span className="text-[11px] text-slate-500">Tap numbers 1–50 or use Random +1/+3/+5</span>
              ) : (
                stagedNumbers
                  .slice()
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <button
                      key={n}
                      onClick={() => toggleNumber(n)}
                      className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-mono-num text-[11px] font-black"
                    >
                      #{n} ×
                    </button>
                  ))
              )}
            </div>

            <button
              disabled={buying || stagedNumbers.length === 0 || round.status !== "lobby" || (luckyConfig !== null && !luckyConfig.enabled)}
              onClick={handleBuy}
              className="w-full py-3 rounded bg-gradient-to-r from-[#F5B82E] to-amber-500 hover:brightness-105 disabled:opacity-45 text-slate-950 font-black text-xs sm:text-sm shadow-md transition active:scale-[0.98]"
            >
              {luckyConfig && !luckyConfig.enabled
                ? "LUCKY 50 PAUSED BY ADMIN"
                : buying
                  ? "PURCHASING..."
                  : stagedNumbers.length === 0
                    ? "SELECT NUMBERS TO BUY"
                    : `BUY ${stagedNumbers.length} CARD${stagedNumbers.length > 1 ? "S" : ""} • ${formatEtb(totalCost)}`}
            </button>
            {luckyConfig?.rulesText && (
              <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                {luckyConfig.rulesText}
              </div>
            )}

            <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-white/[0.06]">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                Seed Hash: <span className="font-mono-num">{round.serverSeedHash.slice(0, 14)}…</span>
              </span>
              <span className="flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> {round.remainingCount} left
              </span>
            </div>
          </div>

          {/* MY ACTIVE CARDS IN THIS ROOM */}
          <div className="rounded-md bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/10 p-3.5 space-y-2 shadow-sm">
            <div className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                My Cards in Room
              </span>
              <span className="font-mono-num text-emerald-600 dark:text-emerald-400">
                {round.myNumbers.length} bought
              </span>
            </div>

            {round.myNumbers.length === 0 ? (
              <div className="text-[11px] text-slate-500">No cards bought yet in this round.</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {round.myNumbers.map((num) => {
                  const won1 = round.status === "settled" && round.firstNumber === num;
                  const won2 = round.status === "settled" && round.secondNumber === num;
                  return (
                    <span
                      key={num}
                      className={`px-2.5 py-1 rounded font-mono-num text-xs font-black border ${
                        won1
                          ? "bg-[#F5B82E] text-slate-950 border-white"
                          : won2
                            ? "bg-sky-400 text-slate-950 border-white"
                            : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35"
                      }`}
                    >
                      #{num} {won1 ? "🥇 60%" : won2 ? "🥈 20%" : ""}
                    </span>
                  );
                })}
              </div>
            )}

            {myHistory.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-white/[0.06] space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-500">Recent Tickets</div>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {myHistory.slice(0, 6).map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between text-[11px] font-mono-num text-slate-700 dark:text-slate-300"
                    >
                      <span>
                        {h.roomName.replace(" Lucky 50", "")} • <strong>#{h.cardNumber}</strong>
                      </span>
                      <span
                        className={
                          h.rank === 1
                            ? "text-amber-500 font-black"
                            : h.rank === 2
                              ? "text-sky-400 font-black"
                              : "text-slate-500"
                        }
                      >
                        {h.rank === 1
                          ? `1ST +${formatEtb(h.prize)}`
                          : h.rank === 2
                            ? `2ND +${formatEtb(h.prize)}`
                            : h.roundStatus}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
