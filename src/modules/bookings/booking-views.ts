import type { Database } from "bun:sqlite";
import { iso, isoOrNull } from "../../common/clock/jakarta.ts";
import type { Config } from "../../config/index.ts";

export interface BookingRow {
  id: string; kode_pesanan: string; user_id: string; package_id: string; nama_paket: string; ringkasan_paket: string;
  tanggal_kunjungan: string; waktu_mulai: string; durasi_label: string; durasi_jam: number | null; menginap: number;
  total_peserta: number; subtotal_peserta: number; biaya_layanan: number; total: number;
  bank_tujuan: string; no_rekening_tujuan: string; rekening_atas_nama: string;
  status: string; expires_at: number | null; jumlah_unggah: number; completion_reason: string | null;
  version: number; created_at: number; updated_at: number;
}

export interface PaymentRow {
  id: string; booking_id: string; attempt_no: number; nominal: number; status: string; alasan_penolakan: string | null;
  uploaded_at: number; verified_at: number | null; bukti_mime: string; bukti_storage_key: string;
}

export const proofUrl = (bookingId: string, paymentId: string) => `/api/v1/bookings/${bookingId}/payments/${paymentId}/proof`;

export const canUploadProof = (b: Pick<BookingRow, "status" | "expires_at" | "jumlah_unggah">, now: number, max: number) =>
  b.status === "menunggu_pembayaran" && b.expires_at !== null && b.expires_at > now && b.jumlah_unggah < max;

export function getBooking(db: Database, id: string, userId?: string): BookingRow | null {
  return userId
    ? db.query<BookingRow, [string, string]>("SELECT * FROM bookings WHERE id = ? AND user_id = ?").get(id, userId)
    : db.query<BookingRow, [string]>("SELECT * FROM bookings WHERE id = ?").get(id);
}

export function participants(db: Database, bookingId: string) {
  return db
    .query<{ tipe_peserta: string; jumlah: number; harga_satuan: number; subtotal: number }, [string]>(
      "SELECT tipe_peserta, jumlah, harga_satuan, subtotal FROM booking_participants WHERE booking_id = ? ORDER BY CASE tipe_peserta WHEN 'dewasa' THEN 1 WHEN 'anak' THEN 2 ELSE 3 END",
    )
    .all(bookingId);
}

export function latestPayment(db: Database, bookingId: string): PaymentRow | null {
  return db
    .query<PaymentRow, [string]>("SELECT * FROM payments WHERE booking_id = ? ORDER BY attempt_no DESC LIMIT 1")
    .get(bookingId);
}

export function bookingView(db: Database, config: Config, b: BookingRow, now: number) {
  const d = db
    .query<{ nama_pemesan: string; no_whatsapp: string; catatan: string | null }, [string]>(
      "SELECT nama_pemesan, no_whatsapp, catatan FROM booking_details WHERE booking_id = ?",
    )
    .get(b.id);
  const lp = latestPayment(db, b.id);
  const ticket = db.query<{ id: string }, [string]>("SELECT id FROM tickets WHERE booking_id = ?").get(b.id);
  return {
    id: b.id,
    kode_pesanan: b.kode_pesanan,
    status: b.status,
    package_id: b.package_id,
    nama_paket: b.nama_paket,
    ringkasan_paket: b.ringkasan_paket,
    tanggal_kunjungan: b.tanggal_kunjungan,
    waktu_mulai: b.waktu_mulai,
    durasi_label: b.durasi_label,
    menginap: b.menginap === 1,
    peserta: participants(db, b.id),
    total_peserta: b.total_peserta,
    subtotal_peserta: b.subtotal_peserta,
    biaya_layanan: b.biaya_layanan,
    total: b.total,
    currency: "IDR",
    nama_pemesan: d?.nama_pemesan ?? null,
    no_whatsapp: d?.no_whatsapp ?? null,
    catatan: d?.catatan ?? null,
    expires_at: isoOrNull(b.expires_at),
    server_time: iso(now),
    jumlah_unggah: b.jumlah_unggah,
    remaining_uploads: Math.max(0, config.MAX_PROOF_UPLOADS - b.jumlah_unggah),
    can_upload_proof: canUploadProof(b, now, config.MAX_PROOF_UPLOADS),
    ticket_available: !!ticket && (b.status === "berhasil" || b.status === "selesai"),
    latest_payment: lp
      ? {
          id: lp.id,
          attempt_no: lp.attempt_no,
          status: lp.status,
          uploaded_at: iso(lp.uploaded_at),
          alasan_penolakan: lp.alasan_penolakan,
          proof_url: proofUrl(b.id, lp.id),
        }
      : null,
    alasan_penolakan: lp?.status === "ditolak" ? lp.alasan_penolakan : null,
    created_at: iso(b.created_at),
    version: b.version,
  };
}

export function bookingSummary(b: BookingRow) {
  return {
    id: b.id,
    kode_pesanan: b.kode_pesanan,
    status: b.status,
    nama_paket: b.nama_paket,
    tanggal_kunjungan: b.tanggal_kunjungan,
    waktu_mulai: b.waktu_mulai,
    total_peserta: b.total_peserta,
    total: b.total,
    currency: "IDR",
    expires_at: isoOrNull(b.expires_at),
    created_at: iso(b.created_at),
  };
}
