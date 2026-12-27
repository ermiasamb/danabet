"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, Gamepad2, Wallet, User as UserIcon, X, Zap, Sun, Moon, ShieldCheck, Lock, ChevronDown, Gift, Dices, VolumeX, Menu } from "lucide-react";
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
import { GameModeSwitcher } from "@/components/GameModeSwitcher";
import {
  WingedGoldCrest,
  BingoBallNavIcon,
  Slot777NavIcon,
  HiLoNavIcon,
  Lucky50NavIcon,
  CrashJetNavIcon,
  MinesBombNavIcon,
  KenoGridNavIcon,
  WalletPlusDepositIcon,
  FlagUS,
  FlagET,
} from "@/components/NavIcons";

type Tab = "home" | "bingo" | "slot" | "crash" | "mines" | "keno" | "hilo" | "lucky50" | "wallet" | "account";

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
  const [tab, setTab] = useState<Tab>("home");
  const [token, setToken] = useState<string | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [gameMode, setGameMode] = useState<"demo" | "real">("demo");
  const [pageLoading, setPageLoading] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<{ balance: number; lockedBalance: number; spendable: number } | null>(null);
  const [demoBalance, setDemoBalance] = useState(100000);
  const [homeWins, setHomeWins] = useState<Array<{ id: string; playerLabel: string; roomName: string; payoutAmount: number; settledAt: string }>>([]);
  const [homeWinsLoading, setHomeWinsLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [policyModal, setPolicyModal] = useState<"terms" | "privacy" | "responsible" | "fairness" | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const previousTabRef = useRef<Tab | null>(null);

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
    gameAudio.setScene(tab === "home" ? "bingo" : tab);
  }, [tab]);

  useEffect(() => {
    if (previousTabRef.current === null) {
      previousTabRef.current = tab;
      return;
    }
    if (previousTabRef.current === tab) return;
    previousTabRef.current = tab;
    setPageLoading(true);
    const timer = window.setTimeout(() => setPageLoading(false), 850);
    return () => window.clearTimeout(timer);
  }, [tab]);

  useEffect(() => {
    if (tab !== "home") return;
    let alive = true;
    const loadWins = async () => {
      if (alive) setHomeWinsLoading(true);
      try {
        const result = await apiFetch<{ items: Array<{ id: string; playerLabel: string; roomName: string; payoutAmount: number; settledAt: string }> }>("/crash/leaderboard?filter=daily");
        if (alive) setHomeWins(result.items.slice(0, 12));
      } catch {
        if (alive) setHomeWins([]);
      } finally {
        if (alive) setHomeWinsLoading(false);
      }
    };
    void loadWins();
    const timer = window.setInterval(loadWins, 30000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [tab]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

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
      setSessionEpoch((epoch) => epoch + 1);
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
    setSessionEpoch((epoch) => epoch + 1);
    setUser(null);
    setWallet(null);
    showToast("Signed out");
  };

  const navItems: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "home", label: "Home", icon: <Sparkles className="w-4 h-4" /> },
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
      {/* Fixed casino navigation rail */}
      <aside className={`hidden md:flex fixed inset-y-0 left-0 z-50 flex-col overflow-y-auto bg-slate-50 dark:bg-[#171d37] border-r border-slate-200 dark:border-white/[0.06] transition-[width] duration-200 ${sidebarCollapsed ? "w-20" : "w-64"}`}>
        <div className="border-b border-slate-200 dark:border-white/[0.06]">
          <div className="flex h-16 items-center gap-2 border-b border-slate-200 px-2 dark:border-white/[0.06]">
            <button onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label="Toggle sidebar" title="Toggle sidebar" className="flex h-10 w-10 shrink-0 items-center justify-center text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-white/5"><Menu className="w-5 h-5" /></button>
            <button onClick={() => setTab("home")} aria-label="Danabet home" className={`flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left hover:bg-slate-200 dark:hover:bg-white/[0.04] ${sidebarCollapsed ? "justify-center" : ""}`}>
              <WingedGoldCrest className="h-7 w-9 shrink-0" />
              {!sidebarCollapsed && <span className="truncate text-sm font-black tracking-[0.15em] text-slate-900 dark:text-white">DANABET</span>}
            </button>
          </div>
          {!sidebarCollapsed && <div className="mx-2 mb-3 flex items-center justify-between bg-slate-200 dark:bg-[#202744] px-3 py-2.5">
            <div><div className="text-sm font-black text-slate-900 dark:text-white">Weekly Raffle</div><div className="text-[10px] font-bold text-amber-700 dark:text-amber-300">PLAY &amp; WIN ETB</div></div>
            <Gift className="w-5 h-5 text-amber-300" />
          </div>}
        </div>
        <div className="flex-1 p-2 text-sm">
          {[
            { label: "Home", icon: <Sparkles className="w-4 h-4" />, action: () => setTab("home"), id: "home" },
            { label: "Favorites", icon: <span className="text-base">☆</span>, action: () => { setTab("home"); window.setTimeout(() => document.getElementById("home-favorites")?.scrollIntoView({ behavior: "smooth" }), 80); }, id: "favorites" },
            { label: "Recently Played", icon: <span className="text-base">◷</span>, action: () => { setTab("home"); window.setTimeout(() => document.getElementById("home-games")?.scrollIntoView({ behavior: "smooth" }), 80); }, id: "recent" },
            { label: "New Releases", icon: <Sparkles className="w-4 h-4" />, action: () => { setTab("home"); window.setTimeout(() => document.getElementById("home-games")?.scrollIntoView({ behavior: "smooth" }), 80); }, id: "new" },
          ].map((item) => <button key={item.id} onClick={item.action} title={sidebarCollapsed ? item.label : undefined}
            className={`mb-1 flex w-full items-center gap-3 px-3 py-2.5 text-left text-[13px] font-semibold transition ${tab === item.id ? "bg-[#273456] text-sky-200" : "text-slate-700 hover:bg-slate-200 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/[0.05] dark:hover:text-white"} ${sidebarCollapsed ? "justify-center px-1" : ""}`}>
            <span className="flex w-5 justify-center text-slate-400">{item.icon}</span>{!sidebarCollapsed && item.label}
          </button>)}
          {!sidebarCollapsed && <div className="mt-4 mb-2 flex items-center justify-between border-t border-slate-200 px-3 pt-4 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:border-white/[0.06] dark:text-slate-400"><span>Casino</span><ChevronDown className="w-3.5 h-3.5" /></div>}
          {([
            { id: "bingo" as const, label: "Live Bingo", icon: <BingoBallNavIcon className="w-5 h-5" /> },
            { id: "slot" as const, label: "Slots", icon: <Slot777NavIcon className="w-5 h-5" /> },
            { id: "crash" as const, label: "Crash", icon: <CrashJetNavIcon className="w-5 h-5" /> },
            { id: "mines" as const, label: "Mines", icon: <MinesBombNavIcon className="w-5 h-5" /> },
            { id: "keno" as const, label: "Keno", icon: <KenoGridNavIcon className="w-5 h-5" /> },
            { id: "hilo" as const, label: "Hi-Lo", icon: <HiLoNavIcon className="w-5 h-5" /> },
            { id: "lucky50" as const, label: "Lucky 50", icon: <Lucky50NavIcon className="w-5 h-5" /> },
          ]).map((item) => <button key={item.id} onClick={() => setTab(item.id)} title={sidebarCollapsed ? item.label : undefined}
            className={`mb-1 flex w-full items-center gap-3 px-3 py-2.5 text-left text-[13px] font-semibold transition ${tab === item.id ? "bg-[#273456] text-sky-200" : "text-slate-700 hover:bg-slate-200 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/[0.05] dark:hover:text-white"} ${sidebarCollapsed ? "justify-center px-1" : ""}`}>
            <span className="flex w-5 justify-center">{item.icon}</span>{!sidebarCollapsed && item.label}
          </button>)}
          <button onClick={() => setPromoOpen(true)} title={sidebarCollapsed ? "Promotions" : undefined}
            className={`mt-3 flex w-full items-center gap-3 px-3 py-2.5 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-200 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/[0.05] dark:hover:text-white ${sidebarCollapsed ? "justify-center px-1" : ""}`}>
            <Gift className="w-5 h-5 text-amber-300" />{!sidebarCollapsed && "Promotions"}
          </button>
        </div>
        <div className="border-t border-slate-200 p-3 dark:border-white/[0.06]">
          <button onClick={() => token ? setTab("account") : setAuthModalOpen(true)} title={sidebarCollapsed ? (token ? "Account" : "Sign in") : undefined}
            className={`flex w-full items-center gap-3 bg-slate-200 dark:bg-[#202744] px-3 py-2.5 text-left text-xs font-bold text-slate-900 hover:bg-slate-300 dark:text-white dark:hover:bg-[#293352] ${sidebarCollapsed ? "justify-center px-1" : ""}`}>
            <UserIcon className="w-4 h-4 text-sky-300" />{!sidebarCollapsed && (token ? user?.phone ?? "My Account" : "Sign in / Register")}
          </button>
        </div>
      </aside>

      {/* Casino header and account controls */}
      <header className={`sticky top-0 z-40 w-full px-0 pt-0 pb-0 bg-white/95 dark:bg-[#171d37]/95 backdrop-blur-md ${sidebarCollapsed ? "md:ml-20 md:w-[calc(100%-5rem)]" : "md:ml-64 md:w-[calc(100%-16rem)]"}`}>
        <div className="w-full">
          <div className="relative w-full border-0 border-b border-white/[0.08] rounded-none bg-gradient-to-r from-slate-50/98 via-white/98 to-slate-50/98 dark:from-[#0B101E]/98 dark:via-[#12182B]/98 dark:to-[#0B101E]/98 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-2xl">

            {/* Top Primary Row: Brand Left + Action & Account Cluster Right (Zero Overflow) */}
            <div className="flex items-center justify-between gap-2 px-2.5 sm:px-4 py-2">
              {/* Brand Emblem: Floating Winged Crest + DANABET Wordmark */}
              <button
                onClick={() => {
                  setMoreOpen(false);
                  setMobileMenuOpen(false);
                  setTab("home");
                }}
                className="group flex items-center gap-2 pr-2 py-0.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B82E] shrink-0 transition md:hidden"
                title="Danabet Home"
                aria-label="Danabet Home"
              >
                <div className="relative flex items-center justify-center">
                  <div className="pointer-events-none absolute inset-0 rounded-full bg-amber-400/20 blur-md opacity-60 group-hover:opacity-100 group-hover:scale-125 transition duration-300" />
                  <WingedGoldCrest className="relative w-8 h-6 sm:w-10 sm:h-7 animate-crest-float group-hover:scale-110 group-hover:-rotate-3 transition-transform duration-300 drop-shadow-[0_2px_8px_rgba(245,184,46,0.45)]" />
                </div>
                <div className="flex flex-col leading-none text-left">
                  <span className="text-sm sm:text-base font-black tracking-[0.14em] uppercase bg-gradient-to-r from-[#FFF5C0] via-[#F5B82E] to-amber-400 bg-clip-text text-transparent">
                    DANABET
                  </span>
                  <span className="inline-flex items-center gap-1 text-[8px] sm:text-[9px] font-bold uppercase tracking-widest text-emerald-400/90 mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                    <span>LIVE CASINO</span>
                  </span>
                </div>
              </button>

              {/* Right Action Cluster: Account, Wallet, and Quick Actions */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Language & Theme quick pills on Desktop sm+ */}
                <button
                  onClick={toggleLocale}
                  title="Switch Language (English / Amharic)"
                  aria-label="Switch Language"
                  className="hidden sm:flex h-8 sm:h-9 px-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[10px] font-black text-slate-200 items-center gap-1 transition active:scale-95"
                >
                  {locale === "en" ? <FlagUS className="w-4 h-3" /> : <FlagET className="w-4 h-3" />}
                  <span>{locale === "en" ? "EN" : "አማ"}</span>
                </button>

                <button
                  onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}
                  title={theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme"}
                  aria-label={theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme"}
                  className="hidden sm:flex h-8 sm:h-9 w-8 sm:w-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-200 items-center justify-center transition active:scale-95"
                >
                  {theme === "dark" ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-sky-300" />}
                </button>

                {/* Animated Equalizer Music Toggle */}
                <button
                  onClick={() => {
                    const next = gameAudio.toggleMusic();
                    safeSetStorage("danabet_music", next ? "on" : "off");
                    setMusicOn(next);
                  }}
                  title={musicOn ? "Dynamic Music ON (Click to Mute)" : "Dynamic Music OFF (Click to Play)"}
                  aria-label={musicOn ? "Mute background music" : "Play background music"}
                  className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-xl border flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B82E] ${
                    musicOn
                      ? "bg-amber-400/15 border-[#F5B82E]/50 text-[#F5B82E] hover:bg-amber-400/25"
                      : "bg-white/[0.04] border-white/10 text-slate-400 hover:text-white"
                  }`}
                >
                  {musicOn ? (
                    <span className="inline-flex items-end gap-[2px] h-3.5 w-3.5 justify-center" aria-hidden="true">
                      <span className="w-[2.5px] h-3 rounded-full bg-[#F5B82E] animate-eq-1" />
                      <span className="w-[2.5px] h-3.5 rounded-full bg-amber-300 animate-eq-2" />
                      <span className="w-[2.5px] h-2.5 rounded-full bg-[#F5B82E] animate-eq-3" />
                    </span>
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden md:inline">{musicOn ? "MUSIC" : "MUTED"}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => { setMoreOpen(false); setMobileMenuOpen(false); if (token && user) setTab("account"); else { setAuthMode("login"); setAuthModalOpen(true); } }}
                    title="My Account"
                    aria-label="My Account"
                    className="flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition hover:bg-white/[0.1] active:scale-95 sm:w-auto sm:px-2.5"
                  >
                    <UserIcon className="h-4 w-4 shrink-0" /><span className="hidden text-[10px] font-black sm:inline">ACCOUNT</span>
                  </button>
                  <button
                    onClick={() => { setMoreOpen(false); setMobileMenuOpen(false); if (token && user) setTab("wallet"); else { setAuthMode("login"); setAuthModalOpen(true); } }}
                    title="Deposit ETB"
                    aria-label="Deposit ETB"
                    className="flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition hover:bg-white/[0.1] active:scale-95 sm:w-auto sm:px-2.5"
                  >
                    <WalletPlusDepositIcon className="h-4 w-5 shrink-0" /><span className="hidden text-[10px] font-black sm:inline">DEPOSIT</span>
                  </button>
                </div>

                {/* Mobile All-Games & Settings Drawer Toggle (< md) */}
                <button
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  aria-expanded={mobileMenuOpen}
                  aria-label={mobileMenuOpen ? "Close game menu" : "Open game menu"}
                  className="md:hidden h-8 w-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-amber-300 flex items-center justify-center transition active:scale-95"
                >
                  {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center justify-end gap-0.5 border-t border-slate-200/70 px-2 py-1.5 dark:border-white/[0.08] lg:gap-1.5 lg:px-4">
              {([
                { id: "home" as const, label: "HOME", icon: <Sparkles className="h-3.5 w-3.5" /> },
                { id: "bingo" as const, label: "BINGO", icon: <BingoBallNavIcon className="h-4 w-4" /> },
                { id: "slot" as const, label: "SLOTS", icon: <Slot777NavIcon className="h-4 w-4" /> },
                { id: "crash" as const, label: "CRASH", icon: <CrashJetNavIcon className="h-4 w-4" /> },
                { id: "mines" as const, label: "MINES", icon: <MinesBombNavIcon className="h-4 w-4" /> },
                { id: "keno" as const, label: "KENO", icon: <KenoGridNavIcon className="h-4 w-4" /> },
                { id: "hilo" as const, label: "HI-LO", icon: <HiLoNavIcon className="h-4 w-4" /> },
                { id: "lucky50" as const, label: "LUCKY 50", icon: <Lucky50NavIcon className="h-4 w-4" /> },
              ]).map((item) => (
                <button key={item.id} onClick={() => setTab(item.id)} aria-current={tab === item.id ? "page" : undefined}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1.5 text-[8px] font-black tracking-wide transition hover:bg-slate-200 dark:hover:bg-white/[0.08] sm:px-2 sm:text-[9px] lg:gap-1.5 lg:px-2.5 ${tab === item.id ? "bg-amber-400/15 text-amber-700 dark:text-amber-200" : "text-slate-600 dark:text-slate-300"}`}>
                  {item.icon}<span>{item.label}</span>
                </button>
              ))}
            </nav>
          </div>
        </div>
      </header>
      {mobileMenuOpen && <div className="md:hidden fixed inset-x-0 top-[58px] z-40 border-b border-slate-200 bg-white p-3 shadow-2xl dark:border-white/10 dark:bg-[#171d37]">
        <div className="grid grid-cols-2 gap-2">{navItems.map((item) => <button key={item.id} onClick={() => { setTab(item.id); setMobileMenuOpen(false); }} className="flex items-center gap-2 bg-slate-100 px-3 py-3 text-left text-xs font-bold text-slate-800 dark:bg-[#222b49] dark:text-white">{item.icon}{item.label}</button>)}
          {([['bingo', 'Live Bingo'], ['slot', 'Slots'], ['hilo', 'Hi-Lo'], ['lucky50', 'Lucky 50']] as Array<[Tab, string]>).map(([id, label]) => <button key={id} onClick={() => { setTab(id); setMobileMenuOpen(false); }} className="bg-slate-100 px-3 py-3 text-left text-xs font-bold text-slate-800 dark:bg-[#222b49] dark:text-white">{label}</button>)}
        </div>
      </div>}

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
      <main key={`${tab}-${sessionEpoch}`} className={`flex-1 w-full max-w-none px-3 sm:px-6 py-4 sm:py-6 space-y-5 pb-24 md:pb-8 animate-data-reveal ${sidebarCollapsed ? "md:ml-20 md:w-[calc(100%-5rem)]" : "md:ml-64 md:w-[calc(100%-16rem)]"}`}>
        {/* Landing hero */}
        {tab === "home" && (
          <section className="grid min-h-[300px] lg:min-h-[350px] grid-cols-1 gap-4 overflow-hidden bg-slate-100 dark:bg-[#111a36] p-4 sm:p-8 lg:grid-cols-[1.08fr_0.92fr] lg:items-center">
            <div className="relative z-10 max-w-xl py-5 sm:py-8">
              <div className="mb-4 inline-flex items-center gap-2 bg-emerald-400/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400" />Live games · ETB payouts</div>
              <h1 className="text-4xl font-black leading-[1.05] tracking-tight text-slate-900 dark:text-white sm:text-5xl">Play your way.<br /><span className="text-sky-700 dark:text-sky-300">Win beyond limits.</span></h1>
              <p className="mt-4 max-w-lg text-sm leading-6 text-slate-600 dark:text-slate-300">Explore live Bingo, fast casino originals, and friendly demo games—all in one place, built for players in Ethiopia.</p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button onClick={() => { setAuthMode("register"); setAuthModalOpen(true); }} className="inline-flex items-center gap-2 bg-emerald-500 px-6 py-3 text-sm font-black text-white shadow-lg shadow-emerald-950/30 hover:bg-emerald-400">Create account <span>→</span></button>
                <button onClick={() => setTab("slot")} className="bg-[#252d4c] px-5 py-3 text-sm font-bold text-white hover:bg-[#303b60]">Try demo games</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 self-stretch lg:min-h-[270px]">
              <button onClick={() => setTab("bingo")} className="group relative min-h-44 overflow-hidden bg-gradient-to-br from-cyan-500 via-blue-700 to-indigo-950 p-4 text-left sm:min-h-56">
                <div className="absolute -right-8 -top-7 h-40 w-40 rounded-full bg-sky-200/20 blur-2xl" /><BingoBallNavIcon className="relative h-12 w-12 drop-shadow-xl transition group-hover:scale-110" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-transparent p-4 pt-12"><div className="text-lg font-black text-white sm:text-xl">Live Bingo</div><div className="mt-1 text-xs text-sky-100">Join a room <span className="ml-2">→</span></div></div>
              </button>
              <button onClick={() => setTab("crash")} className="group relative min-h-44 overflow-hidden bg-gradient-to-br from-amber-400 via-orange-600 to-rose-950 p-4 text-left sm:min-h-56">
                <div className="absolute -right-7 top-4 h-40 w-40 rounded-full bg-orange-200/20 blur-2xl" /><CrashJetNavIcon className="relative h-12 w-12 drop-shadow-xl transition group-hover:-translate-y-1 group-hover:translate-x-1" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-transparent p-4 pt-12"><div className="text-lg font-black text-white sm:text-xl">Addis Jet</div><div className="mt-1 text-xs text-amber-100">Take off now <span className="ml-2">→</span></div></div>
              </button>
            </div>
          </section>
        )}
        {tab === "home" && (
          <section id="home-live" className={`flex flex-wrap items-center gap-3 bg-slate-100 px-4 py-3 transition-colors dark:bg-[#0f1730] sm:px-5 ${homeWinsLoading ? "animate-section-shimmer" : "animate-data-reveal"}`}>
            <div className="flex shrink-0 items-center gap-2 border-r border-white/10 pr-4"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.8)]" /><div><div className="text-xs font-black text-slate-900 dark:text-white">Recent payouts</div><div className="text-[9px] uppercase tracking-wider text-slate-500 dark:text-slate-500">Last 24 hours</div></div></div>
            {homeWins.length ? <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto no-scrollbar">{homeWins.map((win) => <div key={win.id} className="min-w-32 bg-[#1c2646] px-3 py-2"><div className="text-[10px] font-bold text-slate-300">{win.playerLabel}</div><div className="text-[9px] text-slate-500">{win.roomName}</div><div className="mt-1 text-xs font-black text-emerald-300">{formatEtb(win.payoutAmount)}</div></div>)}</div> : <div className="text-xs text-slate-600 dark:text-slate-400">No recent Crash payouts to show yet. Be the first to play a round.</div>}
          </section>
        )}
        {tab === "home" && (
          <>
            <section id="home-games" className="space-y-3">
              <div className="flex items-end justify-between gap-3"><div><div className="text-[10px] font-black uppercase tracking-[0.22em] text-sky-700 dark:text-sky-300">Find your next favorite</div><h2 className="mt-1 text-xl font-black text-slate-900 dark:text-white sm:text-2xl">Popular games</h2></div><button onClick={() => setTab("bingo")} className="text-xs font-bold text-sky-700 hover:text-slate-950 dark:text-sky-300 dark:hover:text-white">Browse games →</button></div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {([
                  { id: "slot" as const, title: "Slots", subtitle: "Spin & explore", icon: <Slot777NavIcon className="h-12 w-14" />, paint: "from-fuchsia-500/35 to-violet-950" },
                  { id: "crash" as const, title: "Addis Jet", subtitle: "Cash out in time", icon: <CrashJetNavIcon className="h-12 w-14" />, paint: "from-orange-400/40 to-rose-950" },
                  { id: "mines" as const, title: "Mines", subtitle: "Find the gems", icon: <MinesBombNavIcon className="h-12 w-14" />, paint: "from-emerald-400/35 to-teal-950" },
                  { id: "keno" as const, title: "Keno", subtitle: "Pick your numbers", icon: <KenoGridNavIcon className="h-12 w-14" />, paint: "from-sky-400/35 to-blue-950" },
                  { id: "bingo" as const, title: "Bingo Hall", subtitle: "Live rooms", icon: <BingoBallNavIcon className="h-12 w-14" />, paint: "from-rose-400/35 to-red-950" },
                ]).map((game) => <button key={game.id} onClick={() => setTab(game.id)} className={`group relative min-h-36 overflow-hidden bg-gradient-to-br ${game.paint} p-4 text-left transition hover:-translate-y-0.5 hover:brightness-110`}>
                  <div className="absolute -right-4 -top-4 h-24 w-24 rounded-full bg-white/10 blur-2xl" /><div className="relative transition group-hover:scale-105">{game.icon}</div><div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#10172d] to-transparent p-3 pt-8"><div className="font-black text-white">{game.title}</div><div className="text-[11px] text-slate-300">{game.subtitle}</div></div>
                </button>)}
              </div>
            </section>
            <section id="home-favorites" className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="bg-slate-100 dark:bg-[#171f3a] p-5 sm:p-6"><div className="flex items-center justify-between"><div><div className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-300">Play at your pace</div><h2 className="mt-1 text-lg font-black text-slate-900 dark:text-white">Demo games, zero pressure</h2></div><Zap className="h-6 w-6 text-amber-300" /></div><p className="mt-2 max-w-xl text-xs leading-5 text-slate-600 dark:text-slate-300">Try the controls, explore the games, and get comfortable before choosing how you want to play.</p><button onClick={() => setTab("slot")} className="mt-4 bg-sky-600 px-4 py-2 text-xs font-black text-white hover:bg-sky-500">Explore demo games →</button></div>
              <div className="bg-slate-100 dark:bg-[#171f3a] p-5"><div className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-700 dark:text-amber-300">Player essentials</div><div className="mt-3 grid grid-cols-2 gap-2"><button onClick={() => setTab("wallet")} className="bg-[#222b49] p-3 text-left text-xs font-bold text-white hover:bg-[#2a3658]">ETB Wallet<span className="mt-1 block text-[10px] font-normal text-slate-400">Deposits &amp; withdrawals</span></button><button onClick={() => setTab("account")} className="bg-[#222b49] p-3 text-left text-xs font-bold text-white hover:bg-[#2a3658]">Your Account<span className="mt-1 block text-[10px] font-normal text-slate-400">Profile &amp; verification</span></button></div></div>
            </section>
          </>
        )}

        {/* Welcome / Instant Demo Hero when logged out on game tabs */}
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

        {(tab === "bingo" || tab === "slot" || tab === "lucky50") && <GameModeSwitcher mode={gameMode} onChange={setGameMode} demoBalance={demoBalance} walletSpendable={wallet?.spendable ?? 0} token={token} allowedModes={tab === "slot" ? ["demo"] : ["real"]} onRequireAuth={() => setAuthModalOpen(true)} />}

        {tab === "bingo" && (
          <BingoHall
            key={`bingo-${sessionEpoch}`}
            locale={locale}
            token={token}
            onBalanceChange={() => refreshProfile()}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}
        {tab === "slot" && (
          <DemoSlot
            key={`slot-${sessionEpoch}`}
            locale={locale}
            token={token}
            demoBalance={demoBalance}
            onDemoBalanceUpdate={setDemoBalance}
            onToast={showToast}
          />
        )}
        {tab === "hilo" && (
          <HiLoGame
            key={`hilo-${sessionEpoch}`}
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
            key={`lucky50-${sessionEpoch}`}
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
            key={`crash-${sessionEpoch}`}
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
            key={`mines-${sessionEpoch}`}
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
            key={`keno-${sessionEpoch}`}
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
            key={`wallet-${sessionEpoch}`}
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
                "Every Bingo round publishes a cryptographic SHA-256 server seed hash in the lobby before drawing begins and reveals the seed upon settlement. Demo Slots publish their paytable and game rules for player review."}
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

      {/* Clean brand and policy footer — deliberately no coin-wallet strip */}
      <footer className={`mt-8 w-full border-t border-slate-300 bg-slate-100 dark:border-white/[0.08] text-slate-700 dark:bg-[#151b34] dark:text-slate-200 pb-20 md:pb-8 ${sidebarCollapsed ? "md:ml-20 md:w-[calc(100%-5rem)]" : "md:ml-64 md:w-[calc(100%-16rem)]"}`}>
        <div className="mx-auto max-w-[1500px] px-5 py-9 sm:px-8 lg:px-10">
          <div className="grid gap-9 border-b border-slate-300 dark:border-white/[0.12] pb-8 sm:grid-cols-2 lg:grid-cols-[1.5fr_0.8fr_0.9fr_0.8fr]">
            <div className="space-y-4">
              <button onClick={() => setTab("home")} className="flex items-center gap-2 text-left"><WingedGoldCrest className="h-10 w-12" /><span className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">DANABET</span></button>
              <p className="max-w-md text-sm leading-6 text-slate-600 dark:text-slate-400">A home for live games and quick-play originals. Explore the experience, learn the rules, and play responsibly.</p>
              <div className="space-y-2 text-sm text-slate-700 dark:text-slate-300"><a className="flex items-center gap-2 hover:text-slate-950 dark:hover:text-white" href="mailto:support@danabet.et"><span className="text-sky-300">✉</span> support@danabet.et</a><span className="flex items-center gap-2"><span className="text-sky-300">⌖</span> Addis Ababa, Ethiopia</span></div>
              <div className="flex gap-2 pt-1"><a href="https://t.me/" aria-label="Telegram" className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 text-slate-600 dark:border-white/15 dark:text-slate-300 hover:border-sky-300 hover:text-sky-300">➤</a><a href="https://instagram.com/" aria-label="Instagram" className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 text-slate-600 dark:border-white/15 dark:text-slate-300 hover:border-sky-300 hover:text-sky-300">◎</a><a href="https://x.com/" aria-label="X" className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 text-slate-600 dark:border-white/15 dark:text-slate-300 hover:border-sky-300 hover:text-sky-300">𝕏</a></div>
            </div>
            <div><h3 className="mb-4 text-xs font-black uppercase tracking-[0.14em] text-slate-900 dark:text-white">Danabet</h3><ul className="space-y-3 text-sm text-slate-600 dark:text-slate-400"><li><button onClick={() => setTab("home")} className="hover:text-slate-950 dark:hover:text-white">Home</button></li><li><button onClick={() => setPromoOpen(true)} className="hover:text-slate-950 dark:hover:text-white">Promotions</button></li><li><button onClick={() => setTab("wallet")} className="hover:text-slate-950 dark:hover:text-white">Wallet</button></li><li><button onClick={() => setTab("account")} className="hover:text-slate-950 dark:hover:text-white">My account</button></li></ul></div>
            <div><h3 className="mb-4 text-xs font-black uppercase tracking-[0.14em] text-slate-900 dark:text-white">Resources</h3><ul className="space-y-3 text-sm text-slate-600 dark:text-slate-400"><li><button onClick={() => setPolicyModal("responsible")} className="hover:text-slate-950 dark:hover:text-white">Responsible gaming</button></li><li><button onClick={() => setPolicyModal("fairness")} className="hover:text-slate-950 dark:hover:text-white">Game rules &amp; fairness</button></li><li><a href="mailto:support@danabet.et" className="hover:text-slate-950 dark:hover:text-white">Contact support</a></li><li><button onClick={() => setTab("bingo")} className="hover:text-slate-950 dark:hover:text-white">Live games</button></li></ul></div>
            <div><h3 className="mb-4 text-xs font-black uppercase tracking-[0.14em] text-slate-900 dark:text-white">Legal</h3><ul className="space-y-3 text-sm text-slate-600 dark:text-slate-400"><li><button onClick={() => setPolicyModal("terms")} className="hover:text-slate-950 dark:hover:text-white">Terms of service</button></li><li><button onClick={() => setPolicyModal("privacy")} className="hover:text-slate-950 dark:hover:text-white">Privacy policy</button></li><li><button onClick={() => setPolicyModal("responsible")} className="hover:text-slate-950 dark:hover:text-white">18+ / Play responsibly</button></li></ul></div>
          </div>
          <div className="grid gap-3 border-b border-slate-300 dark:border-white/[0.12] py-6 sm:grid-cols-3">
            <div className="flex items-center gap-3 bg-slate-200 dark:bg-[#202744] px-4 py-3"><span className="text-2xl">18+</span><div><div className="text-sm font-black text-slate-900 dark:text-white">Responsible Play</div><div className="text-[10px] text-slate-600 dark:text-slate-400">Adults only</div></div></div>
            <div className="flex items-center gap-3 bg-slate-200 dark:bg-[#202744] px-4 py-3"><ShieldCheck className="h-7 w-7 text-emerald-300" /><div><div className="text-sm font-black text-slate-900 dark:text-white">Provably Fair</div><div className="text-[10px] text-slate-600 dark:text-slate-400">Transparent game outcomes</div></div></div>
            <div className="flex items-center gap-3 bg-slate-200 dark:bg-[#202744] px-4 py-3"><Lock className="h-7 w-7 text-sky-300" /><div><div className="text-sm font-black text-slate-900 dark:text-white">Secure Play</div><div className="text-[10px] text-slate-600 dark:text-slate-400">Protected account sessions</div></div></div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-5 text-xs text-slate-600 dark:text-slate-500"><span>© {new Date().getFullYear()} Danabet. All rights reserved.</span><span>Play responsibly. 18+ only.</span></div>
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
      {pageLoading && <div role="status" aria-live="polite" aria-label={`Loading ${tab}`} className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-gradient-to-br from-sky-100/95 via-white/95 to-indigo-100/95 p-4 backdrop-blur-xl animate-overlay-in dark:from-[#07101f]/95 dark:via-[#111a34]/95 dark:to-[#211337]/95">
        <div className="pointer-events-none absolute -left-24 top-[-8rem] h-96 w-96 rounded-full bg-sky-400/20 blur-[100px] animate-loader-orb" />
        <div className="pointer-events-none absolute -right-24 bottom-[-10rem] h-[30rem] w-[30rem] rounded-full bg-violet-500/15 blur-[110px] animate-loader-orb [animation-delay:-2s]" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:linear-gradient(to_right,rgba(100,116,139,.18)_1px,transparent_1px),linear-gradient(to_bottom,rgba(100,116,139,.18)_1px,transparent_1px)] [background-size:48px_48px] dark:opacity-[0.1]" />
        <div className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-white/70 bg-white/75 p-1 shadow-[0_35px_120px_rgba(15,23,42,.22)] backdrop-blur-2xl dark:border-white/10 dark:bg-[#111a30]/80 dark:shadow-[0_35px_120px_rgba(0,0,0,.55)]">
          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-sky-300 to-transparent dark:via-indigo-300" />
          <div className="relative overflow-hidden rounded-[1.35rem] bg-gradient-to-br from-white/80 to-slate-50/80 px-6 py-8 sm:px-10 sm:py-10 dark:from-white/[0.035] dark:to-transparent">
            <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.9)] animate-pulse" />Danabet live systems</span>
              <span className="rounded-full border border-slate-200 bg-white/70 px-2.5 py-1 dark:border-white/10 dark:bg-white/[0.04]">Secure connection</span>
            </div>
            <div className="mt-8 flex flex-col items-center text-center">
              <div className="relative mb-6 flex h-28 w-28 items-center justify-center rounded-[2rem] border border-sky-200/80 bg-gradient-to-br from-sky-100 via-white to-indigo-100 shadow-[0_18px_50px_rgba(59,130,246,.18)] dark:border-white/10 dark:from-sky-400/10 dark:via-[#172344] dark:to-violet-500/10 dark:shadow-[0_18px_60px_rgba(56,189,248,.12)]">
                <span className="absolute inset-[-10px] rounded-[2.4rem] border border-sky-300/35 animate-loader-orbit dark:border-sky-300/20" />
                <span className="absolute inset-3 rounded-[1.4rem] bg-gradient-to-br from-sky-300/20 to-violet-400/10 blur-md animate-pulse" />
                <span className="relative z-10 animate-loader-float drop-shadow-[0_8px_18px_rgba(14,165,233,.28)]">
                  {tab === "bingo" ? <BingoBallNavIcon className="h-14 w-14" /> : tab === "slot" ? <Slot777NavIcon className="h-14 w-16" /> : tab === "crash" ? <CrashJetNavIcon className="h-14 w-14" /> : tab === "mines" ? <MinesBombNavIcon className="h-14 w-14" /> : tab === "keno" ? <KenoGridNavIcon className="h-14 w-14" /> : tab === "hilo" ? <HiLoNavIcon className="h-14 w-14" /> : tab === "lucky50" ? <Lucky50NavIcon className="h-14 w-14" /> : tab === "wallet" ? <Wallet className="h-11 w-11 text-emerald-500 dark:text-emerald-300" /> : <WingedGoldCrest className="h-14 w-16" />}
                </span>
                <span className="absolute -right-1 top-3 h-2.5 w-2.5 rounded-full bg-amber-300 shadow-[0_0_14px_rgba(252,211,77,.8)] animate-loader-dot" />
                <span className="absolute -bottom-1 left-4 h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_12px_rgba(110,231,183,.9)] animate-loader-dot [animation-delay:-.7s]" />
              </div>
              <div className="text-[9px] font-black uppercase tracking-[0.28em] text-sky-700 dark:text-sky-300">Preparing your next game</div>
              <h2 className="mt-2 text-2xl font-black capitalize tracking-tight text-slate-900 dark:text-white sm:text-3xl">{tab === "home" ? "Danabet home" : tab === "lucky50" ? "Lucky 50" : tab === "hilo" ? "Hi-Lo" : tab === "wallet" ? "Your wallet" : tab === "account" ? "Your account" : tab === "bingo" ? "Live Bingo" : tab === "slot" ? "Slots" : tab === "crash" ? "Addis Jet" : tab === "mines" ? "Mines" : "Keno"}</h2>
              <p className="mt-2 max-w-sm text-xs leading-5 text-slate-500 dark:text-slate-400">Connecting to live rooms, syncing game data, and getting your controls ready.</p>
            </div>
            <div className="mt-8">
              <div className="mb-2 flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400"><span>Loading game assets</span><span className="animate-pulse">Please wait</span></div>
              <div className="relative h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]"><div className="absolute inset-y-0 left-0 w-2/3 rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-violet-500 animate-loading-sweep shadow-[0_0_18px_rgba(56,189,248,.55)]" /></div>
            </div>
            <div className="mt-6 grid grid-cols-3 gap-2 text-center">
              {[["LIVE ROOMS", "sync"], ["FAIR PLAY", "verify"], ["YOUR SESSION", "secure"]].map(([label, state]) => <div key={label} className="border border-slate-200/80 bg-white/50 px-2 py-2.5 dark:border-white/[0.07] dark:bg-white/[0.025]"><div className="mx-auto mb-1 h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" /><div className="text-[8px] font-black uppercase tracking-[0.12em] text-slate-600 dark:text-slate-300">{label}</div><div className="mt-0.5 text-[8px] text-slate-400">{state}</div></div>)}
            </div>
          </div>
        </div>
      </div>}
    </div>
  );
}
