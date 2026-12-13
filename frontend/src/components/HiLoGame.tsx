"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  SkipForward,
  Coins,
  ShieldCheck,
  Volume2,
  VolumeX,
  Sparkles,
  RotateCcw,
  Trophy,
  Crown,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, formatEtb } from "@/lib/i18n";
import { slotAudio } from "@/lib/slotAudio";
import { gameAudio } from "@/lib/gameAudio";
import { ConfettiCannon } from "@/components/ConfettiCannon";

type HiLoSuit = "S" | "H" | "D" | "C";

interface HiLoCard {
  rank: number;
  label: string;
  suit: HiLoSuit;
}

interface HiLoSessionState {
  id: string;
  mode: "demo" | "real";
  betAmount: number;
  status: "active" | "cashed_out" | "lost";
  currentCard: HiLoCard;
  odds: {
    highMultiplier: number | null;
    lowMultiplier: number | null;
    equalMultiplier: number;
    highChancePct: number;
    lowChancePct: number;
    equalChancePct: number;
  };
  stepIndex: number;
  skipsUsed: number;
  skipsRemaining: number;
  multiplier: number;
  payoutPreview: number;
  payoutAmount: number;
  canCashout: boolean;
  history: Array<{
    type: "deal" | "win" | "equal" | "loss" | "skip";
    choice?: string;
    multiplier?: number;
    card: HiLoCard;
  }>;
  serverSeedHash: string;
  serverSeed: string | null;
  balanceAfter?: number;
  stepOutcome?: "win" | "equal" | "loss" | "skip";
}

interface HiLoPublicConfig {
  enabled: boolean;
  targetRtpBps: number;
  equalMultiplierBps: number;
  minBetSantim: number;
  maxBetSantim: number;
  maxSkips: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
}

interface OutgoingGhost {
  key: number;
  card: HiLoCard;
  kind: "trail" | "skip";
}

interface CashoutOverlayData {
  payoutAmount: number;
  multiplier: number;
}

const STAKE_CHIPS = [1000, 2000, 5000, 10000, 20000, 50000, 100000]; // 10..1000 ETB

function suitSymbol(suit: HiLoSuit) {
  if (suit === "H") return "♥";
  if (suit === "D") return "♦";
  if (suit === "C") return "♣";
  return "♠";
}

function isRedSuit(suit: HiLoSuit) {
  return suit === "H" || suit === "D";
}

/** Exact vector paths matching suits.svg */
function SuitIcon({
  suit,
  className = "w-4 h-4",
}: {
  suit: HiLoSuit;
  className?: string;
}) {
  const fill = isRedSuit(suit) ? "#DC2626" : "#18181B";
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      {suit === "S" && (
        <path
          fill={fill}
          d="M32 6C32 6 10 28 10 40c0 8.5 6.8 14 14 14 3.5 0 6.2-1.4 7.5-3.4L27 60h10l-4.5-9.4c1.3 2 4 3.4 7.5 3.4 7.2 0 14-5.5 14-14C54 28 32 6 32 6z"
        />
      )}
      {suit === "H" && (
        <path
          fill={fill}
          d="M32 56S8 40.5 8 22.5C8 14.5 14.2 8 22 8c4.6 0 8.7 2.3 10 5.8C33.3 10.3 37.4 8 42 8c7.8 0 14 6.5 14 14.5C56 40.5 32 56 32 56z"
        />
      )}
      {suit === "C" && (
        <path
          fill={fill}
          d="M32 8c-6.6 0-12 5.4-12 12 0 3.2 1.3 6.1 3.4 8.3-1.4-.5-2.9-.8-4.4-.8-6.6 0-12 5.4-12 12s5.4 12 12 12c4.4 0 8.2-2.4 10.3-5.9L26 58h12l-3.3-12.4c2.1 3.5 5.9 5.9 10.3 5.9 6.6 0 12-5.4 12-12s-5.4-12-12-12c-1.5 0-3 .3-4.4.8 2.1-2.2 3.4-5.1 3.4-8.3 0-6.6-5.4-12-12-12z"
        />
      )}
      {suit === "D" && (
        <path fill={fill} d="M32 6L12 32l20 26 20-26L32 6z" />
      )}
    </svg>
  );
}

/** Exact Gold Filigree Card Back matching card-back.svg */
function CardBackArt({ className = "w-full h-full" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 220 310"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="hiloEmeraldBack" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0D3B2C" />
          <stop offset="100%" stopColor="#051B14" />
        </linearGradient>
        <linearGradient id="hiloGoldFoil" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FCE181" />
          <stop offset="50%" stopColor="#E5A93B" />
          <stop offset="100%" stopColor="#B87A14" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="216"
        height="306"
        rx="16"
        fill="url(#hiloEmeraldBack)"
        stroke="url(#hiloGoldFoil)"
        strokeWidth="3"
      />
      <rect
        x="12"
        y="12"
        width="196"
        height="286"
        rx="10"
        fill="none"
        stroke="url(#hiloGoldFoil)"
        strokeWidth="1.5"
        strokeDasharray="4 3"
      />
      <rect
        x="20"
        y="20"
        width="180"
        height="270"
        rx="8"
        fill="none"
        stroke="url(#hiloGoldFoil)"
        strokeWidth="1"
      />
      <circle cx="32" cy="32" r="3.5" fill="url(#hiloGoldFoil)" opacity="0.85" />
      <circle cx="188" cy="32" r="3.5" fill="url(#hiloGoldFoil)" opacity="0.85" />
      <circle cx="32" cy="278" r="3.5" fill="url(#hiloGoldFoil)" opacity="0.85" />
      <circle cx="188" cy="278" r="3.5" fill="url(#hiloGoldFoil)" opacity="0.85" />
      <circle
        cx="110"
        cy="155"
        r="42"
        fill="#07261C"
        stroke="url(#hiloGoldFoil)"
        strokeWidth="2"
      />
      <circle
        cx="110"
        cy="155"
        r="34"
        fill="none"
        stroke="url(#hiloGoldFoil)"
        strokeWidth="1"
        strokeDasharray="2 3"
      />
      <path
        d="M110 130 C110 130 92 148 92 158 C92 165 98 169 104 169 C106.5 169 108.5 168 109.5 166.5 L106 177 L114 177 L110.5 166.5 C111.5 168 113.5 169 116 169 C122 169 128 165 128 158 C128 148 110 130 110 130 Z"
        fill="url(#hiloGoldFoil)"
      />
    </svg>
  );
}

/** Normalized pip coordinates (x%, y%, inverted) inside the card pip field for ranks 2–10 */
const PIP_LAYOUTS: Record<number, Array<[number, number, boolean?]>> = {
  2: [
    [50, 16, false],
    [50, 84, true],
  ],
  3: [
    [50, 16, false],
    [50, 50, false],
    [50, 84, true],
  ],
  4: [
    [28, 16, false],
    [72, 16, false],
    [28, 84, true],
    [72, 84, true],
  ],
  5: [
    [28, 16, false],
    [72, 16, false],
    [50, 50, false],
    [28, 84, true],
    [72, 84, true],
  ],
  6: [
    [28, 16, false],
    [72, 16, false],
    [28, 50, false],
    [72, 50, false],
    [28, 84, true],
    [72, 84, true],
  ],
  7: [
    [28, 16, false],
    [72, 16, false],
    [50, 33, false],
    [28, 50, false],
    [72, 50, false],
    [28, 84, true],
    [72, 84, true],
  ],
  8: [
    [28, 16, false],
    [72, 16, false],
    [50, 33, false],
    [28, 50, false],
    [72, 50, false],
    [50, 67, true],
    [28, 84, true],
    [72, 84, true],
  ],
  9: [
    [28, 14, false],
    [72, 14, false],
    [28, 38, false],
    [72, 38, false],
    [50, 50, false],
    [28, 62, true],
    [72, 62, true],
    [28, 86, true],
    [72, 86, true],
  ],
  10: [
    [28, 14, false],
    [72, 14, false],
    [50, 26, false],
    [28, 38, false],
    [72, 38, false],
    [28, 62, true],
    [72, 62, true],
    [50, 74, true],
    [28, 86, true],
    [72, 86, true],
  ],
};

function PlayingCardFace({
  card,
  glowState = "default",
  compact = false,
}: {
  card: HiLoCard;
  glowState?: "default" | "win" | "loss" | "equal";
  compact?: boolean;
}) {
  const red = isRedSuit(card.suit);
  const inkColor = red ? "#DC2626" : "#18181B";
  const pips = PIP_LAYOUTS[card.rank];

  const borderGlowClass =
    glowState === "loss"
      ? "border-[#E14938] ring-2 ring-[#E14938]/70 shadow-[0_0_32px_rgba(225,73,56,0.58),0_20px_48px_rgba(0,0,0,0.78)]"
      : glowState === "win"
        ? "border-[#16A366] ring-2 ring-[#16A366]/60 shadow-[0_0_28px_rgba(22,163,102,0.45),0_20px_48px_rgba(0,0,0,0.75)]"
        : glowState === "equal"
          ? "border-[#F7C348] ring-2 ring-[#F7C348]/70 shadow-[0_0_28px_rgba(247,195,72,0.45),0_20px_48px_rgba(0,0,0,0.75)]"
          : "border-[#F5B942]/80 shadow-[0_0_24px_rgba(247,195,72,0.18),0_20px_48px_rgba(0,0,0,0.78)]";

  return (
    <div
      className={`relative w-full h-full rounded-xl bg-[#F6F3EB] border-2 ${borderGlowClass} overflow-hidden select-none flex flex-col justify-between transition-shadow duration-300`}
      style={{
        backgroundImage:
          "radial-gradient(circle at 30% 20%, rgba(255,255,255,0.85), rgba(246,243,235,0.95) 55%, rgba(232,224,205,0.95) 100%)",
      }}
    >
      {/* Subtle gold inner card trim */}
      <div className="pointer-events-none absolute inset-1.5 rounded-lg border border-amber-700/15" />

      {/* Top-Left Corner Index */}
      <div
        className={`relative z-10 flex flex-col items-center self-start leading-none ${
          compact ? "pt-1.5 pl-1.5" : "pt-2 pl-2 sm:pt-2.5 sm:pl-2.5"
        }`}
        style={{ color: inkColor }}
      >
        <span
          className={`font-black tracking-tighter ${
            compact ? "text-lg" : "text-xl sm:text-[26px]"
          }`}
        >
          {card.label}
        </span>
        <SuitIcon
          suit={card.suit}
          className={compact ? "w-3.5 h-3.5 mt-0.5" : "w-3.5 h-3.5 sm:w-4 sm:h-4 mt-0.5"}
        />
      </div>

      {/* Center Pip Field or Royal Emblem */}
      <div className="relative flex-1 mx-5 sm:mx-7 my-0.5">
        {pips ? (
          pips.map(([x, y, inverted], idx) => (
            <div
              key={idx}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${x}%`, top: `${y}%` }}
            >
              <SuitIcon
                suit={card.suit}
                className={`${
                  card.rank >= 8
                    ? "w-4 h-4 sm:w-5 sm:h-5"
                    : "w-5 h-5 sm:w-6 sm:h-6"
                } ${inverted ? "rotate-180" : ""}`}
              />
            </div>
          ))
        ) : card.rank === 14 ? (
          /* Ace Centerpiece */
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <div className="relative flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-full border border-amber-500/35 bg-amber-50/40">
              <SuitIcon suit={card.suit} className="w-11 h-11 sm:w-14 sm:h-14 drop-shadow-sm" />
            </div>
          </div>
        ) : (
          /* J, Q, K Luxury Court Frame */
          <div
            className="absolute inset-1 rounded-md border flex flex-col items-center justify-center gap-1"
            style={{
              borderColor: red ? "rgba(220,38,38,0.28)" : "rgba(24,24,27,0.25)",
              background:
                "linear-gradient(160deg, rgba(247,195,72,0.16), rgba(255,255,255,0.35), rgba(217,147,30,0.14))",
            }}
          >
            <Crown
              className="w-5 h-5 sm:w-6 sm:h-6"
              style={{ color: "#C8820A" }}
            />
            <span
              className="text-2xl sm:text-3xl font-black leading-none"
              style={{ color: inkColor }}
            >
              {card.label}
            </span>
            <SuitIcon suit={card.suit} className="w-6 h-6 sm:w-7 sm:h-7" />
          </div>
        )}
      </div>

      {/* Bottom-Right Rotated Index */}
      <div
        className={`relative z-10 flex flex-col items-center self-end rotate-180 leading-none ${
          compact ? "pt-1.5 pl-1.5" : "pt-2 pl-2 sm:pt-2.5 sm:pl-2.5"
        }`}
        style={{ color: inkColor }}
      >
        <span
          className={`font-black tracking-tighter ${
            compact ? "text-lg" : "text-xl sm:text-[26px]"
          }`}
        >
          {card.label}
        </span>
        <SuitIcon
          suit={card.suit}
          className={compact ? "w-3.5 h-3.5 mt-0.5" : "w-3.5 h-3.5 sm:w-4 sm:h-4 mt-0.5"}
        />
      </div>
    </div>
  );
}

export function HiLoGame({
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
  const [mode, setMode] = useState<"demo" | "real">("demo");
  const [betAmount, setBetAmount] = useState(5000); // 50.00 ETB default
  const [session, setSession] = useState<HiLoSessionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [confetti, setConfetti] = useState(false);
  const [banner, setBanner] = useState<{ text: string; tone: "neutral" | "win" | "loss" | "equal" }>({
    text: "Pick a stake and deal your opening card!",
    tone: "neutral",
  });
  const [cardAnimKey, setCardAnimKey] = useState(0);
  const [deckTapKey, setDeckTapKey] = useState(0);
  const [outgoingGhost, setOutgoingGhost] = useState<OutgoingGhost | null>(null);
  const [cashoutOverlay, setCashoutOverlay] = useState<CashoutOverlayData | null>(null);
  const [gameConfig, setGameConfig] = useState<HiLoPublicConfig | null>(null);

  const ghostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cashoutResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (ghostTimerRef.current) clearTimeout(ghostTimerRef.current);
      if (cashoutResetTimerRef.current) clearTimeout(cashoutResetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    apiFetch<HiLoPublicConfig>("/games/hilo/config")
      .then((cfg) => {
        setGameConfig(cfg);
        setBetAmount((prev) => Math.min(cfg.maxBetSantim, Math.max(cfg.minBetSantim, prev)));
        if (!cfg.allowDemo && cfg.allowReal) setMode("real");
      })
      .catch(() => {
        /* fallback to defaults */
      });
  }, []);

  const loadActive = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ session: HiLoSessionState | null }>(
        `/games/hilo/active?mode=${mode}`,
        { token },
      );
      if (res.session) {
        setSession(res.session);
        setBanner({
          text: "Is the next card HIGHER or LOWER? Equal rank wins 1.00x!",
          tone: "neutral",
        });
      }
    } catch {
      /* ignore */
    }
  }, [token, mode]);

  useEffect(() => {
    loadActive();
  }, [loadActive]);

  const activeBalance = mode === "real" ? walletSpendable : demoBalance;
  const isPlaying = session?.status === "active";
  const isLost = session?.status === "lost";
  const minBet = gameConfig?.minBetSantim ?? 1000;
  const maxBet = gameConfig?.maxBetSantim ?? 100000;

  useEffect(() => {
    if (!isPlaying) gameAudio.setIntensity("calm");
    else gameAudio.setIntensity((session?.stepIndex ?? 0) >= 2 ? "climax" : "tension");
  }, [isPlaying, session?.stepIndex]);

  const triggerGhostCard = (card: HiLoCard, kind: "trail" | "skip") => {
    if (ghostTimerRef.current) clearTimeout(ghostTimerRef.current);
    setOutgoingGhost({ key: Date.now(), card, kind });
    ghostTimerRef.current = setTimeout(() => {
      setOutgoingGhost(null);
    }, 420);
  };

  const resetToIdle = useCallback(() => {
    if (cashoutResetTimerRef.current) {
      clearTimeout(cashoutResetTimerRef.current);
      cashoutResetTimerRef.current = null;
    }
    setCashoutOverlay(null);
    setSession(null);
    setBanner({
      text: "Pick a stake and deal your opening card!",
      tone: "neutral",
    });
  }, []);

  const handleStart = async () => {
    if (busy) return;
    if (mode === "real" && !token) {
      onRequireAuth();
      return;
    }
    if (mode === "demo" && !token && demoBalance < betAmount) {
      onToast("Demo balance too low — tap Reset Demo Credits", true);
      return;
    }
    if (cashoutResetTimerRef.current) {
      clearTimeout(cashoutResetTimerRef.current);
      cashoutResetTimerRef.current = null;
    }
    setCashoutOverlay(null);
    slotAudio.unlock();
    setBusy(true);
    setConfetti(false);
    try {
      const res = await apiFetch<HiLoSessionState>("/games/hilo/start", {
        method: "POST",
        token,
        body: JSON.stringify({ mode, betAmount }),
      });
      setSession(res);
      setCardAnimKey((k) => k + 1);
      setDeckTapKey((k) => k + 1);
      setBanner({
        text: "Is the next card HIGHER or LOWER? Equal rank wins 1.00x!",
        tone: "neutral",
      });
      if (soundOn) slotAudio.playButtonClick();
      if (mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(Math.max(0, demoBalance - betAmount));
      } else {
        await onWalletRefresh();
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleStep = async (choice: "high" | "low" | "skip") => {
    if (!session || session.status !== "active" || busy) return;
    slotAudio.unlock();
    setBusy(true);
    const prevCard = session.currentCard;
    try {
      const res = await apiFetch<HiLoSessionState>("/games/hilo/step", {
        method: "POST",
        token,
        body: JSON.stringify({ sessionId: session.id, choice }),
      });

      triggerGhostCard(prevCard, choice === "skip" ? "skip" : "trail");
      setSession(res);
      setCardAnimKey((k) => k + 1);
      setDeckTapKey((k) => k + 1);

      if (res.stepOutcome === "win") {
        setBanner({
          text: `HIT! Streak ${res.multiplier.toFixed(2)}x (${formatEtb(res.payoutPreview)})`,
          tone: "win",
        });
        if (soundOn) slotAudio.playReelStop(1, true);
      } else if (res.stepOutcome === "equal") {
        setBanner({
          text: `EQUAL RANK! 1.00x Safe Win — streak preserved at ${res.multiplier.toFixed(2)}x!`,
          tone: "equal",
        });
        if (soundOn) slotAudio.playReelStop(2, true);
        onToast("Equal Card! 1.00x win — your streak stays alive!");
      } else if (res.stepOutcome === "skip") {
        setBanner({
          text: `Skipped ${prevCard.label}${suitSymbol(prevCard.suit)} (${res.skipsRemaining} skips left). Predict Higher or Lower!`,
          tone: "neutral",
        });
        if (soundOn) slotAudio.playButtonClick();
      } else if (res.stepOutcome === "loss") {
        setBanner({
          text: `Missed on ${res.currentCard.label}${suitSymbol(res.currentCard.suit)}. Deal again!`,
          tone: "loss",
        });
        if (soundOn) slotAudio.playMiss();
      }
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleCashout = async () => {
    if (!session || !session.canCashout || busy) return;
    slotAudio.unlock();
    setBusy(true);
    try {
      const res = await apiFetch<HiLoSessionState>("/games/hilo/cashout", {
        method: "POST",
        token,
        body: JSON.stringify({ sessionId: session.id }),
      });
      setSession(res);
      setCashoutOverlay({
        payoutAmount: res.payoutAmount,
        multiplier: res.multiplier,
      });
      setBanner({
        text: `CASHED OUT +${formatEtb(res.payoutAmount)} (${res.multiplier.toFixed(2)}x)!`,
        tone: "win",
      });
      if (soundOn) {
        slotAudio.playWin(res.multiplier >= 3 ? 12 : 4);
        gameAudio.playCashoutChing(res.multiplier);
      }
      setConfetti(true);
      onToast(`Hi-Lo Cashout +${formatEtb(res.payoutAmount)}!`);
      if (res.mode === "demo") {
        if (res.balanceAfter !== undefined) onDemoBalanceUpdate(res.balanceAfter);
        else onDemoBalanceUpdate(demoBalance + res.payoutAmount);
      } else {
        await onWalletRefresh();
      }

      if (cashoutResetTimerRef.current) clearTimeout(cashoutResetTimerRef.current);
      cashoutResetTimerRef.current = setTimeout(() => {
        resetToIdle();
      }, 3200);
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (!token) {
      onDemoBalanceUpdate(100000);
      onToast("Demo credits reset to 1,000.00 ETB");
      return;
    }
    try {
      const res = await apiFetch<{ balance: number }>("/games/demo-slot/reset", { method: "POST", token });
      onDemoBalanceUpdate(res.balance);
      onToast("Demo credits reset to 1,000.00 ETB");
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  const handleConfettiDone = useCallback(() => setConfetti(false), []);

  const anchor = session?.currentCard ?? { rank: 7, label: "7", suit: "S" as HiLoSuit };
  const odds = session?.odds ?? {
    highMultiplier: 1.64,
    lowMultiplier: 2.3,
    equalMultiplier: 1.0,
    highChancePct: 53.8,
    lowChancePct: 38.5,
    equalChancePct: 7.7,
  };

  const cardGlowState: "default" | "win" | "loss" | "equal" =
    session?.status === "lost"
      ? "loss"
      : session?.status === "cashed_out"
        ? "win"
        : session?.stepOutcome === "win"
          ? "win"
          : session?.stepOutcome === "equal"
            ? "equal"
            : "default";

  const visibleChips = useMemo(
    () => STAKE_CHIPS.filter((amt) => amt >= minBet && amt <= maxBet),
    [minBet, maxBet],
  );

  const handleMaxStake = () => {
    const roundedBalance = Math.floor(activeBalance / 100) * 100;
    const target = roundedBalance > 0 ? Math.min(maxBet, Math.max(minBet, roundedBalance)) : maxBet;
    setBetAmount(target);
  };

  const trailHistory = session?.history ?? [];
  const upcomingEmptySlots = isPlaying ? Math.max(0, 5 - trailHistory.length) : 0;

  return (
    <div className="max-w-6xl mx-auto space-y-3">
      <ConfettiCannon active={confetti} onDone={handleConfettiDone} />

      {/* LUXURY EMERALD & GOLD FELT TABLE */}
      <div
        className="relative rounded-2xl border border-[#F5B942]/30 p-3 sm:p-5 lg:p-6 shadow-[0_24px_64px_rgba(0,0,0,0.8)] text-white overflow-hidden"
        style={{
          background:
            "radial-gradient(ellipse 85% 75% at 50% 42%, #062319 0%, #031A12 58%, #02110C 100%)",
        }}
      >
        {/* Subtle Gold Rail Rim + Corner Filigree Accents */}
        <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-[#F5B942]/20" />
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[560px] h-56 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 w-[480px] h-40 rounded-full bg-[#F7C348]/5 blur-3xl" />

        {/* TOP BAR: MODE TOGGLE + RULE BADGE + BALANCE + SOUND */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F5B942]/20">
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-black/55 border border-[#F5B942]/30 p-0.5 backdrop-blur-md">
              {(["demo", "real"] as const).map((m) => {
                const modeBlocked =
                  (m === "demo" && gameConfig && !gameConfig.allowDemo) ||
                  (m === "real" && gameConfig && !gameConfig.allowReal);
                return (
                  <button
                    key={m}
                    disabled={Boolean(isPlaying) || Boolean(modeBlocked)}
                    onClick={() => {
                      if (m === "real" && !token) {
                        onRequireAuth();
                        return;
                      }
                      resetToIdle();
                      setMode(m);
                    }}
                    className={`px-2.5 sm:px-3 py-1 rounded-md text-[10px] sm:text-[11px] font-black uppercase tracking-wider transition disabled:opacity-40 ${
                      mode === m
                        ? m === "real"
                          ? "bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 shadow"
                          : "bg-gradient-to-b from-[#F7C348] to-[#D9931E] text-[#111315] shadow"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    {m === "real" ? "REAL ETB" : "DEMO PLAY"}
                  </button>
                );
              })}
            </div>
            <span className="hidden sm:inline-flex px-2.5 py-1 rounded-lg bg-amber-400/10 border border-[#F5B942]/35 text-[10px] font-black text-[#F7C348] uppercase tracking-wide">
              EQUAL = {((gameConfig?.equalMultiplierBps ?? 10000) / 10000).toFixed(2)}X WIN
            </span>
            {gameConfig && !gameConfig.enabled && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/40 text-[10px] font-black text-rose-300 uppercase">
                PAUSED BY ADMIN
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="px-2.5 sm:px-3 py-1 rounded-lg bg-[#081C16]/85 border border-[#F5B942]/25 font-mono-num text-[11px] sm:text-xs font-extrabold backdrop-blur-md">
              <span className="text-[#F7C348] mr-1.5">{mode === "real" ? "WALLET" : "DEMO"}</span>
              <span>{formatEtb(activeBalance)}</span>
            </div>
            {mode === "demo" && (
              <button
                onClick={handleResetDemo}
                disabled={Boolean(isPlaying)}
                title="Reset Demo Credits"
                aria-label="Reset Demo Credits"
                className="p-1.5 rounded-lg bg-[#081C16]/85 border border-[#F5B942]/20 hover:border-[#F5B942]/50 disabled:opacity-40 transition"
              >
                <RotateCcw className="w-3.5 h-3.5 text-emerald-300" />
              </button>
            )}
            <button
              onClick={() => {
                slotAudio.unlock();
                setSoundOn((v) => !v);
              }}
              className="p-1.5 rounded-lg bg-[#081C16]/85 border border-[#F5B942]/20 hover:border-[#F5B942]/50 transition"
              title="Toggle Sound"
              aria-label="Toggle Sound"
            >
              {soundOn ? (
                <Volume2 className="w-3.5 h-3.5 text-[#F7C348]" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
          </div>
        </div>

        {/* MOBILE COMPACT STATS STRIP (< md) */}
        <div className="relative z-10 grid grid-cols-3 gap-1.5 mt-3 md:hidden">
          <div className="rounded-xl bg-[#081C16]/80 backdrop-blur-md border border-[#F5B942]/25 px-2.5 py-2 text-center">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">STREAK</div>
            <div className="text-xs font-black font-mono-num text-[#F7C348] mt-0.5">
              {session?.stepIndex ?? 0} STEPS
            </div>
          </div>
          <div className="rounded-xl bg-[#081C16]/80 backdrop-blur-md border border-[#F5B942]/25 px-2.5 py-2 text-center">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">MULTIPLIER</div>
            <div className="text-xs font-black font-mono-num text-emerald-400 mt-0.5">
              {(session?.multiplier ?? 1.0).toFixed(2)}x
            </div>
          </div>
          <div className="rounded-xl bg-[#081C16]/80 backdrop-blur-md border border-[#F5B942]/25 px-2.5 py-2 text-center">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">CASHOUT</div>
            <div className="text-xs font-black font-mono-num text-white mt-0.5 truncate">
              {formatEtb(session ? session.payoutPreview : betAmount)}
            </div>
          </div>
        </div>

        {/* MAIN 3-COLUMN STAGE */}
        <div className="relative z-10 py-4 sm:py-6 grid md:grid-cols-[minmax(220px,1fr)_auto_minmax(250px,1fr)] items-center gap-4 lg:gap-7">
          {/* LEFT PANEL (Desktop): STREAK + MULTIPLIER + CASHOUT + PROVABLY FAIR SEED */}
          <div className="hidden md:flex flex-col gap-3">
            <div
              className="rounded-xl p-4 space-y-2.5 border border-[#F5B942]/25 shadow-xl"
              style={{
                background: "rgba(8, 28, 22, 0.78)",
                backdropFilter: "blur(12px)",
              }}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300/85 font-bold tracking-wider uppercase">CURRENT STREAK</span>
                <span className="font-black font-mono-num text-[#F7C348]">
                  {session?.stepIndex ?? 0} STEPS
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300/85 font-bold tracking-wider uppercase">MULTIPLIER</span>
                <span className="font-black font-mono-num text-emerald-400 text-base">
                  {(session?.multiplier ?? 1.0).toFixed(2)}x
                </span>
              </div>
              <div className="flex items-center justify-between text-xs pt-2 border-t border-[#F5B942]/20">
                <span className="text-slate-200 font-bold tracking-wider uppercase">CASHOUT VALUE</span>
                <span className="font-black font-mono-num text-white text-sm">
                  {formatEtb(session ? session.payoutPreview : betAmount)}
                </span>
              </div>
            </div>

            <div
              className="rounded-xl p-3.5 border border-[#F5B942]/20 text-[10px] space-y-1.5 shadow-lg"
              style={{
                background: "rgba(8, 28, 22, 0.78)",
                backdropFilter: "blur(12px)",
              }}
            >
              <div className="flex items-center gap-1.5 text-emerald-300 font-extrabold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>PROVABLY FAIR SEED HASH</span>
              </div>
              <div className="font-mono-num text-slate-300/80 break-all leading-relaxed text-[10px]">
                {session?.serverSeedHash || "Deal a card to lock HMAC-SHA256 server seed hash"}
              </div>
              {session?.serverSeed && (
                <div className="pt-1 border-t border-white/10 font-mono-num text-[#F7C348] break-all leading-relaxed">
                  Seed: {session.serverSeed}
                </div>
              )}
            </div>
          </div>

          {/* CENTER STAGE: 3D ACTIVE CARD + GOLD FILIGREE STACKED DRAW DECK */}
          <div className="relative flex items-center justify-center gap-4 sm:gap-6 py-1">
            {/* Active Card Slot with 3D perspective */}
            <div className="relative hilo-perspective w-[136px] h-[192px] sm:w-[168px] sm:h-[238px]">
              {/* Outgoing Ghost Card Transition (Skip off-screen OR slide to trail) */}
              {outgoingGhost && (
                <div
                  key={`ghost-${outgoingGhost.key}`}
                  className={`pointer-events-none absolute inset-0 z-10 ${
                    outgoingGhost.kind === "skip" ? "animate-hilo-skip-out" : "animate-hilo-to-trail"
                  }`}
                >
                  <PlayingCardFace card={outgoingGhost.card} />
                </div>
              )}

              {/* Active 3D Flipping Card */}
              <div
                key={cardAnimKey}
                className="relative z-20 w-full h-full hilo-card-3d animate-hilo-deal"
              >
                {/* Front Face (Ivory Playing Card) */}
                <div className="hilo-card-face absolute inset-0">
                  <PlayingCardFace card={anchor} glowState={cardGlowState} />
                </div>
                {/* Back Face (Gold Filigree Card Back visible mid-flip) */}
                <div className="hilo-card-face hilo-card-back absolute inset-0 rounded-xl overflow-hidden shadow-2xl">
                  <CardBackArt />
                </div>
              </div>
            </div>

            {/* Gold-Filigree Face-Down Draw Deck (Stacked 3D Depth) */}
            <div
              key={deckTapKey}
              className="relative w-[96px] h-[136px] sm:w-[116px] sm:h-[164px] shrink-0 select-none animate-hilo-deck-tap"
              aria-hidden="true"
            >
              {/* Stacked Deck Edges */}
              <div className="absolute inset-0 translate-x-[5px] translate-y-[5px] rounded-xl bg-[#9F6A10] border border-[#FCE181]/60 opacity-85" />
              <div className="absolute inset-0 translate-x-[3px] translate-y-[3px] rounded-xl bg-[#B87A14] border border-[#FCE181]/75 opacity-95" />
              <div className="relative w-full h-full rounded-xl overflow-hidden shadow-[0_14px_32px_rgba(0,0,0,0.75)]">
                <CardBackArt />
              </div>
            </div>

            {/* State 3: Win / Cashout Celebratory Overlay */}
            {cashoutOverlay && (
              <div
                onClick={resetToIdle}
                role="status"
                className="absolute inset-0 z-30 flex items-center justify-center cursor-pointer"
              >
                <div className="animate-hilo-win-pop relative px-6 py-4 rounded-2xl border-2 border-[#F7C348] bg-gradient-to-b from-[#0C3B2B]/95 via-[#07241A]/95 to-[#04150F]/95 shadow-[0_0_45px_rgba(247,195,72,0.55)] backdrop-blur-xl text-center">
                  {/* Subtle Gold Particle Burst */}
                  <span className="pointer-events-none absolute -top-2 -left-2 w-2.5 h-2.5 rounded-full bg-[#F7C348] animate-ping" />
                  <span className="pointer-events-none absolute -top-3 right-6 w-2 h-2 rounded-full bg-emerald-300 animate-ping" />
                  <span className="pointer-events-none absolute -bottom-2 -right-2 w-2.5 h-2.5 rounded-full bg-[#F7C348] animate-ping" />
                  <span className="pointer-events-none absolute bottom-3 -left-3 w-2 h-2 rounded-full bg-amber-200 animate-ping" />
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F7C348]/20 border border-[#F7C348]/50 text-[10px] font-black uppercase tracking-widest text-[#F7C348] mb-1.5">
                    <Trophy className="w-3 h-3" />
                    CASHED OUT
                  </div>
                  <div className="text-2xl sm:text-3xl font-black font-mono-num text-[#F7C348] drop-shadow">
                    +{formatEtb(cashoutOverlay.payoutAmount)}
                  </div>
                  <div className="text-xs sm:text-sm font-extrabold font-mono-num text-emerald-300 mt-0.5">
                    Final Multiplier: {cashoutOverlay.multiplier.toFixed(2)}x
                  </div>
                  <div className="text-[10px] text-slate-300/80 mt-1">Tap to deal next hand</div>
                </div>
              </div>
            )}
          </div>

          {/* MOBILE COMPACT CARD TRAIL DIRECTLY UNDER CENTER CARD STAGE (< md) */}
          {(trailHistory.length > 0 || isPlaying) && (
            <div className="flex md:hidden items-center justify-start gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {trailHistory.map((h, i) => {
                const red = isRedSuit(h.card.suit);
                const badgeBg =
                  h.type === "loss"
                    ? "bg-gradient-to-b from-[#E14938] to-[#B32D1E] text-white"
                    : h.type === "win"
                      ? "bg-gradient-to-b from-[#16A366] to-[#0E7447] text-white"
                      : h.type === "equal"
                        ? "bg-gradient-to-b from-[#F7C348] to-[#D9931E] text-[#111315]"
                        : h.type === "skip"
                          ? "bg-[#1B352D] text-slate-300"
                          : "bg-slate-800 text-slate-200";
                const cardRing =
                  h.type === "loss"
                    ? "border-[#E14938] shadow-[0_0_10px_rgba(225,73,56,0.45)]"
                    : h.type === "win"
                      ? "border-[#16A366]"
                      : h.type === "equal"
                        ? "border-[#F7C348]"
                        : "border-slate-300";

                return (
                  <div
                    key={i}
                    className={`shrink-0 w-11 h-[60px] rounded-lg bg-[#F6F3EB] border ${cardRing} overflow-hidden flex flex-col justify-between shadow-md`}
                  >
                    <div
                      className={`pt-1 px-1 flex items-center justify-center gap-0.5 text-xs font-black leading-none ${
                        red ? "text-[#DC2626]" : "text-[#18181B]"
                      }`}
                    >
                      <span>{h.card.label}</span>
                      <SuitIcon suit={h.card.suit} className="w-3 h-3" />
                    </div>
                    <div
                      className={`py-0.5 text-center text-[8px] font-black uppercase tracking-wider ${badgeBg}`}
                    >
                      {h.type === "deal"
                        ? "START"
                        : h.type === "equal"
                          ? "1.0x ="
                          : h.type === "skip"
                            ? "SKIP"
                            : h.type === "loss"
                              ? "MISS"
                              : `${h.multiplier?.toFixed(2)}X`}
                    </div>
                  </div>
                );
              })}
              {Array.from({ length: upcomingEmptySlots }).map((_, idx) => (
                <div
                  key={`m-slot-${idx}`}
                  className="shrink-0 w-11 h-[60px] rounded-lg border border-dashed border-[#F5B942]/25 bg-[#081C16]/45 flex items-center justify-center text-[9px] font-bold text-[#F5B942]/35"
                >
                  +
                </div>
              ))}
            </div>
          )}

          {/* RIGHT PANEL: STAKE SELECTOR (IDLE / LOST) OR ACTION BUTTONS (IN_ROUND) */}
          <div className="w-full">
            {isPlaying ? (
              <div
                className="rounded-xl p-3 sm:p-4 space-y-2.5 border border-[#F5B942]/25 shadow-xl"
                style={{
                  background: "rgba(8, 28, 22, 0.78)",
                  backdropFilter: "blur(12px)",
                }}
              >
                {/* Mobile side-by-side Higher/Lower; Desktop stacked full-width */}
                <div className="grid grid-cols-2 md:grid-cols-1 gap-2">
                  <button
                    disabled={busy || odds.highMultiplier === null}
                    onClick={() => handleStep("high")}
                    className="w-full py-3 px-3 sm:px-4 rounded-xl text-white font-black flex items-center justify-between shadow-[0_8px_20px_rgba(14,116,71,0.45)] border border-emerald-300/35 hover:brightness-110 disabled:opacity-35 transition active:scale-[0.98]"
                    style={{
                      background: "linear-gradient(180deg, #16A366 0%, #0E7447 100%)",
                    }}
                  >
                    <span className="flex items-center gap-1.5 text-xs sm:text-sm tracking-wide">
                      <ArrowUp className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.8]" />
                      HIGHER
                    </span>
                    <span className="font-mono-num text-right leading-tight">
                      <span className="block text-xs sm:text-sm font-black">
                        {odds.highMultiplier ? `${odds.highMultiplier.toFixed(2)}x` : "N/A"}
                      </span>
                      <span className="block text-[10px] font-bold text-emerald-100/85">
                        {odds.highChancePct}%
                      </span>
                    </span>
                  </button>

                  <button
                    disabled={busy || odds.lowMultiplier === null}
                    onClick={() => handleStep("low")}
                    className="w-full py-3 px-3 sm:px-4 rounded-xl text-white font-black flex items-center justify-between shadow-[0_8px_20px_rgba(179,45,30,0.45)] border border-rose-300/35 hover:brightness-110 disabled:opacity-35 transition active:scale-[0.98]"
                    style={{
                      background: "linear-gradient(180deg, #E14938 0%, #B32D1E 100%)",
                    }}
                  >
                    <span className="flex items-center gap-1.5 text-xs sm:text-sm tracking-wide">
                      <ArrowDown className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.8]" />
                      LOWER
                    </span>
                    <span className="font-mono-num text-right leading-tight">
                      <span className="block text-xs sm:text-sm font-black">
                        {odds.lowMultiplier ? `${odds.lowMultiplier.toFixed(2)}x` : "N/A"}
                      </span>
                      <span className="block text-[10px] font-bold text-rose-100/85">
                        {odds.lowChancePct}%
                      </span>
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    disabled={busy || (session?.skipsRemaining ?? 0) <= 0}
                    onClick={() => handleStep("skip")}
                    className="py-2.5 px-3 rounded-xl bg-[#1B352D]/90 hover:bg-[#23453B] disabled:opacity-35 border border-white/15 text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                  >
                    <SkipForward className="w-3.5 h-3.5 text-[#F7C348]" />
                    <span>SKIP ({session?.skipsRemaining ?? 0})</span>
                  </button>

                  <button
                    disabled={busy || !session?.canCashout}
                    onClick={handleCashout}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
                      session?.canCashout
                        ? "bg-[#524824]/90 hover:bg-[#66592D] border-[#F7C348] text-[#F7C348] shadow-[0_0_18px_rgba(247,195,72,0.3)]"
                        : "bg-[#524824]/35 border-[#F7C348]/30 text-[#F7C348]/45 cursor-not-allowed"
                    }`}
                  >
                    <Coins className="w-3.5 h-3.5" />
                    <span>CASH OUT</span>
                  </button>
                </div>
              </div>
            ) : (
              <div
                className="rounded-xl p-3.5 sm:p-4 space-y-3 border border-[#F5B942]/25 shadow-xl"
                style={{
                  background: "rgba(8, 28, 22, 0.78)",
                  backdropFilter: "blur(12px)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-200">
                    SELECT STAKE ({formatEtb(betAmount)})
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono-num whitespace-nowrap">
                    {formatEtb(minBet)} – {formatEtb(maxBet)}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {visibleChips.map((amt) => {
                    const selected = betAmount === amt;
                    return (
                      <button
                        key={amt}
                        onClick={() => setBetAmount(amt)}
                        className={`py-1.5 sm:py-2 rounded-lg text-[11px] font-black font-mono-num border transition active:scale-95 ${
                          selected
                            ? "text-[#111315] border-amber-200 shadow-[0_0_14px_rgba(247,195,72,0.45)]"
                            : "bg-[#0B221B]/85 text-slate-200 border-white/15 hover:border-[#F5B942]/55"
                        }`}
                        style={
                          selected
                            ? { background: "linear-gradient(180deg, #F7C348 0%, #D9931E 100%)" }
                            : undefined
                        }
                      >
                        {amt / 100}
                      </button>
                    );
                  })}
                  <button
                    onClick={handleMaxStake}
                    className="py-1.5 sm:py-2 rounded-lg text-[11px] font-black font-mono-num border bg-[#0B221B]/85 text-[#F7C348] border-[#F5B942]/35 hover:bg-[#F7C348]/15 transition active:scale-95"
                  >
                    MAX
                  </button>
                </div>

                <button
                  disabled={busy || (gameConfig !== null && !gameConfig.enabled)}
                  onClick={handleStart}
                  className="w-full py-3 sm:py-3.5 rounded-xl text-[#111315] font-black text-xs sm:text-sm flex items-center justify-center gap-2 border border-amber-200/80 shadow-[0_10px_24px_rgba(217,147,30,0.4)] hover:brightness-105 disabled:opacity-50 transition active:scale-[0.98]"
                  style={{
                    background: "linear-gradient(180deg, #F7C348 0%, #D9931E 100%)",
                  }}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {gameConfig && !gameConfig.enabled
                      ? "GAME PAUSED BY ADMIN"
                      : busy
                        ? "DEALING..."
                        : `DEAL & BET ${formatEtb(betAmount)}`}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* DESKTOP CARD TRAIL HISTORY + STATUS BANNER */}
        <div className="relative z-10 space-y-2.5 pt-1">
          {(trailHistory.length > 0 || isPlaying) && (
            <div className="hidden md:flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-1">
              {trailHistory.map((h, i) => {
                const red = isRedSuit(h.card.suit);
                const badgeBg =
                  h.type === "loss"
                    ? "bg-gradient-to-b from-[#E14938] to-[#B32D1E] text-white"
                    : h.type === "win"
                      ? "bg-gradient-to-b from-[#16A366] to-[#0E7447] text-white"
                      : h.type === "equal"
                        ? "bg-gradient-to-b from-[#F7C348] to-[#D9931E] text-[#111315]"
                        : h.type === "skip"
                          ? "bg-[#1B352D] text-slate-300"
                          : "bg-slate-800 text-slate-200";
                const cardRing =
                  h.type === "loss"
                    ? "border-[#E14938] shadow-[0_0_12px_rgba(225,73,56,0.45)]"
                    : h.type === "win"
                      ? "border-[#16A366]"
                      : h.type === "equal"
                        ? "border-[#F7C348]"
                        : "border-slate-300";

                return (
                  <div
                    key={i}
                    className={`shrink-0 w-11 sm:w-12 h-[62px] sm:h-[68px] rounded-lg bg-[#F6F3EB] border ${cardRing} overflow-hidden flex flex-col justify-between shadow-md`}
                  >
                    <div
                      className={`pt-1 px-1 flex items-center justify-center gap-0.5 text-xs font-black leading-none ${
                        red ? "text-[#DC2626]" : "text-[#18181B]"
                      }`}
                    >
                      <span>{h.card.label}</span>
                      <SuitIcon suit={h.card.suit} className="w-3 h-3" />
                    </div>
                    <div
                      className={`py-0.5 text-center text-[8px] sm:text-[9px] font-black uppercase tracking-wider ${badgeBg}`}
                    >
                      {h.type === "deal"
                        ? "START"
                        : h.type === "equal"
                          ? "1.0x ="
                          : h.type === "skip"
                            ? "SKIP"
                            : h.type === "loss"
                              ? "MISS"
                              : `${h.multiplier?.toFixed(2)}X`}
                    </div>
                  </div>
                );
              })}

              {/* Empty dashed slots for upcoming steps during active round */}
              {Array.from({ length: upcomingEmptySlots }).map((_, idx) => (
                <div
                  key={`slot-${idx}`}
                  className="shrink-0 w-11 sm:w-12 h-[62px] sm:h-[68px] rounded-lg border border-dashed border-[#F5B942]/25 bg-[#081C16]/45 flex items-center justify-center text-[9px] font-bold text-[#F5B942]/35"
                >
                  +
                </div>
              ))}
            </div>
          )}

          {/* STATUS BANNER PILL */}
          <div
            className={`rounded-xl px-4 py-2 text-center text-xs sm:text-[13px] font-extrabold border backdrop-blur-md transition-colors ${
              banner.tone === "loss" || isLost
                ? "bg-[#B32D1E]/35 border-[#E14938]/75 text-rose-100 shadow-[0_0_20px_rgba(225,73,56,0.22)]"
                : banner.tone === "win"
                  ? "bg-emerald-950/60 border-[#16A366]/70 text-emerald-200"
                  : banner.tone === "equal"
                    ? "bg-amber-950/55 border-[#F7C348]/65 text-amber-200"
                    : "bg-[#081C16]/80 border-[#F5B942]/25 text-amber-100/90"
            }`}
          >
            {banner.text}
          </div>

          {/* RULES FOOTNOTE */}
          <p className="text-[10px] sm:text-[11px] text-slate-300/75 text-center leading-relaxed max-w-3xl mx-auto">
            {gameConfig?.rulesText ||
              "Predict whether the next card drawn from a 52-card deck (2 lowest to Ace highest) will be Higher or Lower. An exact rank match (Equal) pays 1.00x and keeps your streak alive. Cash out anytime after 1+ step or skip up to 3 cards per round."}
          </p>

          {/* MOBILE PROVABLY FAIR FOOTER (< md) */}
          <div className="md:hidden rounded-xl p-2.5 border border-[#F5B942]/20 bg-[#081C16]/75 text-[10px] space-y-1">
            <div className="flex items-center gap-1.5 text-emerald-300 font-extrabold uppercase">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Provably Fair Seed Hash</span>
            </div>
            <div className="font-mono-num text-slate-400 truncate">
              {session?.serverSeedHash || "Deal a card to lock HMAC-SHA256 seed hash"}
            </div>
            {session?.serverSeed && (
              <div className="font-mono-num text-[#F7C348] truncate">
                Seed: {session.serverSeed}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
