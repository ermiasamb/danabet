export const API_BASE = "/api/v1";

export interface StaffSession {
  id: string;
  email: string;
  role: "super_admin" | "admin" | "finance" | "agent" | "support";
  totpEnabled: boolean;
  agentId: string | null;
  permissions: string[];
}

export function hasPerm(staff: StaffSession | null, perm: string): boolean {
  if (!staff) return false;
  if (staff.role === "super_admin" || staff.permissions.includes("*")) return true;
  return staff.permissions.includes(perm);
}

export function formatEtb(cents: number | null | undefined): string {
  const val = Number(cents ?? 0) / 100;
  return `${val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `adm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const inflightGets = new Map<string, Promise<unknown>>();

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { token?: string | null; idempotencyKey?: string } = {},
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
    headers.set("X-Access-Token", options.token);
  }
  if (options.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }

  const exec = async (): Promise<T> => {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: "include",
      cache: "no-store",
      signal: options.signal ?? (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(15_000) : undefined),
    });

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { message: text };
    }

    if (!res.ok) {
      const errObj = json.error as { message?: string } | string | undefined;
      const errMsg =
        (typeof errObj === "object" && errObj?.message) ||
        (typeof errObj === "string" && errObj) ||
        (json.message as string) ||
        `Request failed (${res.status})`;
      throw new Error(errMsg);
    }
    return json as T;
  };

  if (method === "GET" && !options.signal) {
    const key = `${options.token ?? ""}:${path}`;
    const existing = inflightGets.get(key);
    if (existing) return existing as Promise<T>;
    const p = exec().finally(() => inflightGets.delete(key));
    inflightGets.set(key, p);
    return p;
  }

  return exec();
}

export function downloadCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
