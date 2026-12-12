import type { Database } from "bun:sqlite";
import type { Request } from "express";
import { createHash } from "node:crypto";
import { AppError, validation } from "./errors/app-error.ts";

const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export function readIdempotencyKey(req: Request): string | null {
  const h = req.header("idempotency-key");
  if (h === undefined) return null;
  if (!KEY_RE.test(h)) {
    throw validation([{ field: "Idempotency-Key", reason: "Harus 8–128 karakter: huruf, angka, titik, titik dua, garis." }]);
  }
  return h;
}

const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)]))
      : v;

export const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
export const canonicalHash = (v: unknown) => sha256Hex(JSON.stringify(canon(v)));

/** Dipanggil di dalam transaksi. Mengembalikan resource_id bila replay; lempar 409 bila payload berbeda. */
export function checkIdempotency(db: Database, userId: string, scope: string, key: string, hash: string, now: number): string | null {
  const row = db
    .query<{ request_hash: string; resource_id: string; expires_at: number }, [string, string, string]>(
      "SELECT request_hash, resource_id, expires_at FROM idempotency_keys WHERE user_id = ? AND route_scope = ? AND idem_key = ?",
    )
    .get(userId, scope, key);
  if (!row || row.expires_at <= now) return null;
  if (row.request_hash !== hash) {
    throw new AppError(409, "IDEMPOTENCY_CONFLICT", "Idempotency-Key sudah dipakai untuk payload lain.");
  }
  return row.resource_id;
}

export function saveIdempotency(
  db: Database,
  o: { userId: string; scope: string; key: string; hash: string; type: "booking" | "payment"; resourceId: string; now: number; retentionDays: number },
) {
  db.query(
    `INSERT OR REPLACE INTO idempotency_keys (user_id, route_scope, idem_key, request_hash, resource_type, resource_id, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(o.userId, o.scope, o.key, o.hash, o.type, o.resourceId, o.now, o.now + o.retentionDays * 86400);
}
