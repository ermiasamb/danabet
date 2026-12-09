"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, Gamepad2, Wallet, User as UserIcon, Globe, LogIn, X, Zap, Sun, Moon } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Locale, t, formatEtb } from "@/lib/i18n";
import { BingoHall } from "@/components/BingoHall";
import { DemoSlot } from "@/components/DemoSlot";
import { WalletPanel } from "@/components/WalletPanel";

type Tab = "bingo" | "slot" | "wallet" | "account";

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

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [kycRef, setKycRef] = useState("");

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
  }, [refreshProfile, applyTheme]);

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
    { id: "slot", label: t(locale, "navSlot"), icon: <Gamepad2 className="w-4 h-4" /> },
    { id: "wallet", label: t(locale, "navWallet"), icon: <Wallet className="w-4 h-4" /> },
    { id: "account", label: t(locale, "navAccount"), icon: <UserIcon className="w-4 h-4" /> },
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
      {/* Top Studio Header */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#07090F]/85 backdrop-blur-xl border-b border-slate-200 dark:border-white/[0.07]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <button onClick={() => setTab("bingo")} className="flex items-center gap-3 text-left">
            <div className="w-9 h-9 rounded bg-gradient-to-br from-[#F5B82E] via-amber-400 to-amber-600 text-slate-950 font-black flex items-center justify-center text-lg shadow-sm">
              D
            </div>
            <div>
              <div className="font-black tracking-wider text-slate-900 dark:text-white text-base leading-none flex items-center gap-1.5">
                {t(locale, "brand")}
                <span className="hidden sm:inline-block text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30 font-bold">
                  ETB
                </span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{t(locale, "tagline")}</div>
            </div>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1 bg-slate-100 dark:bg-[#0E131F] p-1 rounded-md border border-slate-200 dark:border-white/[0.08]">
            {navItems.map((n) => (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                className={`px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 transition ${
                  tab === n.id
                    ? "bg-[#F5B82E] text-slate-950 shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.04]"
                }`}
              >
                {n.icon}
                {n.label}
              </button>
            ))}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {token && user ? (
              <button
                onClick={() => setTab("wallet")}
                className="px-3.5 py-1.5 rounded bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 text-emerald-800 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 dark:border-emerald-500/35 dark:text-emerald-400 text-xs font-bold font-mono-num transition"
                title={user.phone}
              >
                {formatEtb(wallet?.spendable ?? 0)}
              </button>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="px-3.5 py-1.5 rounded bg-[#F5B82E] hover:brightness-105 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <LogIn className="w-3.5 h-3.5" />
                {t(locale, "login")}
              </button>
            )}
            <button
              onClick={toggleLocale}
              className="px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-[#0E131F] dark:hover:bg-[#141B2D] dark:border-white/10 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Globe className="w-3.5 h-3.5 text-amber-600 dark:text-[#F5B82E]" />
              {locale === "en" ? "አማርኛ" : "EN"}
            </button>
            <button
              onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Toggle theme"
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-[#0E131F] dark:hover:bg-[#141B2D] dark:border-white/10 dark:text-slate-200 flex items-center justify-center transition"
            >
              {theme === "dark" ? <Sun className="w-4 h-4 text-[#F5B82E]" /> : <Moon className="w-4 h-4 text-sky-700" />}
            </button>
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
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Welcome / Instant Demo Hero when logged out on Bingo/Slot */}
        {!token && (tab === "bingo" || tab === "slot") && (
          <div className="rounded-md bg-white dark:bg-gradient-to-r dark:from-[#141B2D] dark:via-[#111726] dark:to-[#0E131F] border border-slate-200 dark:border-white/[0.08] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-sm dark:shadow-xl">
            <div className="max-w-xl">
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">{t(locale, "heroTitle")}</h1>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t(locale, "heroSubtitle")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                disabled={authLoading}
                onClick={handleInstantDemoLogin}
                className="px-4 py-2.5 rounded bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-105 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <Zap className="w-4 h-4" />
                {t(locale, "quickDemoLogin")}
              </button>
              <button
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-[#07090F] dark:hover:bg-white/5 dark:border-white/10 dark:text-white font-bold text-xs transition"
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

                <div className="bg-white dark:bg-[#0E131F] border border-rose-300 dark:border-rose-500/25 rounded-md p-6 space-y-3 shadow-sm">
                  <div className="text-sm font-bold text-rose-700 dark:text-rose-300">{t(locale, "selfExcludeTitle")}</div>
                  <button
                    onClick={async () => {
                      try {
                        await apiFetch("/me/self-exclude", {
                          method: "POST",
                          token,
                          body: JSON.stringify({ days: 7, reason: "Player requested cool-off" }),
                        });
                        handleLogout();
                        showToast("Self-excluded for 7 days");
                      } catch (e) {
                        showToast((e as Error).message, true);
                      }
                    }}
                    className="w-full py-2.5 rounded bg-rose-100 hover:bg-rose-200 border border-rose-300 text-rose-800 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 dark:border-rose-500/40 dark:text-rose-300 font-bold text-xs transition"
                  >
                    {t(locale, "selfExcludeBtn")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#07090F]/95 backdrop-blur-xl border-t border-slate-200 dark:border-white/[0.08] grid grid-cols-4">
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
