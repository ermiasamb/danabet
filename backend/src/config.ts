import { z } from "zod";
import dotenv from "dotenv";
dotenv.config();

const EnvSchema = z.object({
  APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  APP_ROLE: z.enum(["all", "api", "realtime", "worker"]).default("all"),
  PORT: z.coerce.number().default(3001),
  PUBLIC_WEB_URL: z.string().default("http://localhost:3000"),
  PUBLIC_API_URL: z.string().default("http://localhost:3001"),
  PUBLIC_WS_URL: z.string().default("http://localhost:3001"),
  ALLOWED_ORIGINS: z.string().default("http://localhost:3000"),
  COOKIE_DOMAIN: z.string().optional().default(""),
  DATABASE_URL: z.string().default("file:./dev.db"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_ACCESS_SECRET: z.string().min(16, "JWT_ACCESS_SECRET must be >=16 chars"),
  JWT_REFRESH_SECRET: z.string().min(16, "JWT_REFRESH_SECRET must be >=16 chars"),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("30d"),
  ENCRYPTION_KEY: z.string().default("dev-encryption-key-change-me-32b"),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("./uploads"),
  SMS_DRIVER: z.enum(["console", "textbee"]).default("console"),
  SMS_TEXTBEE_BASE_URL: z.string().optional().default(""),
  SMS_TEXTBEE_API_KEY: z.string().optional().default(""),
  PROVIDER_MOCK_SECRET: z.string().default("dev-mock-provider-secret"),
  LOG_LEVEL: z.string().default("info"),
  DEFAULT_LOCALE: z.string().default("en"),
  DEFAULT_CURRENCY: z.string().default("ETB"),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  ...parsed.data,
  allowedOrigins: parsed.data.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean),
  isProd: parsed.data.APP_ENV === "production",
};
export type Config = typeof config;
