"use client";

import { useEffect, useRef } from "react";
import { Trophy } from "lucide-react";

export interface HiLoWinVfxState {
  id: string | number;
  amountText: string;
  multiplierText?: string;
  title?: string;
  detail?: string;
}

export function HiLoWinVfx({
  celebration,
  onDone,
  durationMs = 3200,
}: {
  celebration: HiLoWinVfxState | null;
  onDone: () => void;
  durationMs?: number;
}) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(() => onDoneRef.current(), durationMs);
    return () => window.clearTimeout(timer);
  }, [celebration?.id, durationMs]);

  if (!celebration) return null;

  return (
    <div
      key={celebration.id}
      className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center overflow-hidden p-4"
      aria-live="assertive"
      aria-atomic="true"
    >
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-400/15 blur-3xl animate-pulse" />
      <div
        role="status"
        onClick={onDone}
        className="animate-hilo-win-pop pointer-events-auto relative max-w-[min(92vw,420px)] cursor-pointer rounded-2xl border-2 border-[#F7C348] bg-gradient-to-b from-[#0C3B2B]/95 via-[#07241A]/95 to-[#04150F]/95 px-7 py-5 text-center shadow-[0_0_45px_rgba(247,195,72,0.55)] backdrop-blur-xl sm:px-10 sm:py-7"
      >
        <span className="pointer-events-none absolute -left-2 -top-2 h-2.5 w-2.5 rounded-full bg-[#F7C348] animate-ping" />
        <span className="pointer-events-none absolute -right-2 -top-3 h-2 w-2 rounded-full bg-emerald-300 animate-ping [animation-delay:-.4s]" />
        <span className="pointer-events-none absolute -bottom-2 -right-2 h-2.5 w-2.5 rounded-full bg-[#F7C348] animate-ping [animation-delay:-.8s]" />
        <span className="pointer-events-none absolute -bottom-2 -left-3 h-2 w-2 rounded-full bg-amber-200 animate-ping [animation-delay:-1.2s]" />
        <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full border border-[#F7C348]/50 bg-[#F7C348]/15 text-[#F7C348] shadow-[0_0_24px_rgba(247,195,72,.28)]">
          <Trophy className="h-5 w-5" />
        </div>
        <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#F7C348]/50 bg-[#F7C348]/20 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-[#F7C348]">
          {celebration.title ?? "WINNER"}
        </div>
        <div className="font-mono-num text-2xl font-black text-[#F7C348] drop-shadow sm:text-3xl">
          +{celebration.amountText}
        </div>
        {celebration.multiplierText && (
          <div className="mt-1 font-mono-num text-xs font-extrabold text-emerald-300 sm:text-sm">
            {celebration.multiplierText}
          </div>
        )}
        {celebration.detail && <div className="mt-1.5 text-[10px] text-slate-300/80">{celebration.detail}</div>}
        <div className="mt-2 text-[9px] font-semibold text-slate-400">Tap to continue</div>
      </div>
    </div>
  );
}
