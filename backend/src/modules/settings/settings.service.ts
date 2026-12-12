import { db, dbDriver, newId, nowIso } from "../../db";
import { appCache } from "../../utils/cache";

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
  "hilo.enabled": true,
  "hilo.target_rtp_bps": 9600,
  "hilo.equal_multiplier_bps": 10000,
  "hilo.min_bet_santim": 1000,
  "hilo.max_bet_santim": 100000,
  "hilo.max_skips": 3,
  "hilo.allow_demo": true,
  "hilo.allow_real": true,
  "hilo.rules_text": "Predict whether the next card drawn from a 52-card deck (2 lowest to Ace highest) will be Higher or Lower. An exact rank match (Equal) pays 1.00x and keeps your streak alive. Cash out anytime after 1+ step or skip up to 3 cards per round.",
  "lucky50.enabled": true,
  "lucky50.draw_delay_ms": 4500,
  "lucky50.rules_text": "Choose 1 to 50 numbered cards per room. Drawing begins automatically as soon as all 50/50 numbers are sold. Two distinct winning numbers are drawn via HMAC-SHA256: 1st Winner receives 60% of the pool, 2nd Winner receives 20%, and the House retains 20%.",
  "slots.enabled": true,
  "slots.target_rtp_bps": 9646,
  "slots.min_bet_santim": 100,
  "slots.max_bet_santim": 50000,
  "crash.enabled": true,
  "crash.target_rtp_bps": 9600,
  "crash.max_multiplier_bps": 1000000,
  "crash.allow_demo": true,
  "crash.allow_real": true,
  "crash.rules_text": "Place your bet during the countdown before Addis Jet takes off. Cash out anytime (manually or via Auto-Cashout) before the jet crashes to lock your multiplier!",
  "mines.enabled": true,
  "mines.target_rtp_bps": 9650,
  "mines.min_bet_santim": 500,
  "mines.max_bet_santim": 100000,
  "mines.min_mines": 1,
  "mines.max_mines": 24,
  "mines.allow_demo": true,
  "mines.allow_real": true,
  "mines.rules_text": "Choose 1 to 24 mines hidden across the 5x5 grid. Every safe gold gem boosts your multiplier. Cash out anytime or uncover all safe tiles for maximum payout.",
  "keno.enabled": true,
  "keno.target_rtp_bps": 9500,
  "keno.allow_demo": true,
  "keno.allow_real": true,
  "keno.rules_text": "Pick 1 to 10 lucky numbers from 1 to 80 in any live Keno room. Every round draws 20 numbers via HMAC-SHA256—match more spots to win higher multipliers!",
};

export async function getSetting<T = unknown>(key: string): Promise<T> {
  const cached = appCache.get<T>(`settings:key:${key}`);
  if (cached) return cached.value;
  const row = await db().prepare("SELECT value FROM Setting WHERE `key` = ?").get<{ value: string }>(key);
  const val = row ? (JSON.parse(row.value) as T) : (DEFAULT_SETTINGS[key] as T);
  appCache.set(`settings:key:${key}`, val, 15_000);
  return val;
}

export async function getAllSettings(): Promise<Record<string, unknown>> {
  const cached = appCache.get<Record<string, unknown>>("settings:all");
  if (cached) return cached.value;
  const rows = await db().prepare("SELECT `key`, value FROM Setting").all<{ key: string; value: string }>();
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = JSON.parse(r.value);
  appCache.set("settings:all", out, 15_000);
  return out;
}

export async function setSetting(key: string, value: unknown, actorId?: string) {
  const serialized = JSON.stringify(value);
  if (dbDriver() === "mysql") {
    await db()
      .prepare(
        `INSERT INTO Setting (\`key\`, value, updatedAt) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value), updatedAt = VALUES(updatedAt)`,
      )
      .run(key, serialized, nowIso());
  } else {
    await db()
      .prepare(
        `INSERT INTO Setting (\`key\`, value, updatedAt) VALUES (?, ?, ?)
         ON CONFLICT(\`key\`) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
      )
      .run(key, serialized, nowIso());
  }
  await db()
    .prepare("INSERT INTO SettingVersion (id, `key`, value, createdBy) VALUES (?, ?, ?, ?)")
    .run(newId(), key, serialized, actorId ?? null);
  appCache.invalidatePrefix("settings:");
  appCache.invalidatePrefix("public:");
  return { key, value };
}

export async function seedDefaultSettings() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await db()
      .prepare("INSERT OR IGNORE INTO Setting (`key`, value) VALUES (?, ?)")
      .run(key, JSON.stringify(value));
  }
}
