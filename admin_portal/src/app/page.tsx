"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CheckCheck,
  CreditCard,
  Info,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Users,
  X,
} from "lucide-react";
import { apiFetch, hasPerm, StaffSession } from "@/lib/api";
import { AdminLogin } from "@/components/AdminLogin";
import { OverviewView } from "@/components/OverviewView";
import { RbacView } from "@/components/RbacView";
import { PlayersKycView } from "@/components/PlayersKycView";
import { FinanceOpsView } from "@/components/FinanceOpsView";
import { AgentsView, LedgerView } from "@/components/AgentsLedgerView";
import { GamesBingoView } from "@/components/GamesBingoView";
import { AuditAndSecurityView, ReportsView, SettingsView } from "@/components/ReportsSettingsAuditView";

type SectionId = "overview" | "finance" | "players" | "agents" | "ledger" | "games" | "reports" | "rbac" | "settings" | "audit";
type ThemeMode = "dark" | "light";

interface AdminNotification {
  id: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  section: SectionId;
  createdAt: string;
}

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, val: string) {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    /* ignore */
  }
}

function safeRemove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export default function AdminControlCenter() {
  const [token, setToken] = useState<string | null>(null);
  const [staff, setStaff] = useState<StaffSession | null>(null);
  const [active, setActive] = useState<SectionId>("overview");
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [readIds, setReadIds] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const applyTheme = useCallback((next: ThemeMode) => {
    setTheme(next);
    safeSet("danabet_admin_theme", next);
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(next);
    }
  }, []);

  useEffect(() => {
    const savedTheme = safeGet("danabet_admin_theme");
    if (savedTheme === "light" || savedTheme === "dark") {
      applyTheme(savedTheme);
    } else {
      applyTheme("dark");
    }

    const t = safeGet("danabet_admin_token");
    const s = safeGet("danabet_admin_staff");
    if (t && s) {
      try {
        const parsed = JSON.parse(s) as StaffSession;
        setToken(t);
        setStaff(parsed);
        if (parsed.role === "agent") setActive("finance");
      } catch {
        safeRemove("danabet_admin_token");
        safeRemove("danabet_admin_staff");
      }
    }

    const savedRead = safeGet("danabet_admin_read_notifs");
    if (savedRead) {
      try {
        setReadIds(JSON.parse(savedRead));
      } catch {
        /* ignore */
      }
    }
  }, [applyTheme]);

  const loadNotifications = useCallback(async (tok?: string | null) => {
    const useTok = tok ?? token;
    if (!useTok) return;
    try {
      const res = await apiFetch<{ items: AdminNotification[] }>("/admin/notifications", { token: useTok });
      setNotifications(res.items);
    } catch (e) {
      const msg = ((e as Error).message || "").toLowerCase();
      if (msg.includes("unauthorized") || msg.includes("invalid or expired") || msg.includes("missing access token")) {
        safeRemove("danabet_admin_token");
        safeRemove("danabet_admin_staff");
        setToken(null);
        setStaff(null);
      }
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    loadNotifications(token);
    const id = setInterval(() => loadNotifications(token), 20000);
    return () => clearInterval(id);
  }, [token, loadNotifications]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !readIds[n.id]).length,
    [notifications, readIds],
  );

  const markRead = (id: string) => {
    setReadIds((prev) => {
      const next = { ...prev, [id]: true };
      safeSet("danabet_admin_read_notifs", JSON.stringify(next));
      return next;
    });
  };

  const markAllRead = () => {
    const next: Record<string, boolean> = { ...readIds };
    for (const n of notifications) next[n.id] = true;
    setReadIds(next);
    safeSet("danabet_admin_read_notifs", JSON.stringify(next));
  };

  const navItems = useMemo(() => {
    if (!staff) return [];
    const all: Array<{ id: SectionId; label: string; group: string; icon: React.ReactNode; visible: boolean }> = [
      { id: "overview", label: "Executive Dashboard", group: "Operations", icon: <LayoutDashboard className="w-4 h-4" />, visible: hasPerm(staff, "dashboard.view") },
      {
        id: "finance",
        label: staff.role === "agent" ? "Agent Field Queue" : "Deposits & Withdrawals",
        group: "Operations",
        icon: <CreditCard className="w-4 h-4" />,
        visible: staff.role === "agent" || hasPerm(staff, "deposits.view") || hasPerm(staff, "withdrawals.view"),
      },
      { id: "players", label: "Players & KYC", group: "Operations", icon: <Users className="w-4 h-4" />, visible: hasPerm(staff, "users.view") || hasPerm(staff, "kyc.review") },
      { id: "agents", label: "Agents & Commissions", group: "Finance", icon: <Building2 className="w-4 h-4" />, visible: hasPerm(staff, "agents.manage") },
      { id: "ledger", label: "Double-Entry Ledger", group: "Finance", icon: <BookOpen className="w-4 h-4" />, visible: hasPerm(staff, "ledger.view") },
      { id: "reports", label: "GGR & Financial Reports", group: "Finance", icon: <BarChart3 className="w-4 h-4" />, visible: hasPerm(staff, "reports.view") },
      { id: "games", label: "Bingo & Casino Catalog", group: "Gaming", icon: <Sparkles className="w-4 h-4" />, visible: hasPerm(staff, "bingo.manage") || hasPerm(staff, "games.manage") },
      { id: "rbac", label: "RBAC: Users & Roles", group: "Governance", icon: <Shield className="w-4 h-4" />, visible: hasPerm(staff, "rbac.manage") },
      { id: "settings", label: "System Configuration", group: "Governance", icon: <Settings className="w-4 h-4" />, visible: hasPerm(staff, "settings.manage") },
      { id: "audit", label: "Audit, Risk & 2FA", group: "Governance", icon: <ShieldAlert className="w-4 h-4" />, visible: hasPerm(staff, "audit.view") || staff.role === "agent" },
    ];
    return all.filter((i) => i.visible);
  }, [staff]);

  useEffect(() => {
    if (navItems.length > 0 && !navItems.some((i) => i.id === active)) {
      setActive(navItems[0].id);
    }
  }, [navItems, active]);

  const handleLogin = (tok: string, st: StaffSession) => {
    safeSet("danabet_admin_token", tok);
    safeSet("danabet_admin_staff", JSON.stringify(st));
    setToken(tok);
    setStaff(st);
    setActive(st.role === "agent" ? "finance" : "overview");
    loadNotifications(tok);
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    safeRemove("danabet_admin_token");
    safeRemove("danabet_admin_staff");
    setToken(null);
    setStaff(null);
    setNotifications([]);
    showToast("Signed out of Control Center");
  };

  const updateStaff = (next: StaffSession) => {
    safeSet("danabet_admin_staff", JSON.stringify(next));
    setStaff(next);
  };

  if (!token || !staff) {
    return (
      <>
        <div className="fixed top-4 right-4 z-40">
          <button
            onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="p-2 rounded bg-[#0E131F] border border-white/10 text-slate-300 hover:text-white"
          >
            {theme === "dark" ? <Sun className="w-4 h-4 text-[#F5B82E]" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>
        </div>
        {toast && (
          <div className="fixed top-14 right-4 z-50 max-w-sm">
            <div className={`px-4 py-3 rounded-md text-xs font-bold shadow-xl border ${toast.isError ? "bg-rose-950/95 border-rose-500/60 text-rose-100" : "bg-emerald-950/95 border-emerald-500/60 text-emerald-100"}`}>
              {toast.msg}
            </div>
          </div>
        )}
        <AdminLogin onSuccess={handleLogin} onToast={showToast} />
      </>
    );
  }

  const groups = Array.from(new Set(navItems.map((i) => i.group)));

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-4 flex items-center gap-3 border-b border-white/[0.08]">
        <div className="w-8 h-8 rounded bg-gradient-to-br from-[#F5B82E] to-amber-600 text-slate-950 font-black flex items-center justify-center text-sm shadow">
          D
        </div>
        <div>
          <div className="text-xs font-black tracking-wider text-white">DANABET ADMIN</div>
          <div className="text-[10px] text-[#F5B82E] font-bold uppercase">{staff.role.replace("_", " ")}</div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-5">
        {groups.map((grp) => (
          <div key={grp} className="space-y-1">
            <div className="px-3 text-[10px] uppercase tracking-wider font-bold text-slate-500">{grp}</div>
            {navItems
              .filter((i) => i.group === grp)
              .map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setActive(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full px-3 py-2 rounded text-xs font-bold flex items-center gap-2.5 transition text-left ${
                    active === item.id
                      ? "bg-[#F5B82E] text-slate-950 shadow-sm"
                      : "text-slate-300 hover:text-white hover:bg-white/[0.04]"
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
          </div>
        ))}
      </div>

      <div className="p-3 border-t border-white/[0.08] space-y-2">
        <div className="bg-[#07090F] rounded p-2.5 border border-white/[0.06]">
          <div className="text-xs font-bold text-white truncate">{staff.email}</div>
          <div className="text-[10px] text-slate-400 mt-0.5 font-mono-num">
            2FA: {staff.totpEnabled ? "Enabled" : "Not Set"} · Perms: {staff.role === "super_admin" ? "ALL (*)" : staff.permissions.length}
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="w-full py-2 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#0E131F] border-r border-white/[0.08] sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-64 bg-[#0E131F] border-r border-white/[0.1] h-full relative">
            <button onClick={() => setMobileNavOpen(false)} className="absolute top-4 right-3 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent()}
          </div>
          <div className="flex-1 bg-black/70" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-[#0E131F] border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileNavOpen(true)} className="lg:hidden p-1.5 rounded bg-[#07090F] border border-white/10">
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs font-bold text-slate-400">
              Control Center / <span className="text-white">{navItems.find((i) => i.id === active)?.label}</span>
            </div>
          </div>

          {/* Right Controls: Notification Center + Dark/Light Theme Switcher */}
          <div className="flex items-center gap-2">
            {/* Notification Bell & Popover */}
            <div className="relative" ref={notifRef}>
              <button
                onClick={() => {
                  setNotifOpen((o) => !o);
                  loadNotifications();
                }}
                aria-label="Notifications"
                className="relative p-2 rounded bg-[#07090F] hover:bg-white/[0.05] border border-white/10 text-slate-200 transition"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center font-mono-num">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#0E131F] border border-white/10 rounded-md shadow-2xl z-50 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between">
                    <div className="text-xs font-extrabold text-white">
                      Operational Alerts ({unreadCount} unread)
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => loadNotifications()}
                        className="p-1 rounded hover:bg-white/5 text-slate-400 hover:text-white"
                        title="Refresh"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="text-[11px] font-bold text-[#F5B82E] hover:underline inline-flex items-center gap-1"
                        >
                          <CheckCheck className="w-3 h-3" /> Mark all read
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.06]">
                    {notifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-400">All operational queues are clear.</div>
                    ) : (
                      notifications.map((n) => {
                        const isRead = Boolean(readIds[n.id]);
                        return (
                          <button
                            key={n.id}
                            onClick={() => {
                              markRead(n.id);
                              if (navItems.some((i) => i.id === n.section)) {
                                setActive(n.section);
                              }
                              setNotifOpen(false);
                            }}
                            className={`w-full text-left px-3.5 py-2.5 hover:bg-white/[0.04] transition flex items-start gap-2.5 ${
                              isRead ? "opacity-60" : ""
                            }`}
                          >
                            {n.severity === "critical" ? (
                              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                            ) : n.severity === "warning" ? (
                              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                            ) : (
                              <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-white truncate">{n.title}</span>
                                {!isRead && <span className="w-2 h-2 rounded-sm bg-[#F5B82E] shrink-0" />}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">{n.detail}</div>
                              <div className="text-[10px] text-slate-500 font-mono-num mt-0.5">
                                {new Date(n.createdAt).toLocaleString()}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Theme Switcher */}
            <button
              onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Toggle theme"
              className="px-2.5 py-2 rounded bg-[#07090F] hover:bg-white/[0.05] border border-white/10 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 transition"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-[#F5B82E]" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-sky-600" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </header>

        {toast && (
          <div className="fixed top-16 right-4 z-50 max-w-sm">
            <div
              className={`px-4 py-3 rounded-md text-xs font-bold shadow-xl border ${
                toast.isError ? "bg-rose-950/90 border-rose-500/60 text-rose-100" : "bg-emerald-950/90 border-emerald-500/60 text-emerald-100"
              }`}
            >
              {toast.msg}
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {active === "overview" && (
            <OverviewView
              token={token}
              onNavigate={(sec) => {
                if (navItems.some((i) => i.id === sec)) setActive(sec);
              }}
              onToast={showToast}
            />
          )}
          {active === "finance" && <FinanceOpsView token={token} staff={staff} onToast={showToast} />}
          {active === "players" && <PlayersKycView token={token} staff={staff} onToast={showToast} />}
          {active === "agents" && <AgentsView token={token} onToast={showToast} />}
          {active === "ledger" && <LedgerView token={token} onToast={showToast} />}
          {active === "games" && <GamesBingoView token={token} onToast={showToast} />}
          {active === "reports" && <ReportsView token={token} onToast={showToast} />}
          {active === "rbac" && <RbacView token={token} onToast={showToast} />}
          {active === "settings" && <SettingsView token={token} staff={staff} onToast={showToast} />}
          {active === "audit" && <AuditAndSecurityView token={token} staff={staff} onStaffUpdate={updateStaff} onToast={showToast} />}
        </main>
      </div>
    </div>
  );
}
