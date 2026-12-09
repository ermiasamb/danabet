declare global {
  interface Window {
    APP_CONFIG?: {
      API_BASE_URL?: string;
      WS_URL?: string;
      BRAND_NAME?: string;
      DEFAULT_LOCALE?: string;
      CURRENCY?: string;
    };
  }
}

export function getApiBase(): string {
  if (typeof window !== "undefined" && window.APP_CONFIG?.API_BASE_URL) {
    return window.APP_CONFIG.API_BASE_URL;
  }
  return "/api/v1";
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function apiFetch<T = unknown>(
  path: string,
  opts: RequestInit & { token?: string | null; idempotent?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(opts.headers as Record<string, string> | undefined),
  };
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
    headers["X-Access-Token"] = opts.token;
  }
  if (opts.idempotent) headers["Idempotency-Key"] = newIdempotencyKey();

  const res = await fetch(`${getApiBase()}${path}`, {
    credentials: "include",
    ...opts,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}
