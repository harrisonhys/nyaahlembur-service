import { z } from "zod";
import { resolve } from "node:path";

const bool = z.enum(["true", "false"]).default("false").transform((v) => v === "true");
const int = (def: number) => z.coerce.number().int().default(def);

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_PATH: z.string().min(1).default("./data/nyahlembur.sqlite"),
  UPLOAD_DIR: z.string().min(1).default("./data/uploads"),
  MEDIA_DIR: z.string().min(1).default("./data/media"),
  BACKUP_DIR: z.string().min(1).default("./data/backups"),
  AUTH_BASE_URL: z.string().url().transform((v) => v.replace(/\/+$/, "")),
  AUTH_ISSUER_ID: z.string().min(1),
  AUTH_TIMEOUT_MS: int(2000).pipe(z.number().min(100).max(10000)),
  BUSINESS_TIMEZONE: z.string().default("Asia/Jakarta"),
  UPLOAD_MAX_BYTES: int(5_242_880).pipe(z.number().positive()),
  PAYMENT_WINDOW_MINUTES: int(30).pipe(z.number().positive()),
  MIN_BOOKING_LEAD_DAYS: int(1).pipe(z.number().min(0)),
  MAX_PROOF_UPLOADS: int(3).pipe(z.number().min(1).max(3)),
  SERVICE_FEE_RUPIAH: int(0).pipe(z.number().min(0)),
  PAYMENT_BANK_NAME: z.string().default(""),
  PAYMENT_ACCOUNT_NUMBER: z.string().default(""),
  PAYMENT_ACCOUNT_HOLDER: z.string().default(""),
  ADMIN_WHATSAPP: z.string().default(""),
  IDEMPOTENCY_RETENTION_DAYS: int(7).pipe(z.number().min(1)),
  TRUST_PROXY: bool,
  DOCS_ENABLED: z.enum(["true", "false"]).optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Konfigurasi tidak valid: ${msg}`);
  }
  const c = parsed.data;
  if (c.NODE_ENV === "production") {
    const missing = (["PAYMENT_BANK_NAME", "PAYMENT_ACCOUNT_NUMBER", "PAYMENT_ACCOUNT_HOLDER", "ADMIN_WHATSAPP"] as const).filter(
      (k) => !c[k],
    );
    if (missing.length) throw new Error(`Konfigurasi wajib produksi kosong: ${missing.join(", ")}`);
  }
  return {
    ...c,
    DATABASE_PATH: resolve(c.DATABASE_PATH),
    UPLOAD_DIR: resolve(c.UPLOAD_DIR),
    MEDIA_DIR: resolve(c.MEDIA_DIR),
    BACKUP_DIR: resolve(c.BACKUP_DIR),
    DOCS_ENABLED: c.DOCS_ENABLED ? c.DOCS_ENABLED === "true" : c.NODE_ENV !== "production",
    LOG_LEVEL: c.LOG_LEVEL ?? (c.NODE_ENV === "production" ? "info" : "debug"),
  };
}
