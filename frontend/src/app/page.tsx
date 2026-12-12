"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, Gamepad2, Wallet, User as UserIcon, X, Zap, Sun, Moon, ShieldCheck, Lock, ChevronDown, Gift, ArrowUpDown, Dices, Music, VolumeX } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, t, formatEtb } from "@/lib/i18n";
import { gameAudio } from "@/lib/gameAudio";
import { lottieCache } from "@/lib/lottieCache";
import { BingoHall } from "@/components/BingoHall";
import { DemoSlot } from "@/components/DemoSlot";
import { HiLoGame } from "@/components/HiLoGame";
import { Lucky50Hall } from "@/components/Lucky50Hall";
import { CrashGame } from "@/components/CrashGame";
import { MinesGame } from "@/components/MinesGame";
import { KenoGame } from "@/components/KenoGame";
import { WalletPanel } from "@/components/WalletPanel";
import {
  WingedGoldCrest,
  BingoBallNavIcon,
  Slot777NavIcon,
  HiLoNavIcon,
  Lucky50NavIcon,
  CrashJetNavIcon,
  MinesBombNavIcon,
  KenoGridNavIcon,
  GiftPromoNavIcon,
  WalletPlusDepositIcon,
  TelebirrIcon,
  CBEIcon,
  CBEBirrIcon,
  AwashIcon,
  AbyssiniaIcon,
  FlagUS,
  FlagET,
} from "@/components/NavIcons";

type Tab = "bingo" | "slot" | "crash" | "mines" | "keno" | "hilo" | "lucky50" | "wallet" | "account";

interface UserProfile {
  id: string;
  phone: string;
  kycLevel: number;
  language: string;
  referralCode: string;
}

function safeGetStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, val: string) {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    /* ignore in restricted iframe */
  }
}

function safeRemoveStorage(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export default function DanabetHome() {
  const [locale, setLocale] = useState<Locale>("en");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [tab, setTab] = useState<Tab>("bingo");
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<{ balance: number; lockedBalance: number; spendable: number } | null>(null);
  const [demoBalance, setDemoBalance] = useState(100000);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [policyModal, setPolicyModal] = useState<"terms" | "privacy" | "responsible" | "fairness" | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [kycRef, setKycRef] = useState("");
  const [musicOn, setMusicOn] = useState(true);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshProfile = useCallback(async (explicitToken?: string | null) => {
    const tok = explicitToken ?? tokenRef.current;
    if (!tok) return;
    try {
      const me = await apiFetch<{
        user: UserProfile;
        wallet: { balance: number; lockedBalance: number; spendable: number };
        demoBalance: number;
      }>("/me", { token: tok });
      setUser(me.user);
      setWallet(me.wallet);
      setDemoBalance(me.demoBalance);
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.toLowerCase().includes("unauthorized") || msg.toLowerCase().includes("invalid or expired")) {
        safeRemoveStorage("danabet_token");
        tokenRef.current = null;
        setToken(null);
        setUser(null);
        setWallet(null);
      }
    }
  }, []);

  const applyTheme = useCallback((next: "dark" | "light") => {
    setTheme(next);
    safeSetStorage("danabet_theme", next);
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(next);
    }
  }, []);

  useEffect(() => {
    const savedTheme = safeGetStorage("danabet_theme");
    applyTheme(savedTheme === "light" ? "light" : "dark");
    const savedTok = safeGetStorage("danabet_token");
    const savedLoc = safeGetStorage("danabet_locale") as Locale | null;
    if (savedLoc === "en" || savedLoc === "am") setLocale(savedLoc);
    if (savedTok) {
      tokenRef.current = savedTok;
      setToken(savedTok);
      refreshProfile(savedTok);
    }

    const savedMusic = safeGetStorage("danabet_music");
    if (savedMusic === "off") {
      gameAudio.setMusicEnabled(false);
      setMusicOn(false);
    } else {
      gameAudio.setMusicEnabled(true);
      setMusicOn(true);
    }

    const unsubAudio = gameAudio.subscribe(() => {
      setMusicOn(gameAudio.isMusicEnabled());
    });

    const unlockAudio = () => {
      gameAudio.unlockAndStartIfEnabled();
    };
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });

    // Silently warm all game Lottie JSONs into L1/L2 cache during browser idle time
    lottieCache.preloadAllIdle();

    return () => {
      unsubAudio();
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
  }, [refreshProfile, applyTheme]);

  useEffect(() => {
    gameAudio.setScene(tab);
  }, [tab]);

  const toggleLocale = async () => {
    const next: Locale = locale === "en" ? "am" : "en";
    setLocale(next);
    safeSetStorage("danabet_locale", next);
    if (tokenRef.current) {
      apiFetch("/me/language", { method: "PATCH", token: tokenRef.current, body: JSON.stringify({ language: next }) }).catch(() => {});
    }
  };

  const performAuth = async (mode: "login" | "register", p: string, pw: string) => {
    setAuthLoading(true);
    try {
      const path = mode === "login" ? "/auth/login" : "/auth/register";
      const res = await apiFetch<{ user: UserProfile; accessToken: string }>(path, {
        method: "POST",
        body: JSON.stringify(
          mode === "login"
            ? { phone: p.trim(), password: pw }
            : { phone: p.trim(), password: pw, language: locale, ageConfirmed },
        ),
      });
      safeSetStorage("danabet_token", res.accessToken);
      tokenRef.current = res.accessToken;
      setToken(res.accessToken);
      setUser(res.user);
      setAuthModalOpen(false);
      await refreshProfile(res.accessToken);
      showToast(mode === "login" ? `Signed in as ${res.user.phone}` : "Account created & signed in!");
    } catch (e) {
      showToast((e as Error).message, true);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleInstantDemoLogin = async () => {
    setAuthMode("login");
    setPhone("+251911234567");
    setPassword("Player123!");
    await performAuth("login", "+251911234567", "Player123!");
  };

  const handleLogout = () => {
    safeRemoveStorage("danabet_token");
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    setWallet(null);
    showToast("Signed out");
  };

  const navItems: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "bingo", label: t(locale, "navBingo"), icon: <Sparkles className="w-4 h-4" /> },
    { id: "crash", label: "Crash", icon: <Zap className="w-4 h-4" /> },
    { id: "mines", label: "Mines", icon: <Gamepad2 className="w-4 h-4" /> },
    { id: "keno", label: "Keno", icon: <Dices className="w-4 h-4" /> },
    { id: "wallet", label: t(locale, "navWallet"), icon: <Wallet className="w-4 h-4" /> },
  ];

  const renderAuthCard = () => (
    <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.1] rounded-md p-6 space-y-4 shadow-md dark:shadow-2xl">
      <div className="flex gap-1.5 bg-slate-100 dark:bg-[#07090F] p-1 rounded-md border border-slate-200 dark:border-white/[0.06]">
        <button
          onClick={() => setAuthMode("login")}
          className={`flex-1 py-2 rounded text-xs font-bold transition ${
            authMode === "login" ? "bg-[#F5B82E] text-slate-950 shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          }`}
        >
          {t(locale, "login")}
        </button>
        <button
          onClick={() => setAuthMode("register")}
          className={`flex-1 py-2 rounded text-xs font-bold transition ${
            authMode === "register" ? "bg-[#F5B82E] text-slate-950 shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          }`}
        >
          {t(locale, "register")}
        </button>
      </div>

      <button
        disabled={authLoading}
        onClick={handleInstantDemoLogin}
        className="w-full py-2.5 px-3 rounded bg-amber-100 hover:bg-amber-200 dark:bg-gradient-to-r dark:from-[#F5B82E]/20 dark:to-amber-500/10 dark:hover:from-[#F5B82E]/30 border border-amber-300 dark:border-[#F5B82E]/40 text-xs text-amber-900 dark:text-[#F5B82E] font-bold flex items-center justify-center gap-2 transition"
      >
        <Zap className="w-3.5 h-3.5" />
        {authLoading ? "Signing in..." : t(locale, "quickDemoLogin")}
      </button>

      <div className="space-y-3">
        <div>
          <label className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1.5 font-semibold">{t(locale, "phoneLabel")}</label>
          <input
            placeholder="+251911234567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3.5 py-2.5 text-sm text-slate-900 dark:text-white font-mono-num focus:outline-none focus:border-[#F5B82E]"
          />
        </div>
        <div>
          <label className="text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1.5 font-semibold">{t(locale, "passwordLabel")}</label>
          <input
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#F5B82E]"
          />
        </div>
      </div>

      {authMode === "register" && (
        <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-[#07090F] p-3 rounded border border-slate-200 dark:border-white/[0.06]">
          <input
            type="checkbox"
            checked={ageConfirmed}
            onChange={(e) => setAgeConfirmed(e.target.checked)}
            className="mt-0.5 accent-[#F5B82E]"
          />
          <span>{t(locale, "ageConfirm")}</span>
        </label>
      )}

      <button
        disabled={authLoading}
        onClick={() => performAuth(authMode, phone, password)}
        className="w-full py-3 rounded bg-gradient-to-r from-emerald-500 to-emerald-400 hover:brightness-105 disabled:opacity-50 text-slate-950 font-extrabold text-sm shadow-sm transition"
      >
        {authLoading ? "Please wait..." : authMode === "login" ? t(locale, "login") : t(locale, "register")}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col pb-24 md:pb-10">
      {/* Luxury Gold & Glossy Obsidian Top Navbar (Fully Responsive) */}
      <header className="sticky top-0 z-40 bg-slate-950/95 backdrop-blur-xl border-b border-amber-500/30 py-1.5 sm:py-2 px-2 sm:px-4 shadow-xl">
        <div className="max-w-7xl mx-auto">
          {/* Single-Row Gold-Framed Glossy Black Bar */}
          <div className="w-full flex items-stretch rounded-md border-2 border-[#F5B82E] bg-gradient-to-b from-[#2A2A2D] via-[#0B0B0D] to-[#1A1A1D] shadow-[0_4px_20px_rgba(245,184,46,0.22)]">
            {/* Far-Left Winged Gold Emblem */}
            <button
              onClick={() => {
                setMoreOpen(false);
                setTab("bingo");
              }}
              className="px-2 sm:px-3 py-1.5 flex items-center gap-1 border-r border-white/10 hover:brightness-110 transition shrink-0"
              title="Danabet Home"
              aria-label="Danabet Home"
            >
              <WingedGoldCrest className="w-8 h-6 sm:w-10 sm:h-7 drop-shadow" />
            </button>

            {/* Primary Divided Game & Feature Links (Tablet & Desktop md+) */}
            <nav className="hidden md:flex flex-1 min-w-0 items-stretch divide-x divide-white/10">
              <button
                onClick={() => {
                  setMoreOpen(false);
                  setTab("bingo");
                }}
                className={`px-2 lg:px-3 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase transition whitespace-nowrap ${
                  tab === "bingo" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white hover:bg-white/5 hover:text-amber-300"
                }`}
              >
                <BingoBallNavIcon className="w-4 h-4 lg:w-5 lg:h-5 shrink-0" />
                <span>BINGO</span>
              </button>

              <button
                onClick={() => {
                  setMoreOpen(false);
                  setTab("slot");
                }}
                className={`px-2 lg:px-3 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase transition whitespace-nowrap ${
                  tab === "slot" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white hover:bg-white/5 hover:text-amber-300"
                }`}
              >
                <Slot777NavIcon className="w-5 h-4 lg:w-6 lg:h-5 shrink-0" />
                <span>SLOTS</span>
              </button>

              <button
                onClick={() => {
                  setMoreOpen(false);
                  setTab("hilo");
                }}
                className={`px-2 lg:px-3 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase transition whitespace-nowrap ${
                  tab === "hilo" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white hover:bg-white/5 hover:text-amber-300"
                }`}
              >
                <HiLoNavIcon className="w-4 h-4 lg:w-5 lg:h-5 shrink-0" />
                <span>HI-LO</span>
              </button>

              <button
                onClick={() => {
                  setMoreOpen(false);
                  setTab("lucky50");
                }}
                className={`px-2 lg:px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase transition whitespace-nowrap ${
                  tab === "lucky50" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white hover:bg-white/5 hover:text-emerald-300"
                }`}
              >
                <Lucky50NavIcon className="w-4 h-4 lg:w-5 lg:h-5 shrink-0" />
                <span>LUCKY 50</span>
              </button>

              <button
                onClick={() => {
                  setMoreOpen(false);
                  setTab("crash");
                }}
                className={`px-2 lg:px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase transition whitespace-nowrap ${
                  tab === "crash" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white hover:bg-white/5 hover:text-amber-300"
                }`}
              >
                <CrashJetNavIcon className="w-4 h-4 lg:w-5 lg:h-5 shrink-0" />
                <span>CRASH</span>
              </button>

              <button
                onClick={() => {
                  setMoreOpen(false);
                  setTab("mines");
                }}
                className={`px-2 lg:px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase transition whitespace-nowrap ${
                  tab === "mines" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white hover:bg-white/5 hover:text-emerald-300"
                }`}
              >
                <MinesBombNavIcon className="w-4 h-4 lg:w-5 lg:h-5 shrink-0" />
                <span>MINES</span>
              </button>

              <button
                onClick={() => {
                  setMoreOpen(false);
                  setTab("keno");
                }}
                className={`px-2 lg:px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase transition whitespace-nowrap ${
                  tab === "keno" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white hover:bg-white/5 hover:text-amber-300"
                }`}
              >
                <KenoGridNavIcon className="w-4 h-4 lg:w-5 lg:h-5 shrink-0" />
                <span>KENO</span>
              </button>

              <button
                onClick={() => {
                  setMoreOpen(false);
                  setPromoOpen(true);
                }}
                className="px-2 lg:px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] lg:text-xs font-black tracking-wide uppercase text-white hover:bg-white/5 hover:text-amber-300 transition whitespace-nowrap"
              >
                <GiftPromoNavIcon className="w-4 h-4 lg:w-5 lg:h-5 shrink-0" />
                <span className="hidden xl:inline">PROMOTIONS</span>
                <span className="xl:hidden">PROMO</span>
              </button>

              <div className="relative flex items-stretch">
                <button
                  onClick={() => setMoreOpen((v) => !v)}
                  className="px-2 lg:px-3 py-1.5 flex items-center gap-1 text-[11px] lg:text-xs font-black tracking-wide uppercase text-white hover:bg-white/5 hover:text-amber-300 transition whitespace-nowrap"
                >
                  <span>MORE</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-[#F5B82E] transition-transform ${moreOpen ? "rotate-180" : ""}`} />
                </button>
                {moreOpen && (
                  <div className="absolute top-full left-0 mt-1.5 w-52 rounded-md bg-[#0E1016] border border-[#F5B82E]/50 shadow-2xl py-1.5 z-50 text-xs">
                    <button
                      onClick={() => {
                        setMoreOpen(false);
                        setPolicyModal("fairness");
                      }}
                      className="w-full text-left px-3.5 py-2 text-slate-200 hover:bg-amber-400/15 hover:text-amber-300 font-bold"
                    >
                      Provably Fair Seed Check
                    </button>
                    <button
                      onClick={() => {
                        setMoreOpen(false);
                        setPolicyModal("terms");
                      }}
                      className="w-full text-left px-3.5 py-2 text-slate-200 hover:bg-amber-400/15 hover:text-amber-300 font-bold"
                    >
                      Terms &amp; Game Rules
                    </button>
                    <button
                      onClick={() => {
                        setMoreOpen(false);
                        setPolicyModal("responsible");
                      }}
                      className="w-full text-left px-3.5 py-2 text-slate-200 hover:bg-amber-400/15 hover:text-amber-300 font-bold"
                    >
                      Responsible Gaming (18+)
                    </button>
                    <button
                      onClick={() => {
                        setMoreOpen(false);
                        setTab("account");
                      }}
                      className="w-full text-left px-3.5 py-2 text-slate-200 hover:bg-amber-400/15 hover:text-amber-300 font-bold"
                    >
                      Account &amp; KYC Settings
                    </button>
                  </div>
                )}
              </div>
            </nav>

            {/* Mobile Compact Icon Strip (< md) */}
            <nav className="flex md:hidden flex-1 min-w-0 items-stretch divide-x divide-white/10">
              <button
                onClick={() => setTab("bingo")}
                className={`flex-1 px-1.5 py-1.5 flex items-center justify-center gap-1 text-[10px] font-black uppercase transition ${
                  tab === "bingo" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white"
                }`}
                title="Bingo"
              >
                <BingoBallNavIcon className="w-5 h-5 shrink-0" />
                <span className="sr-only">BINGO</span>
              </button>
              <button
                onClick={() => setTab("slot")}
                className={`flex-1 px-1.5 py-1.5 flex items-center justify-center gap-1 text-[10px] font-black uppercase transition ${
                  tab === "slot" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white"
                }`}
                title="Slots"
              >
                <Slot777NavIcon className="w-6 h-5 shrink-0" />
                <span className="sr-only">SLOTS</span>
              </button>
              <button
                onClick={() => setTab("hilo")}
                className={`flex-1 px-1.5 py-1.5 flex items-center justify-center gap-1 text-[10px] font-black uppercase transition ${
                  tab === "hilo" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white"
                }`}
                title="Hi-Lo"
              >
                <HiLoNavIcon className="w-5 h-5 shrink-0" />
                <span className="sr-only">HI-LO</span>
              </button>
              <button
                onClick={() => setTab("lucky50")}
                className={`flex-1 px-1 py-1.5 flex items-center justify-center gap-1 text-[10px] font-black uppercase transition ${
                  tab === "lucky50" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white"
                }`}
                title="Lucky 50"
              >
                <Lucky50NavIcon className="w-4 h-4 shrink-0" />
                <span className="sr-only">LUCKY 50</span>
              </button>
              <button
                onClick={() => setTab("crash")}
                className={`flex-1 px-1 py-1.5 flex items-center justify-center gap-1 text-[10px] font-black uppercase transition ${
                  tab === "crash" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white"
                }`}
                title="Crash"
              >
                <CrashJetNavIcon className="w-4 h-4 shrink-0" />
                <span className="sr-only">CRASH</span>
              </button>
              <button
                onClick={() => setTab("mines")}
                className={`flex-1 px-1 py-1.5 flex items-center justify-center gap-1 text-[10px] font-black uppercase transition ${
                  tab === "mines" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white"
                }`}
                title="Mines"
              >
                <MinesBombNavIcon className="w-4 h-4 shrink-0" />
                <span className="sr-only">MINES</span>
              </button>
              <button
                onClick={() => setTab("keno")}
                className={`flex-1 px-1 py-1.5 flex items-center justify-center gap-1 text-[10px] font-black uppercase transition ${
                  tab === "keno" ? "bg-amber-400/20 text-[#F5B82E]" : "text-white"
                }`}
                title="Keno"
              >
                <KenoGridNavIcon className="w-4 h-4 shrink-0" />
                <span className="sr-only">KENO</span>
              </button>
              <button
                onClick={() => setPromoOpen(true)}
                className="px-2 py-1.5 flex items-center justify-center text-white hover:text-amber-300 transition"
                title="Promotions"
                aria-label="Promotions"
              >
                <GiftPromoNavIcon className="w-4 h-4 shrink-0" />
              </button>
            </nav>

            {/* Right Integrated Music + Gold [User Icon | Balance] & Green [Wallet+] Cluster */}
            <div className="ml-auto flex items-stretch shrink-0">
              <button
                onClick={() => {
                  const next = gameAudio.toggleMusic();
                  safeSetStorage("danabet_music", next ? "on" : "off");
                  setMusicOn(next);
                }}
                title={musicOn ? "Dynamic Music ON (Click to Mute)" : "Dynamic Music OFF (Click to Play)"}
                aria-label="Toggle Dynamic Background Music"
                className={`px-2 sm:px-2.5 py-1.5 flex items-center gap-1 border-l border-white/10 text-[10px] font-black uppercase tracking-wider transition ${
                  musicOn ? "text-[#F5B82E] bg-amber-400/10 hover:bg-amber-400/20" : "text-slate-400 hover:text-white"
                }`}
              >
                {musicOn ? <Music className="w-3.5 h-3.5 animate-pulse" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden xl:inline">{musicOn ? "MUSIC" : "MUTED"}</span>
              </button>

              {/* Combined Gold Capsule: User Icon | Live Balance */}
              <div className="flex items-stretch bg-gradient-to-b from-[#FFE680] via-[#F5B82E] to-[#C8820A] text-slate-950 border-l-2 border-amber-200/80 shadow-inner">
                <button
                  onClick={() => {
                    setMoreOpen(false);
                    if (token && user) setTab("account");
                    else setAuthModalOpen(true);
                  }}
                  className="px-2.5 sm:px-3 py-1.5 flex items-center justify-center hover:brightness-105 transition"
                  title={user ? `My Account (${user.phone})` : "My Account / Sign In"}
                  aria-label="My Account"
                >
                  <UserIcon className="w-4 h-4 sm:w-[18px] sm:h-[18px] fill-slate-950 text-slate-950 shrink-0" />
                </button>
                <button
                  onClick={() => {
                    setMoreOpen(false);
                    if (token && user) setTab("wallet");
                    else setAuthModalOpen(true);
                  }}
                  className="px-2 sm:px-3 py-1.5 border-l border-slate-950/25 bg-black/10 hover:bg-black/15 flex flex-col justify-center items-end leading-none transition"
                  title="Wallet Balance"
                >
                  <span className="text-[7px] sm:text-[8px] font-black uppercase tracking-wider text-slate-900/75">
                    {token && user ? "BAL" : "GUEST"}
                  </span>
                  <span className="text-[10px] sm:text-xs font-black font-mono-num text-slate-950 whitespace-nowrap">
                    {token && user ? formatEtb(wallet?.spendable ?? 0) : "SIGN IN"}
                  </span>
                </button>
              </div>

              {/* Glossy Green Deposit Button (Wallet + Symbol Icon) */}
              <button
                onClick={() => {
                  setMoreOpen(false);
                  if (token && user) setTab("wallet");
                  else setAuthModalOpen(true);
                }}
                title="Deposit ETB"
                aria-label="Deposit ETB"
                className="px-2.5 sm:px-3.5 py-1.5 flex items-center justify-center bg-gradient-to-b from-emerald-400 via-emerald-600 to-emerald-800 hover:brightness-110 text-white border-l-2 border-amber-300 rounded-r-[4px] shadow-inner transition active:scale-[0.98]"
              >
                <WalletPlusDepositIcon className="w-6 h-5 sm:w-7 sm:h-5 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed top-20 right-4 z-50 max-w-sm">
          <div
            className={`px-4 py-3 rounded-md text-xs font-bold shadow-xl border backdrop-blur-md ${
              toast.isError
                ? "bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/90 dark:border-rose-500/60 dark:text-rose-100"
                : "bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/90 dark:border-emerald-500/60 dark:text-emerald-100"
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      {/* Quick Sign In Modal */}
      {authModalOpen && !token && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative w-full max-w-md">
            <button
              onClick={() => setAuthModalOpen(false)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded bg-white dark:bg-[#141B2D] border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white flex items-center justify-center shadow-lg z-10"
            >
              <X className="w-4 h-4" />
            </button>
            {renderAuthCard()}
          </div>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-5 space-y-3 sm:space-y-5 pb-20 md:pb-6">
        {/* Welcome / Instant Demo Hero when logged out on Bingo/Slot */}
        {!token && (tab === "bingo" || tab === "slot") && (
          <div className="rounded-md bg-white dark:bg-gradient-to-r dark:from-[#141B2D] dark:via-[#111726] dark:to-[#0E131F] border border-slate-200 dark:border-white/[0.08] p-3 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm dark:shadow-xl">
            <div className="max-w-xl">
              <h1 className="text-sm sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">{t(locale, "heroTitle")}</h1>
              <p className="hidden sm:block text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t(locale, "heroSubtitle")}</p>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                disabled={authLoading}
                onClick={handleInstantDemoLogin}
                className="flex-1 sm:flex-initial px-3.5 py-2 rounded bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.98]"
              >
                <Zap className="w-3.5 h-3.5" />
                {t(locale, "quickDemoLogin")}
              </button>
              <button
                onClick={() => setAuthModalOpen(true)}
                className="px-3.5 py-2 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-[#07090F] dark:hover:bg-white/5 dark:border-white/10 dark:text-white font-bold text-xs transition active:scale-[0.98]"
              >
                {t(locale, "register")}
              </button>
            </div>
          </div>
        )}

        {tab === "bingo" && (
          <BingoHall
            locale={locale}
            token={token}
            onBalanceChange={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "slot" && (
          <DemoSlot
            locale={locale}
            token={token}
            demoBalance={demoBalance}
            onDemoBalanceUpdate={setDemoBalance}
            onToast={showToast}
          />
        )}
        {tab === "hilo" && (
          <HiLoGame
            locale={locale}
            token={token}
            walletSpendable={wallet?.spendable ?? 0}
            demoBalance={demoBalance}
            onDemoBalanceUpdate={setDemoBalance}
            onWalletRefresh={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "lucky50" && (
          <Lucky50Hall
            locale={locale}
            token={token}
            walletSpendable={wallet?.spendable ?? 0}
            onWalletRefresh={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "crash" && (
          <CrashGame
            locale={locale}
            token={token}
            walletSpendable={wallet?.spendable ?? 0}
            demoBalance={demoBalance}
            onDemoBalanceUpdate={setDemoBalance}
            onWalletRefresh={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "mines" && (
          <MinesGame
            locale={locale}
            token={token}
            walletSpendable={wallet?.spendable ?? 0}
            demoBalance={demoBalance}
            onDemoBalanceUpdate={setDemoBalance}
            onWalletRefresh={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "keno" && (
          <KenoGame
            locale={locale}
            token={token}
            walletSpendable={wallet?.spendable ?? 0}
            demoBalance={demoBalance}
            onDemoBalanceUpdate={setDemoBalance}
            onWalletRefresh={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "wallet" && (
          <WalletPanel
            locale={locale}
            token={token}
            wallet={wallet}
            onBalanceChange={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "account" && (
          <div className="max-w-md mx-auto space-y-5">
            {!user ? (
              renderAuthCard()
            ) : (
              <div className="space-y-4">
                <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-6 space-y-3 shadow-sm dark:shadow-xl">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Signed-in Player</div>
                      <div className="font-bold text-slate-900 dark:text-white text-lg font-mono-num">{user.phone}</div>
                    </div>
                    <button
                      onClick={handleLogout}
                      className="text-xs px-3.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-white/5 dark:hover:bg-white/10 dark:border-transparent dark:text-slate-200 font-semibold"
                    >
                      {t(locale, "logout")}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.06] text-xs">
                    <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-transparent p-3 rounded">
                      <span className="text-slate-500 dark:text-slate-400 block">KYC Tier</span>
                      <strong className="text-emerald-600 dark:text-emerald-400 font-mono-num">Level {user.kycLevel}</strong>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#07090F] border border-slate-200 dark:border-transparent p-3 rounded">
                      <span className="text-slate-500 dark:text-slate-400 block">Referral Code</span>
                      <strong className="text-amber-700 dark:text-[#F5B82E] font-mono-num">{user.referralCode}</strong>
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/[0.08] rounded-md p-6 space-y-3 shadow-sm dark:shadow-xl">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{t(locale, "kycTitle")}</div>
                  <input
                    placeholder="National ID / Fayda # (e.g. FAYDA-991122)"
                    value={kycRef}
                    onChange={(e) => setKycRef(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#07090F] border border-slate-300 dark:border-white/10 rounded px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                  <button
                    onClick={async () => {
                      try {
                        await apiFetch("/me/kyc", {
                          method: "POST",
                          token,
                          body: JSON.stringify({ type: "national_id", reference: kycRef }),
                        });
                        setKycRef("");
                        showToast("KYC submitted for admin review");
                      } catch (e) {
                        showToast((e as Error).message, true);
                      }
                    }}
                    className="w-full py-2.5 rounded bg-[#F5B82E] text-slate-950 font-bold text-xs"
                  >
                    {t(locale, "kycSubmit")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Policy / Compliance Info Modal */}
      {policyModal && (
        <div
          onClick={() => setPolicyModal(null)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-md bg-white dark:bg-[#0E131F] border border-slate-200 dark:border-white/15 p-5 sm:p-6 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-2.5">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {policyModal === "terms"
                  ? "Terms & Conditions"
                  : policyModal === "privacy"
                    ? "Privacy & Data Security"
                    : policyModal === "responsible"
                      ? "Responsible Gaming (18+)"
                      : "Provably Fair RNG & Audit"}
              </h3>
              <button
                onClick={() => setPolicyModal(null)}
                className="p-1 rounded bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {policyModal === "terms" &&
                "Danabet operates exclusively in Ethiopian Birr (ETB) for verified adult players aged 18 and older. All Bingo room tickets and slot wagers settle atomically via our double-entry ledger. Demo Slots use isolated virtual play credits with zero real-money risk."}
              {policyModal === "privacy" &&
                "Your account credentials, phone verification, and KYC references are encrypted in transit and stored with strict access controls. Session tokens are never exposed to third-party trackers."}
              {policyModal === "responsible" &&
                "Gambling should always remain entertainment. Play strictly within your budget and only if you are aged 18 or older."}
              {policyModal === "fairness" &&
                "Every Bingo round publishes a cryptographic SHA-256 server seed hash in the lobby before drawing begins and reveals the seed upon settlement. Demo Slots operate at a verified 96.46% theoretical RTP."}
            </p>
            <button
              onClick={() => setPolicyModal(null)}
              className="w-full py-2 rounded bg-[#F5B82E] text-slate-950 font-extrabold text-xs"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Promotions Modal */}
      {promoOpen && (
        <div
          onClick={() => setPromoOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-md bg-gradient-to-b from-[#1A1409] to-[#0B0B0F] border-2 border-[#F5B82E] p-5 sm:p-6 shadow-2xl space-y-4 text-white"
          >
            <div className="flex items-center justify-between border-b border-amber-400/25 pb-2.5">
              <h3 className="text-sm sm:text-base font-black text-[#F5B82E] flex items-center gap-2">
                <Gift className="w-4 h-4" />
                DANABET PROMOTIONS &amp; BONUSES
              </h3>
              <button
                onClick={() => setPromoOpen(false)}
                className="p-1 rounded bg-white/10 hover:bg-white/20 text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="p-3 rounded bg-black/50 border border-amber-400/35 flex items-center justify-between gap-3">
                <div>
                  <div className="font-black text-amber-300">WEED 700x BAR BONUS</div>
                  <div className="text-[11px] text-slate-300">Land 3× Weed symbols anywhere in Addis Bar Slots for 30x–700x!</div>
                </div>
                <button
                  onClick={() => {
                    setPromoOpen(false);
                    setTab("slot");
                  }}
                  className="px-3 py-1.5 rounded bg-[#F5B82E] text-slate-950 font-black text-[11px] shrink-0"
                >
                  PLAY
                </button>
              </div>
              <div className="p-3 rounded bg-black/50 border border-emerald-400/35 flex items-center justify-between gap-3">
                <div>
                  <div className="font-black text-emerald-300">LIVE BINGO 1–100 ROOMS</div>
                  <div className="text-[11px] text-slate-300">Entry from 10 ETB to 200 ETB with instant payouts &amp; live voice calls.</div>
                </div>
                <button
                  onClick={() => {
                    setPromoOpen(false);
                    setTab("bingo");
                  }}
                  className="px-3 py-1.5 rounded bg-emerald-500 text-slate-950 font-black text-[11px] shrink-0"
                >
                  JOIN
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modern Black & Yellow Gradient Betting Platform Footer */}
      <footer className="relative mt-8 border-t-2 border-[#F5B82E] bg-gradient-to-br from-[#060608] via-[#151107] to-[#432D04] text-slate-200 pb-20 md:pb-8 overflow-hidden">
        <div className="pointer-events-none absolute -top-24 right-0 w-96 h-96 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
          {/* Top Footer Bar: Condensed Ethiopian Payment Bank Icons + Top-Right Language & Theme Switchers */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-amber-400/20">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              {[
                { name: "Telebirr", icon: <TelebirrIcon className="w-4 h-4 shrink-0" /> },
                { name: "CBE", icon: <CBEIcon className="w-4 h-4 shrink-0" /> },
                { name: "CBEBirr", icon: <CBEBirrIcon className="w-4 h-4 shrink-0" /> },
                { name: "Awash", icon: <AwashIcon className="w-4 h-4 shrink-0" /> },
                { name: "Abyssinia", icon: <AbyssiniaIcon className="w-4 h-4 shrink-0" /> },
              ].map((bank) => (
                <span
                  key={bank.name}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-black/60 border border-amber-400/35 text-[11px] font-bold text-amber-100 shadow-sm"
                >
                  {bank.icon}
                  <span>{bank.name}</span>
                </span>
              ))}
            </div>

            {/* Footer Top-Right: Sliding Language Toggle & Theme Switcher (Mobile + Desktop) */}
            <div className="flex items-center gap-2 ml-auto">
              <button
                onClick={toggleLocale}
                role="switch"
                aria-checked={locale === "am"}
                aria-label="Toggle language EN / AM"
                className="relative inline-flex items-center w-[94px] h-8 rounded-full bg-black/75 border border-amber-400/50 p-0.5 shadow-inner transition"
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-[44px] h-[26px] rounded-full bg-gradient-to-b from-[#FFE074] to-[#E59D12] shadow transition-transform duration-200 ${
                    locale === "am" ? "translate-x-[44px]" : "translate-x-0"
                  }`}
                />
                <span
                  className={`relative z-10 flex-1 flex items-center justify-center gap-1 text-[10px] font-black transition-colors ${
                    locale === "en" ? "text-slate-950" : "text-slate-300"
                  }`}
                >
                  <FlagUS className="w-3.5 h-2.5 rounded-[1px]" />
                  EN
                </span>
                <span
                  className={`relative z-10 flex-1 flex items-center justify-center gap-1 text-[10px] font-black transition-colors ${
                    locale === "am" ? "text-slate-950" : "text-slate-300"
                  }`}
                >
                  <FlagET className="w-3.5 h-2.5 rounded-[1px]" />
                  AM
                </span>
              </button>

              <button
                onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}
                aria-label="Toggle theme"
                title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
                className="w-8 h-8 rounded-md bg-black/75 hover:bg-black border border-amber-400/50 flex items-center justify-center transition shadow-inner"
              >
                {theme === "dark" ? <Sun className="w-4 h-4 text-[#F5B82E]" /> : <Moon className="w-4 h-4 text-sky-300" />}
              </button>
            </div>
          </div>

          {/* Trust & Security Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600/25 text-rose-200 border border-rose-400/50 text-[11px] font-black">
              18+ ONLY
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/45 text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" /> Provably Fair
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-400/15 text-amber-200 border border-amber-400/45 text-[11px] font-bold">
              <Lock className="w-3.5 h-3.5 text-[#F5B82E]" /> SSL Secured
            </span>
          </div>

          {/* 4-Column Footer Navigation */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-xs">
            <div className="col-span-2 md:col-span-1 space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded bg-gradient-to-br from-[#FFE074] via-[#F5B82E] to-amber-600 text-slate-950 font-black flex items-center justify-center text-sm shadow">
                  D
                </div>
                <span className="font-black tracking-wider text-[#F5B82E] text-sm">DANABET</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-300/90">
                Ethiopia&apos;s fast, transparent ETB Bingo Hall and Demo Slots platform built on real-time draws and double-entry ledger integrity.
              </p>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                24/7 Live Rooms &amp; Cashier Online
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-[#F5B82E]">
                Games
              </div>
              <ul className="space-y-1.5 text-[11px] text-slate-300">
                <li>
                  <button onClick={() => setTab("bingo")} className="hover:text-[#F5B82E] transition">
                    Live Bingo Houses (10–200 ETB)
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("bingo")} className="hover:text-[#F5B82E] transition">
                    Cartela 1–100 Instant Draw
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("slot")} className="hover:text-[#F5B82E] transition">
                    Addis Bar Demo Slots (96.46% RTP)
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("hilo")} className="hover:text-[#F5B82E] transition">
                    High or Low (Equal = 1x Win)
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("lucky50")} className="hover:text-[#F5B82E] transition">
                    Lucky 50 Rooms (60% / 20% / 20%)
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("crash")} className="hover:text-[#F5B82E] transition">
                    Addis Jet Crash (Multi-Room)
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("mines")} className="hover:text-[#F5B82E] transition">
                    Danabet Mines (5×5 Gems)
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("keno")} className="hover:text-[#F5B82E] transition">
                    Quick Draw Keno (1–80)
                  </button>
                </li>
                <li>
                  <button onClick={() => setPolicyModal("fairness")} className="hover:text-[#F5B82E] transition">
                    Provably Fair Seed Verification
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-[#F5B82E]">
                Wallet &amp; Account
              </div>
              <ul className="space-y-1.5 text-[11px] text-slate-300">
                <li>
                  <button onClick={() => setTab("wallet")} className="hover:text-[#F5B82E] transition">
                    Deposit ETB
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("wallet")} className="hover:text-[#F5B82E] transition">
                    Withdraw Winnings
                  </button>
                </li>
                <li>
                  <button onClick={() => setTab("account")} className="hover:text-[#F5B82E] transition">
                    KYC Verification
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-[#F5B82E]">
                Legal &amp; Safety
              </div>
              <ul className="space-y-1.5 text-[11px] text-slate-300">
                <li>
                  <button onClick={() => setPolicyModal("terms")} className="hover:text-[#F5B82E] transition">
                    Terms &amp; Conditions
                  </button>
                </li>
                <li>
                  <button onClick={() => setPolicyModal("privacy")} className="hover:text-[#F5B82E] transition">
                    Privacy &amp; Security Policy
                  </button>
                </li>
                <li>
                  <button onClick={() => setPolicyModal("responsible")} className="hover:text-[#F5B82E] transition">
                    Responsible Gaming (18+)
                  </button>
                </li>
                <li>
                  <button onClick={() => setPolicyModal("fairness")} className="hover:text-[#F5B82E] transition">
                    Game Rules &amp; Payouts
                  </button>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom Legal & Responsible Gaming Copyright Bar */}
          <div className="pt-5 border-t border-amber-400/20 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-100/75">
            <div>
              © {new Date().getFullYear()} Danabet Entertainment. All rights reserved. • Addis Ababa, Ethiopia • Currency: ETB
            </div>
            <div>
              Play responsibly. Participation is strictly restricted to adults aged 18+.
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#07090F]/95 backdrop-blur-xl border-t border-slate-200 dark:border-white/[0.08] grid grid-cols-5">
        {navItems.map((n) => (
          <button
            key={n.id}
            onClick={() => setTab(n.id)}
            className={`py-2.5 flex flex-col items-center justify-center gap-1 text-[10px] font-bold transition ${
              tab === n.id ? "text-amber-600 dark:text-[#F5B82E]" : "text-slate-500 dark:text-slate-400"
            }`}
          >
            {n.icon}
            <span className="truncate max-w-full px-1">{n.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
