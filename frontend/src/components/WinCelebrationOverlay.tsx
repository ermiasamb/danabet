"use client";

import { HiLoWinVfx } from "@/components/HiLoWinVfx";

export interface WinCelebrationState {
  id: number;
  amountText?: string;
  multiplierText?: string;
  showBanner?: boolean;
}

export function WinCelebrationOverlay({
  celebration,
  onDone,
}: {
  celebration: WinCelebrationState | null;
  onDone: () => void;
}) {
  return (
    <HiLoWinVfx
      celebration={celebration ? {
        id: celebration.id,
        amountText: celebration.amountText ?? "0.00 ETB",
        multiplierText: celebration.multiplierText,
        title: "CASHED OUT",
      } : null}
      onDone={onDone}
    />
  );
}
