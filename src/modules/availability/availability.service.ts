import type { Database } from "bun:sqlite";

/** Peserta yang menahan kuota. Pending yang sudah lewat expiry tidak dihitung walau belum diperbarui scheduler. */
export function reservedCount(db: Database, packageId: string, date: string, now: number): number {
  const r = db
    .query<{ n: number }, [string, string, number]>(
      `SELECT COALESCE(SUM(total_peserta), 0) AS n FROM bookings
       WHERE package_id = ? AND tanggal_kunjungan = ?
         AND (status IN ('diproses','berhasil','selesai') OR (status = 'menunggu_pembayaran' AND expires_at > ?))`,
    )
    .get(packageId, date, now);
  return r?.n ?? 0;
}
