import bcrypt from "bcryptjs";
import { authenticator } from "otplib";
import { db, newId, nowIso } from "../../db";
import { ApiError } from "../../utils/http";
import { secureInt, sha256Hex } from "../../utils/crypto";
import { getRolePermissions, signAccessToken, signRefreshToken } from "../../middleware/auth";
import { ensureUserWallet } from "../wallet/ledger.service";
import { getSmsDriver } from "../notifications/sms.service";
import { getSetting } from "../settings/settings.service";

export function normalizeEthiopianPhone(phone: string): string {
  const cleaned = phone.replace(/[\s\-()]/g, "");
  if (/^\+251[79]\d{8}$/.test(cleaned)) return cleaned;
  if (/^251[79]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^0[79]\d{8}$/.test(cleaned)) return `+251${cleaned.slice(1)}`;
  throw new ApiError(400, "INVALID_PHONE", "Enter a valid Ethiopian phone number (+2519XXXXXXXX or 09XXXXXXXX)");
}

export async function sendOtp(phoneRaw: string, purpose: "register" | "login" | "reset" | "verify") {
  const phone = normalizeEthiopianPhone(phoneRaw);
  const code = String(secureInt(100000, 999999));
  const codeHash = sha256Hex(`${phone}:${purpose}:${code}`);
  await db()
    .prepare("INSERT INTO OtpCode (id, phone, codeHash, purpose, expiresAt) VALUES (?, ?, ?, ?, ?)")
    .run(newId(), phone, codeHash, purpose, new Date(Date.now() + 5 * 60 * 1000).toISOString());
  await getSmsDriver().send(phone, `Danabet verification code: ${code} (expires in 5 min)`);
  return {
    phone,
    sent: true,
    ...(process.env.APP_ENV !== "production" ? { devCode: code } : {}),
  };
}

export async function verifyOtp(phoneRaw: string, purpose: string, code: string) {
  const phone = normalizeEthiopianPhone(phoneRaw);
  const latest = await db()
    .prepare("SELECT * FROM OtpCode WHERE phone = ? AND purpose = ? AND consumed = 0 ORDER BY createdAt DESC LIMIT 1")
    .get<{ id: string; codeHash: string; expiresAt: string; attempts: number }>(phone, purpose);
  if (!latest) throw new ApiError(400, "OTP_NOT_FOUND", "No active verification code");
  if (new Date(latest.expiresAt) < new Date()) throw new ApiError(400, "OTP_EXPIRED", "Verification code expired");
  if (latest.attempts >= 5) throw new ApiError(429, "OTP_LOCKED", "Too many OTP attempts");

  const expected = sha256Hex(`${phone}:${purpose}:${code}`);
  if (expected !== latest.codeHash) {
    await db().prepare("UPDATE OtpCode SET attempts = attempts + 1 WHERE id = ?").run(latest.id);
    throw new ApiError(400, "OTP_INVALID", "Incorrect verification code");
  }
  await db().prepare("UPDATE OtpCode SET consumed = 1 WHERE id = ?").run(latest.id);
  return true;
}

export async function registerPlayer(input: {
  phone: string;
  password: string;
  language?: "en" | "am";
  ageConfirmed?: boolean;
  referralCode?: string;
}) {
  const ageGateOn = await getSetting<boolean>("compliance.age_gate_18_plus");
  if (ageGateOn && !input.ageConfirmed) {
    throw new ApiError(400, "AGE_CONFIRMATION_REQUIRED", "You must confirm you are 18+ to register");
  }
  const phone = normalizeEthiopianPhone(input.phone);
  const existing = await db().prepare("SELECT id FROM User WHERE phone = ?").get(phone);
  if (existing) throw new ApiError(409, "PHONE_TAKEN", "Phone number already registered");

  const passwordHash = await bcrypt.hash(input.password, 10);
  const refCode = `DB${secureInt(100000, 999999)}`;
  const id = newId();
  const language = input.language ?? "en";

  await db()
    .prepare(
      `INSERT INTO User (id, phone, passwordHash, language, referralCode, status)
       VALUES (?, ?, ?, ?, ?, 'active')`,
    )
    .run(id, phone, passwordHash, language, refCode);

  await ensureUserWallet(id);
  await db().prepare("INSERT OR IGNORE INTO DemoBalance (id, userId, balance) VALUES (?, ?, 100000)").run(newId(), id);

  const payload = { sub: id, kind: "user" as const, role: "player", phone };
  return {
    user: { id, phone, language, kycLevel: 0, referralCode: refCode },
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
  };
}

export async function loginPlayer(phoneRaw: string, password: string) {
  const phone = normalizeEthiopianPhone(phoneRaw);
  const user = await db().prepare("SELECT * FROM User WHERE phone = ?").get<{
    id: string;
    phone: string;
    passwordHash: string;
    status: string;
    kycLevel: number;
    language: string;
    referralCode: string;
  }>(phone);
  if (!user) throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid phone or password");
  if (user.status === "suspended") throw new ApiError(403, "ACCOUNT_SUSPENDED", "Account is suspended");
  if (user.status === "self_excluded") throw new ApiError(403, "SELF_EXCLUDED", "Account is self-excluded");

  const activeExcl = await db()
    .prepare("SELECT until FROM SelfExclusion WHERE userId = ? AND until > ? LIMIT 1")
    .get<{ until: string }>(user.id, nowIso());
  if (activeExcl) throw new ApiError(403, "SELF_EXCLUDED", `Self-excluded until ${activeExcl.until}`);

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid phone or password");

  await db().prepare("UPDATE User SET lastLoginAt = ?, updatedAt = ? WHERE id = ?").run(nowIso(), nowIso(), user.id);
  const payload = { sub: user.id, kind: "user" as const, role: "player", phone: user.phone };
  return {
    user: { id: user.id, phone: user.phone, language: user.language, kycLevel: user.kycLevel, referralCode: user.referralCode },
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
  };
}

export async function loginStaff(email: string, password: string, totpCode?: string, clientIp?: string) {
  const staff = await db()
    .prepare("SELECT * FROM StaffUser WHERE email = ?")
    .get<{
      id: string;
      email: string;
      passwordHash: string;
      role: string;
      status: string;
      totpSecret: string | null;
      totpEnabled: number;
      ipAllowlist: string | null;
    }>(email.toLowerCase().trim());
  if (!staff || staff.status !== "active") throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid staff credentials");
  if (staff.ipAllowlist && staff.ipAllowlist.trim() && clientIp) {
    const allowed = staff.ipAllowlist.split(",").map((s) => s.trim()).filter(Boolean);
    if (allowed.length > 0 && !allowed.includes(clientIp)) {
      throw new ApiError(403, "IP_NOT_ALLOWED", "Staff IP address is not in allowlist");
    }
  }
  const ok = await bcrypt.compare(password, staff.passwordHash);
  if (!ok) throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid staff credentials");

  if (staff.totpEnabled && staff.totpSecret) {
    if (!totpCode) throw new ApiError(401, "TOTP_REQUIRED", "2FA TOTP code is required");
    if (!authenticator.verify({ token: totpCode, secret: staff.totpSecret })) {
      throw new ApiError(401, "TOTP_INVALID", "Invalid 2FA TOTP code");
    }
  }

  const agent = await db().prepare("SELECT id FROM Agent WHERE staffUserId = ?").get<{ id: string }>(staff.id);
  await db().prepare("UPDATE StaffUser SET lastLoginAt = ?, updatedAt = ? WHERE id = ?").run(nowIso(), nowIso(), staff.id);

  const payload = { sub: staff.id, kind: "staff" as const, role: staff.role, email: staff.email };
  return {
    staff: {
      id: staff.id,
      email: staff.email,
      role: staff.role,
      totpEnabled: Boolean(staff.totpEnabled),
      agentId: agent?.id ?? null,
      permissions: await getRolePermissions(staff.role),
    },
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
  };
}

export async function setupStaffTotp(staffId: string) {
  const staff = await db().prepare("SELECT email FROM StaffUser WHERE id = ?").get<{ email: string }>(staffId);
  if (!staff) throw new ApiError(404, "STAFF_NOT_FOUND", "Staff not found");
  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(staff.email, "Danabet", secret);
  await db().prepare("UPDATE StaffUser SET totpSecret = ? WHERE id = ?").run(secret, staffId);
  return { secret, otpauthUrl };
}

export async function enableStaffTotp(staffId: string, code: string) {
  const staff = await db().prepare("SELECT totpSecret FROM StaffUser WHERE id = ?").get<{ totpSecret: string | null }>(staffId);
  if (!staff?.totpSecret) throw new ApiError(400, "TOTP_NOT_INITIALIZED", "Setup 2FA first");
  if (!authenticator.verify({ token: code, secret: staff.totpSecret })) {
    throw new ApiError(400, "TOTP_INVALID", "Invalid verification code");
  }
  await db().prepare("UPDATE StaffUser SET totpEnabled = 1 WHERE id = ?").run(staffId);
  return { enabled: true };
}
