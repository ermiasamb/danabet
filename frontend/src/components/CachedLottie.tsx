"use client";

import React, { useEffect, useRef } from "react";
import lottie, { AnimationItem } from "lottie-web";
import { lottieCache } from "@/lib/lottieCache";

export interface CachedLottieProps {
  src: string;
  loop?: boolean;
  autoplay?: boolean;
  onComplete?: () => void;
  className?: string;
  style?: React.CSSProperties;
  renderer?: "svg" | "canvas";
  /**
   * Stagger initial frame (pass "random" for organic multi-tile chests,
   * or a specific frame index).
   */
  initialFrameOffset?: number | "random";
  /**
   * When loop=false, freeze cleanly on the final frame (e.g. frame 44) after completion.
   */
  holdLastFrame?: boolean;
  /**
   * Playback speed multiplier (default 1).
   */
  speed?: number;
}

export const CachedLottie = React.memo(function CachedLottie({
  src,
  loop = true,
  autoplay = true,
  onComplete,
  className = "",
  style,
  renderer = "canvas",
  initialFrameOffset,
  holdLastFrame = false,
  speed = 1,
}: CachedLottieProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return;

    const mountAnimation = (rawJson: Record<string, unknown>) => {
      if (cancelled || !containerRef.current) return;

      // Destroy any previous instance cleanly before mounting
      if (animRef.current) {
        animRef.current.destroy();
        animRef.current = null;
      }

      const anim = lottie.loadAnimation({
        container: containerRef.current,
        renderer,
        loop,
        autoplay: initialFrameOffset !== undefined ? false : autoplay,
        animationData: lottieCache.cloneData(rawJson),
        rendererSettings:
          renderer === "canvas"
            ? {
                preserveAspectRatio: "xMidYMid meet",
                clearCanvas: true,
              }
            : {
                preserveAspectRatio: "xMidYMid meet",
              },
      });

      animRef.current = anim;

      if (speed !== 1) {
        anim.setSpeed(speed);
      }

      const applyInitialOffset = () => {
        if (cancelled) return;
        if (initialFrameOffset !== undefined) {
          const total = Math.max(1, Math.floor(anim.totalFrames || 60));
          const startFrame =
            initialFrameOffset === "random"
              ? Math.floor(Math.random() * total)
              : Math.min(total - 1, Math.max(0, initialFrameOffset));
          if (autoplay) {
            anim.goToAndPlay(startFrame, true);
          } else {
            anim.goToAndStop(startFrame, true);
          }
        }
      };

      const handleComplete = () => {
        if (cancelled) return;
        if (holdLastFrame && !loop) {
          const lastFrame = Math.max(0, Math.floor(anim.totalFrames || 1) - 1);
          anim.goToAndStop(lastFrame, true);
        }
        onCompleteRef.current?.();
      };

      anim.addEventListener("DOMLoaded", applyInitialOffset);
      anim.addEventListener("loaded_images", applyInitialOffset);
      anim.addEventListener("complete", handleComplete);

      // If DOMLoaded fired synchronously (common for canvas renderer with inline data)
      if (initialFrameOffset !== undefined && anim.totalFrames > 0) {
        applyInitialOffset();
      }
    };

    const cached = lottieCache.getSync(src);
    if (cached) {
      mountAnimation(cached);
    } else {
      lottieCache
        .get(src)
        .then((json) => {
          if (!cancelled) mountAnimation(json);
        })
        .catch(() => {
          /* ignore softly if asset unavailable */
        });
    }

    return () => {
      cancelled = true;
      if (animRef.current) {
        animRef.current.destroy();
        animRef.current = null;
      }
    };
  }, [src, loop, autoplay, renderer, initialFrameOffset, holdLastFrame, speed]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={style}
      aria-hidden="true"
    />
  );
});
