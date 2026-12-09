import { db, newId, nowIso } from "../../db";

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  "compliance.age_gate_18_plus": true,
  "compliance.kyc_withdrawal_threshold_santim": 100000,
  "compliance.daily_deposit_limit_santim": 5000000,
  "compliance.daily_withdrawal_limit_santim": 2000000,
  "compliance.geo_allowed_countries": ["ET"],
  "compliance.responsible_gambling_enabled": true,
  "payments.min_deposit_santim": 1000,
  "payments.max_deposit_santim": 5000000,
  "payments.min_withdrawal_santim": 5000,
  "payments.max_withdrawal_santim": 2000000,
  "payments.deposit_expiry_minutes": 30,
  "payments.deposit_sla_minutes": 10,
  "payments.agent_deposit_commission_bps": 500,
  "payments.agent_withdrawal_commission_bps": 200,
  "bingo.house_bps": 1500,
  "bingo.default_tiers_etb": [10, 50, 100, 200],
};

export async function getSetting<T = unknown>(key: string): Promise<T> {
  const row = db().prepare("SELECT value FROM Setting WHERE key = ?").get(key) as { value: string } | undefined;
  if (!row) return DEFAULT_SETTINGS[key] as T;
  return JSON.parse(row.value) as T;
}

export async function getAllSettings(): Promise<Record<string, unknown>> {
  const rows = db().prepare("SELECT key, value FROM Setting").all() as { key: string; value: string }[];
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = JSON.parse(r.value);
  return out;
}

export async function setSetting(key: string, value: unknown, actorId?: string) {
  const serialized = JSON.stringify(value);
  db()
    .prepare(
      `INSERT INTO Setting (key, value, updatedAt) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
    )
    .run(key, serialized, nowIso());
  db()
    .prepare("INSERT INTO SettingVersion (id, key, value, createdBy) VALUES (?, ?, ?, ?)")
    .run(newId(), key, serialized, actorId ?? null);
  return { key, value };
}

export async function seedDefaultSettings() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    db()
      .prepare("INSERT OR IGNORE INTO Setting (key, value) VALUES (?, ?)")
      .run(key, JSON.stringify(value));
  }
}
