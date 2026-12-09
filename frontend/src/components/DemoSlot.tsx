"use client";

import { useState } from "react";
import { RotateCcw, Sparkles, Flame, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, t, formatEtb } from "@/lib/i18n";

type SymbolId = "SUN" | "CROWN" | "COFFEE" | "TEFF" | "LION" | "STAR";

const SYMBOL_UI: Record<SymbolId, { icon: string; mult: string; bg: string; text: string }> = {
  SUN: {
    icon: "☀️",
    mult: "250x",
    bg: "from-amber-100 to-orange-50 dark:from-amber-500/20 dark:to-orange-500/10 border-amber-300 dark:border-amber-400/30",
    text: "text-amber-700 dark:text-amber-300",
  },
  CROWN: {
    icon: "👑",
    mult: "80x",
    bg: "from-yellow-100 to-amber-50 dark:from-yellow-500/20 dark:to-amber-500/10 border-yellow-300 dark:border-yellow-400/30",
    text: "text-yellow-700 dark:text-yellow-300",
  },
  COFFEE: {
    icon: "☕",
    mult: "25x",
    bg: "from-orange-100 to-amber-50 dark:from-orange-500/20 dark:to-amber-900/20 border-orange-300 dark:border-orange-400/30",
    text: "text-orange-700 dark:text-orange-300",
  },
  TEFF: {
    icon: "🌾",
    mult: "12x",
    bg: "from-lime-100 to-emerald-50 dark:from-lime-500/20 dark:to-emerald-900/20 border-lime-300 dark:border-lime-400/30",
    text: "text-lime-700 dark:text-lime-300",
  },
  LION: {
    icon: "🦁",
    mult: "8x",
    bg: "from-amber-100 to-stone-100 dark:from-amber-600/20 dark:to-stone-900/20 border-amber-300 dark:border-amber-500/30",
    text: "text-amber-700 dark:text-amber-400",
  },
  STAR: {
    icon: "⭐",
    mult: "6x",
    bg: "from-sky-100 to-indigo-50 dark:from-sky-500/20 dark:to-indigo-900/20 border-sky-300 dark:border-sky-400/30",
    text: "text-sky-700 dark:text-sky-300",
  },
};

const INITIAL_GRID: SymbolId[][] = [
  ["COFFEE", "LION", "STAR"],
  ["SUN", "CROWN", "SUN"],
  ["TEFF", "STAR", "COFFEE"],
];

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
  const [grid, setGrid] = useState<SymbolId[][]>(INITIAL_GRID);
  const [betAmount, setBetAmount] = useState(500);
  const [spinning, setSpinning] = useState(false);
  const [lastWin, setLastWin] = useState<{ winAmount: number; multiplier: number; winType: string | null } | null>(null);

  const handleSpin = async () => {
    setSpinning(true);
    try {
      const res = await apiFetch<{
        grid: SymbolId[][];
        winAmount: number;
        multiplier: number;
        winType: string | null;
        balanceAfter: number;
      }>("/games/demo-slot/spin", {
        method: "POST",
        token,
        body: JSON.stringify({ betAmount }),
      });
      setGrid(res.grid);
      setLastWin({ winAmount: res.winAmount, multiplier: res.multiplier, winType: res.winType });
      onDemoBalanceUpdate(res.balanceAfter);
      if (res.winAmount > 0) {
        onToast(`DEMO WIN! +${formatEtb(res.winAmount)} (${res.winType})`);
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setSpinning(false);
    }
  };

  const handleReset = async () => {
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

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Clear DEMO Isolation Notice */}
      <div className="rounded-md bg-amber-50 dark:bg-gradient-to-r dark:from-amber-500/15 dark:via-amber-500/5 dark:to-transparent border border-amber-300 dark:border-amber-500/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-black text-[11px] tracking-wider">
            <ShieldAlert className="w-3.5 h-3.5" />
            {t(locale, "demoMode")}
          </span>
          <span className="text-xs text-amber-900 dark:text-amber-100/90 font-medium">{t(locale, "demoLabel")}</span>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-amber-700 dark:text-amber-300/80 font-bold">{t(locale, "balance")}</div>
          <div className="text-base font-black text-slate-900 dark:text-white font-mono-num">{formatEtb(demoBalance)}</div>
        </div>
      </div>

      {/* Cabinet */}
      <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-6 shadow-sm dark:shadow-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-[#F5B82E] uppercase tracking-wider mb-1">
              <Flame className="w-3.5 h-3.5" /> Danabet Originals
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              {t(locale, "slotTitle")}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t(locale, "slotSubtitle")}</p>
          </div>
          <button
            onClick={handleReset}
            className="text-xs px-3.5 py-2 rounded bg-slate-100 hover:bg-slate-200 dark:bg-[#141B2D] dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-white/10 flex items-center gap-1.5 font-semibold transition"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" />
            {t(locale, "resetDemo")}
          </button>
        </div>

        {/* Reels Window */}
        <div className="relative bg-slate-100 dark:bg-[#07090F] rounded-md p-4 sm:p-5 border border-slate-200 dark:border-white/[0.08] space-y-2.5 shadow-inner">
          {grid.map((row, rIdx) => {
            const isPayline = rIdx === 1;
            return (
              <div
                key={rIdx}
                className={`relative grid grid-cols-3 gap-3 p-2.5 rounded-md transition-all ${
                  isPayline
                    ? "bg-amber-50/90 dark:bg-gradient-to-r dark:from-[#1A2236] dark:via-[#202940] dark:to-[#1A2236] border-2 border-amber-500 dark:border-[#F5B82E] shadow-md"
                    : "opacity-55 dark:opacity-40 scale-[0.98]"
                }`}
              >
                {isPayline && (
                  <span className="hidden sm:inline-block absolute -left-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-[#F5B82E] text-slate-950 font-black text-[9px] shadow">
                    PAY
                  </span>
                )}
                {row.map((sym, cIdx) => {
                  const info = SYMBOL_UI[sym];
                  return (
                    <div
                      key={cIdx}
                      className={`h-24 rounded bg-gradient-to-b ${info.bg} border flex flex-col items-center justify-center transition-transform ${
                        spinning ? "animate-pulse scale-95" : "scale-100"
                      }`}
                    >
                      <span className="text-4xl drop-shadow">{info.icon}</span>
                      <span className={`text-[10px] font-extrabold mt-1 tracking-wider ${info.text}`}>{sym}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Stake & Last Win */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50 dark:bg-[#141B2D]/70 p-4 rounded-md border border-slate-200 dark:border-white/[0.06]">
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 font-semibold">{t(locale, "betAmount")}</div>
            <div className="flex flex-wrap gap-2">
              {[100, 500, 1000, 2500, 5000].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setBetAmount(amt)}
                  className={`px-3 py-1.5 rounded text-xs font-bold border font-mono-num transition ${
                    betAmount === amt
                      ? "bg-[#F5B82E] text-slate-950 border-[#F5B82E] shadow"
                      : "bg-white dark:bg-[#090C14] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/20"
                  }`}
                >
                  {amt / 100} ETB
                </button>
              ))}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 font-semibold">{t(locale, "lastWin")}</div>
            <div className={`text-2xl font-black font-mono-num ${lastWin && lastWin.winAmount > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-slate-700 dark:text-slate-300"}`}>
              {lastWin ? formatEtb(lastWin.winAmount) : "0.00 ETB"}
            </div>
            {lastWin?.winType && (
              <div className="text-[11px] font-bold text-amber-600 dark:text-[#F5B82E]">{lastWin.winType} ({lastWin.multiplier}x)</div>
            )}
          </div>
        </div>

        {/* Spin CTA */}
        <button
          disabled={spinning}
          onClick={handleSpin}
          className="w-full py-3.5 rounded-md bg-gradient-to-r from-[#F5B82E] via-amber-400 to-[#F5B82E] hover:brightness-105 active:scale-[0.99] disabled:opacity-50 text-slate-950 font-black text-base tracking-wide shadow-md transition flex items-center justify-center gap-2"
        >
          <Sparkles className="w-5 h-5" />
          {spinning ? t(locale, "spinning") : `${t(locale, "spin")} • ${betAmount / 100} ETB`}
        </button>

        {/* Paytable */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-3 border-t border-slate-200 dark:border-white/[0.06] text-center">
          {(Object.keys(SYMBOL_UI) as SymbolId[]).map((k) => (
            <div key={k} className="bg-slate-50 dark:bg-[#141B2D]/70 border border-slate-200 dark:border-white/[0.06] rounded py-2 px-1">
              <div className="text-lg">{SYMBOL_UI[k].icon}</div>
              <div className="text-[10px] font-bold text-slate-700 dark:text-slate-300">{k}</div>
              <div className={`text-[11px] font-black font-mono-num ${SYMBOL_UI[k].text}`}>{SYMBOL_UI[k].mult}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
