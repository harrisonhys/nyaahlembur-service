import { audit, immediate, recordEvent } from "../../common/db.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { jakartaDate } from "../../common/clock/jakarta.ts";
import type { Ctx } from "../../context.ts";
import type { BookingRow, PaymentRow } from "../bookings/booking-views.ts";
import { newQrToken } from "../tickets/tickets.service.ts";

const invalidState = (m = "Status pembayaran/pesanan tidak mengizinkan aksi ini.") => new AppError(409, "INVALID_STATE", m);

function load(ctx: Ctx, paymentId: string) {
  const p = ctx.db.query<PaymentRow, [string]>("SELECT * FROM payments WHERE id = ?").get(paymentId);
  if (!p) throw new AppError(404, "NOT_FOUND", "Pembayaran tidak ditemukan.");
  const b = ctx.db.query<BookingRow, [string]>("SELECT * FROM bookings WHERE id = ?").get(p.booking_id)!;
  const latest = ctx.db.query<{ id: string }, [string]>("SELECT id FROM payments WHERE booking_id = ? ORDER BY attempt_no DESC LIMIT 1").get(b.id)!;
  return { p, b, isLatest: latest.id === p.id };
}

export function approvePayment(ctx: Ctx, admin: { id: string }, paymentId: string, requestId: string) {
  const { db } = ctx;
  return immediate(db, () => {
    const now = ctx.clock.now();
    const { p, b, isLatest } = load(ctx, paymentId);
    if (p.status === "disetujui") {
      const t = db.query<{ id: string }, [string]>("SELECT id FROM tickets WHERE booking_id = ?").get(b.id);
      return { payment_id: p.id, status_pembayaran: "disetujui", booking_id: b.id, status_pesanan: b.status, ticket_id: t?.id ?? null };
    }
    if (p.status !== "menunggu_verifikasi" || !isLatest || b.status !== "diproses") throw invalidState();
    if (b.tanggal_kunjungan < jakartaDate(now)) {
      throw new AppError(409, "VISIT_DATE_PASSED", "Tanggal kunjungan sudah lewat. Tangani secara manual.");
    }
    const r = db.query("UPDATE payments SET status = 'disetujui', verified_by = ?, verified_at = ? WHERE id = ? AND status = 'menunggu_verifikasi'")
      .run(admin.id, now, p.id);
    if (!r.changes) throw invalidState();
    db.query("UPDATE bookings SET status = 'berhasil', version = version + 1, updated_at = ? WHERE id = ? AND status = 'diproses'").run(now, b.id);
    const ticketId = crypto.randomUUID();
    db.query("INSERT INTO tickets (id, booking_id, kode_qr, terbit_at) VALUES (?, ?, ?, ?)").run(ticketId, b.id, newQrToken(), now);
    recordEvent(db, { bookingId: b.id, type: "payment_approved", from: "diproses", to: "berhasil", actorId: admin.id, paymentId: p.id, requestId, now });
    audit(db, { actorId: admin.id, action: "payment.approve", targetType: "payment", targetId: p.id,
      before: { status: "menunggu_verifikasi", booking: "diproses" }, after: { status: "disetujui", booking: "berhasil" }, requestId, now });
    return { payment_id: p.id, status_pembayaran: "disetujui", booking_id: b.id, status_pesanan: "berhasil", ticket_id: ticketId };
  });
}

/** Alasan tidak boleh berisi token acak panjang atau path berkas. */
export function reasonLooksUnsafe(s: string) {
  return /(^|\s)\/[\w.-]+\/|proofs\/|\.\.\/|[A-Za-z0-9_-]{32,}/.test(s);
}

export function rejectPayment(ctx: Ctx, admin: { id: string }, paymentId: string, alasan: string, requestId: string) {
  const { db, config } = ctx;
  return immediate(db, () => {
    const now = ctx.clock.now();
    const { p, b, isLatest } = load(ctx, paymentId);
    const out = (expires: number | null) => ({
      payment_id: p.id, status_pembayaran: "ditolak", booking_id: b.id, status_pesanan: "menunggu_pembayaran",
      alasan_penolakan: alasan, expires_at: expires,
    });
    if (p.status === "ditolak") {
      if (p.alasan_penolakan !== alasan) throw invalidState("Pembayaran sudah ditolak dengan alasan lain.");
      return { ...out(b.expires_at), status_pesanan: b.status };
    }
    if (p.status !== "menunggu_verifikasi" || !isLatest || b.status !== "diproses") throw invalidState();
    const expires = now + config.PAYMENT_WINDOW_MINUTES * 60;
    const r = db.query("UPDATE payments SET status = 'ditolak', alasan_penolakan = ?, verified_by = ?, verified_at = ? WHERE id = ? AND status = 'menunggu_verifikasi'")
      .run(alasan, admin.id, now, p.id);
    if (!r.changes) throw invalidState();
    db.query("UPDATE bookings SET status = 'menunggu_pembayaran', expires_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'diproses'")
      .run(expires, now, b.id);
    recordEvent(db, { bookingId: b.id, type: "payment_rejected", from: "diproses", to: "menunggu_pembayaran", actorId: admin.id, paymentId: p.id, reason: alasan, requestId, now });
    audit(db, { actorId: admin.id, action: "payment.reject", targetType: "payment", targetId: p.id,
      before: { status: "menunggu_verifikasi", booking: "diproses" }, after: { status: "ditolak", booking: "menunggu_pembayaran", alasan }, requestId, now });
    return out(expires);
  });
}
