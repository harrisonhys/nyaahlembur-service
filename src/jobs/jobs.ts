import { jakartaDate } from "../common/clock/jakarta.ts";
import type { Ctx } from "../context.ts";
import { backupDatabase, pruneBackups } from "../database/backup.ts";
import { completeInTx, expireInTx } from "../modules/bookings/lifecycle.ts";
import { immediate } from "../common/db.ts";

const BATCH = 100;
const ORPHAN_AGE_MS = 24 * 3600 * 1000;

export function expireBookings(ctx: Ctx) {
  let total = 0;
  for (;;) {
    const n = immediate(ctx.db, () => expireInTx(ctx.db, ctx.clock.now(), "job:expire", {}, BATCH));
    total += n;
    if (n < BATCH) return total;
  }
}

export function completeBookings(ctx: Ctx) {
  let total = 0;
  for (;;) {
    const n = immediate(ctx.db, () => completeInTx(ctx.db, ctx.clock.now(), "job:complete", {}, BATCH));
    total += n;
    if (n < BATCH) return total;
  }
}

export function cleanupIdempotency(ctx: Ctx) {
  return ctx.db.query("DELETE FROM idempotency_keys WHERE expires_at <= ?").run(ctx.clock.now()).changes;
}

/** Hapus berkas yang tidak direferensikan DB dan lebih tua dari 24 jam (termasuk staging). */
export function cleanupOrphans(ctx: Ctx, nowMs = Date.now()) {
  let removed = 0;
  const proofKeys = new Set(ctx.db.query<{ k: string }, []>("SELECT bukti_storage_key AS k FROM payments").all().map((r) => r.k));
  const mediaKeys = new Set(ctx.db.query<{ k: string }, []>("SELECT storage_key AS k FROM media_assets").all().map((r) => r.k));
  for (const [kind, keys] of [["proof", proofKeys], ["media", mediaKeys]] as const) {
    for (const f of ctx.files.list(kind)) {
      if (!keys.has(f.key) && nowMs - f.mtimeMs > ORPHAN_AGE_MS) {
        ctx.files.remove(kind, f.key);
        removed++;
      }
    }
  }
  return removed;
}

/** Deteksi referensi DB dengan berkas hilang. Tidak mengubah status apa pun. */
export function reconcileFiles(ctx: Ctx) {
  const missing: { type: string; id: string }[] = [];
  for (const r of ctx.db.query<{ id: string; k: string }, []>("SELECT id, bukti_storage_key AS k FROM payments").all()) {
    if (!ctx.files.exists("proof", r.k)) missing.push({ type: "payment_proof", id: r.id });
  }
  for (const r of ctx.db.query<{ id: string; k: string }, []>("SELECT id, storage_key AS k FROM media_assets").all()) {
    if (!ctx.files.exists("media", r.k)) missing.push({ type: "media", id: r.id });
  }
  if (missing.length) ctx.log.error({ missing_count: missing.length, missing }, "file reconciliation: referenced files missing");
  return missing;
}

export function dailyJobs(ctx: Ctx) {
  const out = {
    completed: completeBookings(ctx),
    idempotency_removed: cleanupIdempotency(ctx),
    orphans_removed: cleanupOrphans(ctx),
    missing_files: reconcileFiles(ctx).length,
  };
  return out;
}

export function dailyBackup(ctx: Ctx) {
  const dir = backupDatabase(ctx, ctx.config.BACKUP_DIR);
  pruneBackups(ctx.config.BACKUP_DIR, 7, Date.now());
  return dir;
}

export { jakartaDate };
