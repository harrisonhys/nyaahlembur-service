import type { Database } from "bun:sqlite";
import { jakartaDate } from "../../common/clock/jakarta.ts";
import { immediate, recordEvent } from "../../common/db.ts";

export interface LifecycleFilter {
  userId?: string;
  packageId?: string;
  date?: string;
  bookingId?: string;
}

function filterSql(f: LifecycleFilter) {
  const c: string[] = [];
  const p: string[] = [];
  if (f.userId) { c.push("user_id = ?"); p.push(f.userId); }
  if (f.packageId) { c.push("package_id = ?"); p.push(f.packageId); }
  if (f.date) { c.push("tanggal_kunjungan = ?"); p.push(f.date); }
  if (f.bookingId) { c.push("id = ?"); p.push(f.bookingId); }
  return { sql: c.length ? ` AND ${c.join(" AND ")}` : "", params: p };
}

/** Di dalam transaksi tulis. Kedaluwarsakan pending yang lewat batas dan catat event sekali. */
export function expireInTx(db: Database, now: number, requestId: string, f: LifecycleFilter = {}, limit = 200): number {
  const fs = filterSql(f);
  const ids = db
    .query<{ id: string }, (string | number)[]>(
      `SELECT id FROM bookings WHERE status = 'menunggu_pembayaran' AND expires_at <= ?${fs.sql} LIMIT ?`,
    )
    .all(now, ...fs.params, limit);
  let n = 0;
  for (const { id } of ids) {
    const r = db
      .query("UPDATE bookings SET status = 'kedaluwarsa', version = version + 1, updated_at = ? WHERE id = ? AND status = 'menunggu_pembayaran' AND expires_at <= ?")
      .run(now, id, now);
    if (r.changes) {
      recordEvent(db, { bookingId: id, type: "expired", from: "menunggu_pembayaran", to: "kedaluwarsa", actorId: null, requestId, now });
      n++;
    }
  }
  return n;
}

export function expireNow(db: Database, now: number, requestId: string, f: LifecycleFilter = {}): number {
  const fs = filterSql(f);
  const has = db
    .query(`SELECT 1 FROM bookings WHERE status = 'menunggu_pembayaran' AND expires_at <= ?${fs.sql} LIMIT 1`)
    .get(now, ...fs.params);
  return has ? immediate(db, () => expireInTx(db, now, requestId, f)) : 0;
}

/** Booking berhasil yang tanggal kunjungannya sudah lewat (Jakarta) menjadi selesai/auto. */
export function completeInTx(db: Database, now: number, requestId: string, f: LifecycleFilter = {}, limit = 200): number {
  const today = jakartaDate(now);
  const fs = filterSql(f);
  const ids = db
    .query<{ id: string }, (string | number)[]>(
      `SELECT id FROM bookings WHERE status = 'berhasil' AND tanggal_kunjungan < ?${fs.sql} LIMIT ?`,
    )
    .all(today, ...fs.params, limit);
  let n = 0;
  for (const { id } of ids) {
    const r = db
      .query("UPDATE bookings SET status = 'selesai', completion_reason = 'auto', version = version + 1, updated_at = ? WHERE id = ? AND status = 'berhasil' AND tanggal_kunjungan < ?")
      .run(now, id, today);
    if (r.changes) {
      recordEvent(db, { bookingId: id, type: "completed_auto", from: "berhasil", to: "selesai", actorId: null, requestId, now });
      n++;
    }
  }
  return n;
}

export function completeNow(db: Database, now: number, requestId: string, f: LifecycleFilter = {}): number {
  const fs = filterSql(f);
  const has = db
    .query(`SELECT 1 FROM bookings WHERE status = 'berhasil' AND tanggal_kunjungan < ?${fs.sql} LIMIT 1`)
    .get(jakartaDate(now), ...fs.params);
  return has ? immediate(db, () => completeInTx(db, now, requestId, f)) : 0;
}
