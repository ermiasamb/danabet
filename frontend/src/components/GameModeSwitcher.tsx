"use client";

import { Gamepad2, Wallet } from "lucide-react";
import { formatEtb } from "@/lib/i18n";

type Mode = "demo" | "real";

export function GameModeSwitcher({
  mode,
  onChange,
  demoBalance,
  walletSpendable,
  token,
  disabled = false,
  allowedModes = ["demo", "real"],
  onRequireAuth,
}: {
  mode: Mode;
  onChange: (mode: Mode) => void;
  demoBalance: number;
  walletSpendable: number;
  token: string | null;
  disabled?: boolean;
  allowedModes?: Mode[];
  onRequireAuth: () => void;
}) {
  const displayMode = allowedModes.includes(mode) ? mode : allowedModes[0];
  const select = (next: Mode) => {
    if (disabled || !allowedModes.includes(next)) return;
    if (next === "real" && !token) {
      onRequireAuth();
      return;
    }
    onChange(next);
  };

  return (
    <div className="flex w-full items-center justify-end gap-3 animate-data-reveal">
      <span className="hidden text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400 sm:inline">Play mode</span>
      <div role="group" aria-label="Choose demo or real wallet play" className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm dark:border-white/10 dark:bg-[#11182d]">
        <button
          type="button"
          disabled={disabled || !allowedModes.includes("demo")}
          aria-pressed={displayMode === "demo"}
          onClick={() => select("demo")}
          className={`flex items-center gap-1.5 px-3 py-2 text-[11px] font-black transition disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 ${displayMode === "demo" ? "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}
        >
          <Gamepad2 className="h-4 w-4" /> <span>Demo</span><span className="hidden font-mono-num sm:inline">{formatEtb(demoBalance)}</span>
        </button>
        <button
          type="button"
          disabled={disabled || !allowedModes.includes("real")}
          aria-pressed={displayMode === "real"}
          onClick={() => select("real")}
          className={`flex items-center gap-1.5 px-3 py-2 text-[11px] font-black transition disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 ${displayMode === "real" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}
        >
          <Wallet className="h-4 w-4" /> <span>Real wallet</span><span className="hidden font-mono-num sm:inline">{formatEtb(walletSpendable)}</span>
        </button>
      </div>
    </div>
  );
}
