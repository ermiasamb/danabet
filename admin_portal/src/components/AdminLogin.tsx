"use client";

import { useState } from "react";
import { ShieldCheck, Lock, KeyRound, AlertTriangle, Zap } from "lucide-react";
import { apiFetch, StaffSession } from "@/lib/api";

interface Props {
  onSuccess: (token: string, staff: StaffSession) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const DEMO_ROLES = [
  { label: "Super Admin", email: "superadmin@danabet.et", pass: "SuperAdmin123!", badge: "ALL PERMS" },
  { label: "Admin", email: "admin@danabet.et", pass: "Admin123!", badge: "OPS" },
  { label: "Finance", email: "finance@danabet.et", pass: "Admin123!", badge: "TREASURY" },
  { label: "Support", email: "support@danabet.et", pass: "Support123!", badge: "KYC/VIEW" },
  { label: "Agent", email: "agent1@danabet.et", pass: "Agent123!", badge: "FIELD" },
];

export function AdminLogin({ onSuccess, onToast }: Props) {
  const [email, setEmail] = useState("superadmin@danabet.et");
  const [password, setPassword] = useState("SuperAdmin123!");
  const [totpCode, setTotpCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [needsTotp, setNeedsTotp] = useState(false);

  const submitLogin = async (em: string, pw: string, code?: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ staff: StaffSession; accessToken: string }>("/staff/login", {
        method: "POST",
        body: JSON.stringify({ email: em.trim(), password: pw, totpCode: code || undefined }),
      });
      onSuccess(res.accessToken, res.staff);
      onToast(`Authenticated as ${res.staff.email} (${res.staff.role})`);
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.toLowerCase().includes("totp")) {
        setNeedsTotp(true);
      }
      onToast(msg, true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="w-11 h-11 mx-auto rounded-md bg-gradient-to-br from-[#F5B82E] via-amber-400 to-amber-600 text-slate-950 font-black flex items-center justify-center shadow-lg">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black tracking-wide text-white">DANABET CONTROL CENTER</h1>
          <p className="text-xs text-slate-400">Restricted Staff Operations, Finance, Risk &amp; RBAC Console</p>
        </div>

        <div className="bg-[#0E131F] border border-white/[0.1] rounded-md p-6 space-y-4 shadow-2xl">
          <div className="flex items-center gap-2 px-3 py-2 rounded bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 text-[#F5B82E] shrink-0" />
            <span>Isolated Admin Portal (noindex). All sessions and actions are audit-logged.</span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitLogin(email, password, totpCode);
            }}
            className="space-y-3"
          >
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1.5">Staff Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[#07090F] border border-white/10 rounded px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#F5B82E]"
              />
            </div>

            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[#07090F] border border-white/10 rounded pl-10 pr-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#F5B82E]"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1.5">
                2FA TOTP Code {needsTotp ? "(Required)" : "(If Enabled)"}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  placeholder="6-digit authenticator code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className="w-full bg-[#07090F] border border-white/10 rounded pl-10 pr-3.5 py-2.5 text-sm font-mono-num text-white focus:outline-none focus:border-[#F5B82E]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded bg-gradient-to-r from-[#F5B82E] to-amber-400 hover:brightness-110 disabled:opacity-50 text-slate-950 font-extrabold text-sm shadow-lg shadow-[#F5B82E]/20 transition"
            >
              {loading ? "Verifying Credentials..." : "Sign In to Control Center"}
            </button>
          </form>

          <div className="pt-3 border-t border-white/[0.08] space-y-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Zap className="w-3 h-3 text-[#F5B82E]" /> Quick Role Demo Switch (Seeded Sandbox)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {DEMO_ROLES.map((r) => (
                <button
                  key={r.email}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setEmail(r.email);
                    setPassword(r.pass);
                    submitLogin(r.email, r.pass);
                  }}
                  className="px-2.5 py-2 rounded bg-[#07090F] hover:bg-white/[0.04] border border-white/[0.08] text-left transition flex items-center justify-between"
                >
                  <span className="text-xs font-bold text-slate-200">{r.label}</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#F5B82E]/15 text-[#F5B82E] font-mono-num font-bold">
                    {r.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
