"use client";

import { useEffect, useRef } from "react";
import { CachedLottie } from "@/components/CachedLottie";
import { LOTTIE_ASSETS } from "@/lib/lottieCache";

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
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!celebration) return;
    // Safety fallback in case browser tab throttles animation frames
    const timer = window.setTimeout(() => {
      onDoneRef.current();
    }, 3400);
    return () => window.clearTimeout(timer);
  }, [celebration]);

  if (!celebration) return null;

  const showBanner = celebration.showBanner !== false;

  return (
    <div
      key={celebration.id}
      className="fixed inset-0 z-[90] pointer-events-none overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Big Win 3D Banner centered above the play area */}
      {showBanner && (
        <div className="absolute top-[11%] sm:top-[13%] left-1/2 -translate-x-1/2 w-[min(90vw,460px)] flex flex-col items-center">
          <div className="w-full aspect-[500/320]">
            <CachedLottie
              src={LOTTIE_ASSETS.BIG_WIN_BANNER}
              loop={false}
              autoplay
              renderer="canvas"
              className="w-full h-full drop-shadow-[0_12px_32px_rgba(245,184,46,0.55)]"
            />
          </div>
          {(celebration.amountText || celebration.multiplierText) && (
            <div className="-mt-4 px-5 py-1.5 rounded-full bg-slate-950/85 border border-amber-400/70 shadow-2xl backdrop-blur-md flex items-center gap-2">
              {celebration.multiplierText && (
                <span className="text-sm sm:text-base font-black font-mono-num text-emerald-400">
                  {celebration.multiplierText}
                </span>
              )}
              {celebration.amountText && (
                <span className="text-sm sm:text-base font-black font-mono-num text-[#F5B82E]">
                  +{celebration.amountText}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Ethiopian 100 & 200 Birr banknotes + golden coins fountain anchored bottom-center */}
      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[min(98vw,600px)] h-[min(78vh,640px)]">
        <CachedLottie
          src={LOTTIE_ASSETS.ETHIOPIA_BIRR_COINS}
          loop={false}
          autoplay
          renderer="canvas"
          onComplete={onDone}
          className="w-full h-full"
        />
      </div>
    </div>
  );
}
