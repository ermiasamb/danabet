"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import { Grid3X3, Sparkles, Clock, ShieldCheck, Wand2, Trash2, Ticket } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { slotAudio } from "@/lib/slotAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";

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
  lastSettled: {
    id: string;
    drawnNumbers: number[];
    serverSeedHash: string;
    serverSeed: string | null;
    settledAt: string | null;
  } | null;
  myTickets: Array<{
    id: string;
    roundId: string;
    mode: "demo" | "real";
    betAmount: number;
    picks: number[];
    matchesCount: number;
    multiplier: number;
    payoutAmount: number;
    status: "pending" | "won" | "lost";
    createdAt: string;
  }>;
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
  const [mode, setMode] = useState<"demo" | "real">("demo");
  const [betAmount, setBetAmount] = useState<number>(1000);
  const [picks, setPicks] = useState<number[]>([7, 14, 21, 35, 55]);
  const [busy, setBusy] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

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
    socket.on("keno:settled", () => {
      slotAudio.playReelStop(1, true);
      loadRooms();
      if (token) onWalletRefresh();
    });
    socket.on("keno:round_created", () => loadRooms());
    socket.on("keno:ticket_placed", () => loadRooms());
    return () => {
      socket.disconnect();
    };
  }, [loadRooms, token, onWalletRefresh]);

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

  const drawnSet = useMemo(
    () => new Set(activeRoom?.lastSettled?.drawnNumbers ?? []),
    [activeRoom?.lastSettled],
  );

  const toggleNumber = (n: number) => {
    setPicks((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n);
      if (prev.length >= 10) {
        onToast("Maximum 10 spots per Keno ticket", true);
        return prev;
      }
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  const quickPick = (count = 6) => {
    const pool = Array.from({ length: 80 }, (_, i) => i + 1);
    const chosen: number[] = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      chosen.push(pool[idx]);
      pool.splice(idx, 1);
    }
    setPicks(chosen.sort((a, b) => a - b));
  };

  const handlePlaceTicket = async () => {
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
      const res = await apiFetch<{ ticketId: string; balanceAfter?: number }>("/keno/tickets", {
        method: "POST",
        token,
        body: JSON.stringify({
          roundId: activeRoom.round.id,
          mode,
          betAmount,
          picks,
        }),
      });
      slotAudio.playReelStop(0, false);
      if (mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance - betAmount);
      } else {
        await onWalletRefresh();
      }
      await loadRooms();
      onToast(`Keno ticket placed (${picks.length} spots • ${formatEtb(betAmount)})!`);
      setConfetti(false);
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

  return (
    <div className="space-y-4">
      <ConfettiCannon active={confetti} />

      {/* Header & Room Selector */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 mr-2">
            <Grid3X3 className="w-4 h-4 text-[#F5B82E]" />
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
              Quick Draw Keno (1–80)
            </span>
          </div>
          {rooms.map((r) => (
            <button
              key={r.template.id}
              onClick={() => setSelectedTplId(r.template.id)}
              className={`px-3 py-1.5 rounded text-xs font-bold border transition ${
                activeRoom?.template.id === r.template.id
                  ? "bg-[#F5B82E] border-amber-400 text-slate-950 shadow-sm"
                  : "bg-slate-100 dark:bg-[#07090F] border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300"
              }`}
            >
              {r.template.name}
              <span className="ml-1.5 text-[10px] opacity-75">({r.template.drawIntervalSec}s)</span>
            </button>
          ))}
        </div>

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

      {activeRoom && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 1-80 Board */}
          <div className="lg:col-span-8 space-y-3">
            <div className="rounded-xl border-2 border-amber-500/25 bg-gradient-to-br from-[#080D18] to-[#11192E] p-4 sm:p-5 space-y-4 shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-amber-300 font-bold">
                  <Clock className="w-4 h-4" />
                  <span>Next 20-Ball Draw in:</span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 font-mono-num text-sm">
                    {countdownSec}s
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => quickPick(6)}
                    className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold inline-flex items-center gap-1"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[#F5B82E]" />
                    Quick Pick 6
                  </button>
                  <button
                    onClick={() => setPicks([])}
                    className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-slate-300 font-bold inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-10 gap-1.5 sm:gap-2">
                {Array.from({ length: 80 }, (_, idx) => {
                  const num = idx + 1;
                  const picked = picks.includes(num);
                  const drawn = drawnSet.has(num);
                  const hit = picked && drawn;

                  return (
                    <button
                      key={num}
                      onClick={() => toggleNumber(num)}
                      className={`h-9 sm:h-10 rounded font-mono-num text-xs sm:text-sm font-black border transition ${
                        hit
                          ? "bg-emerald-500 text-slate-950 border-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.7)]"
                          : picked
                            ? "bg-[#F5B82E] text-slate-950 border-amber-200 shadow-sm"
                            : drawn
                              ? "bg-sky-500/25 text-sky-300 border-sky-400/50"
                              : "bg-[#151F35] hover:bg-[#1E2B48] text-slate-200 border-white/10"
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-2 border-t border-white/10">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Commit Hash: <code className="font-mono">{activeRoom.round.serverSeedHash.slice(0, 18)}…</code>
                </span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F5B82E]" /> Picked</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-sky-500/60" /> Last Drawn</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Match</span>
                </div>
              </div>
            </div>

            {activeRoom.lastSettled && (
              <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Last Settled Draw (20 Balls • RTP {((config?.targetRtpBps ?? 9500) / 100).toFixed(2)}%)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeRoom.lastSettled.drawnNumbers.map((n) => (
                    <span
                      key={n}
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono-num font-black ${
                        picks.includes(n)
                          ? "bg-emerald-500 text-slate-950"
                          : "bg-slate-100 dark:bg-[#07090F] text-slate-800 dark:text-amber-300 border border-slate-300 dark:border-white/10"
                      }`}
                    >
                      {n}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Ticket & Paytable Sidebar */}
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-4 space-y-4 shadow-sm">
              <div>
                <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  <span>Ticket Stake ({mode.toUpperCase()})</span>
                  <span className="font-mono-num text-amber-600 dark:text-[#F5B82E]">{formatEtb(betAmount)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {chipAmounts.map((amt) => (
                    <button
                      key={amt}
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

              {/* Dynamic Hypergeometric Paytable */}
              <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-white/10 rounded p-3 space-y-1.5">
                <div className="flex justify-between text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <span>Paytable ({picks.length} Spots)</span>
                  <span>Multiplier</span>
                </div>
                {Object.keys(currentPaytable).length === 0 ? (
                  <div className="text-xs text-slate-400">Pick 1–10 numbers to view payouts</div>
                ) : (
                  <div className="space-y-1 text-xs">
                    {Object.entries(currentPaytable).map(([hits, mult]) => (
                      <div key={hits} className="flex justify-between font-mono-num">
                        <span className="text-slate-700 dark:text-slate-300">{hits} Hits</span>
                        <span className="font-black text-emerald-500">
                          {mult}x ({formatEtb(Math.floor(betAmount * mult))})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                disabled={busy || picks.length === 0}
                onClick={handlePlaceTicket}
                className="w-full py-3.5 rounded-md bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg transition flex items-center justify-center gap-2"
              >
                <Ticket className="w-4 h-4" />
                Place Keno Ticket ({formatEtb(betAmount)})
              </button>
            </div>

            {activeRoom.myTickets.length > 0 && (
              <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-lg p-3.5 space-y-2 shadow-sm">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#F5B82E]" />
                  My Keno Tickets
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 text-xs">
                  {activeRoom.myTickets.map((t) => (
                    <div key={t.id} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="truncate text-slate-600 dark:text-slate-300 font-mono-num">
                        [{t.picks.join(",")}]
                      </div>
                      <div className="shrink-0 font-mono-num font-bold">
                        {t.status === "pending" ? (
                          <span className="text-amber-400">Pending</span>
                        ) : t.status === "won" ? (
                          <span className="text-emerald-500">+{formatEtb(t.payoutAmount)} ({t.matchesCount}✓)</span>
                        ) : (
                          <span className="text-slate-400">{t.matchesCount}✓ Lost</span>
                        )}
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
