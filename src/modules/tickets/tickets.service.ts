import { randomBytes } from "node:crypto";
import { audit, immediate, recordEvent } from "../../common/db.ts";
import { AppError, notFound } from "../../common/errors/app-error.ts";
import { iso, isoOrNull, jakartaDate } from "../../common/clock/jakarta.ts";
import type { Ctx } from "../../context.ts";
import { participants, type BookingRow } from "../bookings/booking-views.ts";
import { completeNow } from "../bookings/lifecycle.ts";

export const newQrToken = () => randomBytes(32).toString("base64url");

interface TicketRow { id: string; booking_id: string; kode_qr: string; terbit_at: number; digunakan_at: number | null; digunakan_oleh: string | null }

export function ticketView(ctx: Ctx, b: BookingRow, now: number) {
  const t = ctx.db.query<TicketRow, [string]>("SELECT * FROM tickets WHERE booking_id = ?").get(b.id);
  if (!t || (b.status !== "berhasil" && b.status !== "selesai")) {
    throw new AppError(409, "TICKET_NOT_AVAILABLE", "Tiket belum diterbitkan.");
  }
  const d = ctx.db.query<{ nama_pemesan: string }, [string]>("SELECT nama_pemesan FROM booking_details WHERE booking_id = ?").get(b.id);
  const mp = ctx.db
    .query<{ nama: string | null; alamat: string | null; keterangan: string | null; updated_at: number }, [string]>(
      "SELECT nama, alamat, keterangan, updated_at FROM meeting_points WHERE package_id = ?",
    )
    .get(b.package_id);
  const hasMp = !!mp && !!(mp.nama || mp.alamat || mp.keterangan);
  return {
    ticket_id: t.id,
    booking_id: b.id,
    kode_pesanan: b.kode_pesanan,
    kode_qr: t.kode_qr,
    status: b.status,
    nama_paket: b.nama_paket,
    nama_pemesan: d?.nama_pemesan ?? null,
    tanggal_kunjungan: b.tanggal_kunjungan,
    waktu_mulai: b.waktu_mulai,
    durasi_label: b.durasi_label,
    peserta: participants(ctx.db, b.id).map((p) => ({ tipe_peserta: p.tipe_peserta, jumlah: p.jumlah })),
    total_peserta: b.total_peserta,
    total_dibayar: b.total,
    currency: "IDR",
    meeting_point: hasMp ? { nama: mp!.nama, alamat: mp!.alamat, keterangan: mp!.keterangan } : null,
    meeting_point_updated_at: hasMp ? iso(mp!.updated_at) : null,
    terbit_at: iso(t.terbit_at),
    digunakan_at: isoOrNull(t.digunakan_at),
    completion_reason: b.completion_reason,
    can_check_in: b.status === "berhasil" && t.digunakan_at === null && b.tanggal_kunjungan === jakartaDate(now),
  };
}

export function scanTicket(ctx: Ctx, admin: { id: string }, kodeQr: string, requestId: string) {
  const { db } = ctx;
  const peek = db.query<{ booking_id: string }, [string]>("SELECT booking_id FROM tickets WHERE kode_qr = ?").get(kodeQr);
  if (!peek) throw notFound("Tiket tidak dikenal.");
  // Selaraskan completion lebih dulu agar tiket lewat tanggal ditolak sebagai tidak valid.
  completeNow(db, ctx.clock.now(), requestId, { bookingId: peek.booking_id });

  return immediate(db, () => {
    const now = ctx.clock.now();
    const t = db.query<TicketRow, [string]>("SELECT * FROM tickets WHERE kode_qr = ?").get(kodeQr);
    if (!t) throw notFound("Tiket tidak dikenal.");
    const b = db.query<BookingRow, [string]>("SELECT * FROM bookings WHERE id = ?").get(t.booking_id)!;
    if (t.digunakan_at !== null) throw new AppError(409, "TICKET_USED", "Tiket sudah pernah dipindai.");
    if (b.status !== "berhasil") throw new AppError(409, "TICKET_NOT_VALID", "Status pesanan tidak mengizinkan check-in.");
    if (b.tanggal_kunjungan !== jakartaDate(now)) throw new AppError(409, "TICKET_DATE_INVALID", "Tanggal check-in tidak sesuai.");

    const r = db.query("UPDATE tickets SET digunakan_at = ?, digunakan_oleh = ? WHERE id = ? AND digunakan_at IS NULL").run(now, admin.id, t.id);
    if (!r.changes) throw new AppError(409, "TICKET_USED", "Tiket sudah pernah dipindai.");
    db.query("UPDATE bookings SET status = 'selesai', completion_reason = 'scan', version = version + 1, updated_at = ? WHERE id = ? AND status = 'berhasil'")
      .run(now, b.id);
    recordEvent(db, { bookingId: b.id, type: "checked_in", from: "berhasil", to: "selesai", actorId: admin.id, requestId, now });
    audit(db, { actorId: admin.id, action: "ticket.scan", targetType: "ticket", targetId: t.id, before: { status: "berhasil" }, after: { status: "selesai" }, requestId, now });
    const d = db.query<{ nama_pemesan: string }, [string]>("SELECT nama_pemesan FROM booking_details WHERE booking_id = ?").get(b.id);
    return {
      ticket_id: t.id,
      kode_pesanan: b.kode_pesanan,
      nama_paket: b.nama_paket,
      nama_pemesan: d?.nama_pemesan ?? null,
      tanggal_kunjungan: b.tanggal_kunjungan,
      total_peserta: b.total_peserta,
      digunakan_at: iso(now),
      status: "selesai",
    };
  });
}
