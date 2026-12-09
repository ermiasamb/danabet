"use client";

import { useCallback, useEffect, useState } from "react";
import { Key, Plus, Save, Shield, UserCheck, UserX } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface RoleItem {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
}
interface PermissionItem {
  id: string;
  key: string;
  description: string | null;
}
interface StaffItem {
  id: string;
  email: string;
  role: "super_admin" | "admin" | "finance" | "agent" | "support";
  status: "active" | "suspended";
  totpEnabled: number;
  ipAllowlist: string | null;
  lastLoginAt: string | null;
  agentDisplayName: string | null;
}

export function RbacView({ token, onToast }: { token: string; onToast: (m: string, e?: boolean) => void }) {
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "finance" | "agent" | "support" | "super_admin">("support");
  const [newIpAllowlist, setNewIpAllowlist] = useState("");
  const [newAgentName, setNewAgentName] = useState("");

  const load = useCallback(async () => {
    try {
      const [rRes, sRes] = await Promise.all([
        apiFetch<{ roles: RoleItem[]; permissions: PermissionItem[] }>("/admin/rbac/roles", { token }),
        apiFetch<{ items: StaffItem[] }>("/admin/rbac/staff", { token }),
      ]);
      setRoles(rRes.roles);
      setPermissions(rRes.permissions);
      setStaff(sRes.items);
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const togglePerm = (roleId: string, permKey: string) => {
    setRoles((prev) =>
      prev.map((r) => {
        if (r.id !== roleId || r.name === "super_admin") return r;
        const has = r.permissions.includes(permKey);
        return {
          ...r,
          permissions: has ? r.permissions.filter((k) => k !== permKey) : [...r.permissions, permKey],
        };
      }),
    );
  };

  const saveRolePerms = async (role: RoleItem) => {
    setSavingRoleId(role.id);
    try {
      await apiFetch(`/admin/rbac/roles/${role.id}/permissions`, {
        method: "PUT",
        token,
        body: JSON.stringify({ permissionKeys: role.permissions }),
      });
      onToast(`Permissions updated for role "${role.name}"`);
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    } finally {
      setSavingRoleId(null);
    }
  };

  const createStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/rbac/staff", {
        method: "POST",
        token,
        body: JSON.stringify({
          email: newEmail,
          password: newPassword,
          role: newRole,
          ipAllowlist: newIpAllowlist || undefined,
          agentDisplayName: newRole === "agent" ? newAgentName || undefined : undefined,
        }),
      });
      setNewEmail("");
      setNewPassword("");
      setNewIpAllowlist("");
      setNewAgentName("");
      onToast("Staff account created");
      await load();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const updateStaff = async (id: string, patch: Record<string, unknown>) => {
    try {
      await apiFetch(`/admin/rbac/staff/${id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify(patch),
      });
      onToast("Staff account updated");
      await load();
    } catch (e) {
      onToast((e as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#F5B82E]" /> RBAC: Staff Users, Roles &amp; Permissions
        </h2>
        <p className="text-xs text-slate-400">
          Super Admin access governance. Changes to role permissions take effect immediately on API authorization checks.
        </p>
      </div>

      {/* Staff Users Directory + Provisioning */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <form onSubmit={createStaff} className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#F5B82E]" /> Provision Staff Account
          </div>
          <input
            type="email"
            required
            placeholder="staff@danabet.et"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Temporary password (min 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as typeof newRole)}
            className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white"
          >
            <option value="support">support (Player Lookup &amp; KYC)</option>
            <option value="finance">finance (Treasury &amp; Reports)</option>
            <option value="agent">agent (Field Deposit/Payout)</option>
            <option value="admin">admin (Operations Admin)</option>
            <option value="super_admin">super_admin (Full Control)</option>
          </select>
          {newRole === "agent" && (
            <input
              placeholder="Agent Display Name (e.g. Bole Agent #2)"
              value={newAgentName}
              onChange={(e) => setNewAgentName(e.target.value)}
              className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white"
            />
          )}
          <input
            placeholder="Optional IP Allowlist (comma-separated)"
            value={newIpAllowlist}
            onChange={(e) => setNewIpAllowlist(e.target.value)}
            className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white"
          />
          <button
            type="submit"
            className="w-full py-2.5 rounded bg-[#F5B82E] hover:brightness-110 text-slate-950 font-extrabold text-xs transition"
          >
            Create Staff User
          </button>
        </form>

        <div className="xl:col-span-2 bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">Staff Directory ({staff.length})</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-white/[0.08]">
                <tr>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">2FA</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {staff.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-bold text-white">{s.email}</div>
                      {s.ipAllowlist && <div className="text-[10px] text-slate-400 font-mono-num">IP: {s.ipAllowlist}</div>}
                    </td>
                    <td className="py-2.5 pr-3">
                      <select
                        value={s.role}
                        onChange={(e) => updateStaff(s.id, { role: e.target.value })}
                        className="bg-[#07090F] border border-white/10 rounded-lg px-2 py-1 text-xs text-[#F5B82E] font-bold"
                      >
                        <option value="super_admin">super_admin</option>
                        <option value="admin">admin</option>
                        <option value="finance">finance</option>
                        <option value="agent">agent</option>
                        <option value="support">support</option>
                      </select>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${s.totpEnabled ? "bg-emerald-500/15 text-emerald-400" : "bg-slate-700/40 text-slate-400"}`}>
                        {s.totpEnabled ? "TOTP ON" : "OFF"}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${s.status === "active" ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}>
                        {s.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      {s.totpEnabled ? (
                        <button
                          onClick={() => updateStaff(s.id, { resetTotp: true })}
                          className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-300 text-[10px] font-bold hover:bg-amber-500/25"
                        >
                          Reset 2FA
                        </button>
                      ) : null}
                      <button
                        onClick={() => updateStaff(s.id, { status: s.status === "active" ? "suspended" : "active" })}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 ${
                          s.status === "active"
                            ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
                            : "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                        }`}
                      >
                        {s.status === "active" ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                        {s.status === "active" ? "Suspend" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Role Permission Matrix */}
      <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-white flex items-center gap-1.5">
              <Key className="w-4 h-4 text-[#F5B82E]" /> Role Permission Matrix
            </div>
            <p className="text-xs text-slate-400">Toggle granular capability keys per role and save changes.</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/[0.1] text-left">
                <th className="py-2.5 pr-4 text-slate-400 uppercase text-[10px]">Permission Key</th>
                {roles.map((r) => (
                  <th key={r.id} className="py-2.5 px-3 text-center">
                    <div className="font-bold text-white uppercase text-[11px]">{r.name}</div>
                    {r.name !== "super_admin" && (
                      <button
                        disabled={savingRoleId === r.id}
                        onClick={() => saveRolePerms(r)}
                        className="mt-1 px-2 py-0.5 rounded bg-[#F5B82E]/15 hover:bg-[#F5B82E]/30 text-[#F5B82E] text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <Save className="w-2.5 h-2.5" />
                        {savingRoleId === r.id ? "Saving" : "Save"}
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {permissions
                .filter((p) => p.key !== "*")
                .map((p) => (
                  <tr key={p.id} className="hover:bg-white/[0.02]">
                    <td className="py-2 pr-4">
                      <div className="font-mono-num font-bold text-slate-200">{p.key}</div>
                      <div className="text-[10px] text-slate-500">{p.description}</div>
                    </td>
                    {roles.map((r) => {
                      const isSuper = r.name === "super_admin";
                      const checked = isSuper || r.permissions.includes(p.key);
                      return (
                        <td key={r.id} className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            disabled={isSuper}
                            checked={checked}
                            onChange={() => togglePerm(r.id, p.key)}
                            className="w-4 h-4 accent-[#F5B82E] cursor-pointer disabled:opacity-60"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
