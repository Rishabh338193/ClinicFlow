import { validProduction } from "./production.js";
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  CLINICFLOW_PORTFOLIO: z.enum(["0", "1"]).default("0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5001),
  CLIENT_URL: z
    .string()
    .url()
    .refine((v) => {
      try {
        return new URL(v).origin === v && /^https?:/.test(v);
      } catch {
        return false;
      }
    })
    .default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  MONGODB_URI: z.string().optional(),
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
  JWT_ACCESS_EXPIRES_IN: z
    .string()
    .regex(/^[1-9]\d{0,5}[smhd]$/)
    .default("15m"),
  JWT_REFRESH_EXPIRES_IN: z
    .string()
    .regex(/^[1-9]\d{0,5}[smhd]$/)
    .default("7d"),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  console.error(
    "Invalid environment configuration:",
    JSON.stringify(issues, null, 2),
  );
  process.exit(1);
}

if (parsed.data.JWT_ACCESS_SECRET === parsed.data.JWT_REFRESH_SECRET) {
  console.error(
    "Invalid environment configuration: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ.",
  );
  process.exit(1);
}

if (parsed.data.NODE_ENV === "production" && !validProduction(parsed.data)) {
  console.error(
    "Production requires HTTPS, TLS database endpoints and non-placeholder credentials.",
  );
  process.exit(1);
}
export const portfolio = parsed.data.CLINICFLOW_PORTFOLIO === "1";
export const renderProxy = portfolio && process.env.RENDER === "true";
if (portfolio) {
  if (parsed.data.NODE_ENV !== "production") throw new Error("Production mode required");
  const pg = new URL(parsed.data.DATABASE_URL);
  const atlas = new URL(parsed.data.MONGODB_URI);
  const cache = new URL(parsed.data.REDIS_URL);
  if (!process.env.PORT ||
      pg.username !== "clinicflow_runtime" || !pg.password ||
      !pg.hostname.includes("-pooler.") || !pg.hostname.endsWith(".neon.tech") ||
      pg.pathname !== "/clinicflow_demo" ||
      [...pg.searchParams.keys()].some(k => !["sslmode", "channel_binding"].includes(k)) ||
      atlas.protocol !== "mongodb+srv:" || atlas.username !== "clinicflow_app" ||
      atlas.pathname !== "/clinicflow_demo" || !atlas.hostname.endsWith(".mongodb.net") ||
      !cache.hostname.endsWith(".upstash.io") || process.env.MIGRATION_DATABASE_URL ||
      (renderProxy && parsed.data.CLIENT_URL !== process.env.RENDER_EXTERNAL_URL)) {
    throw new Error("Invalid portfolio configuration");
  }
}
export const env = Object.freeze(parsed.data);
export default env;
