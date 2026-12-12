import { immediate, recordEvent } from "../../common/db.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { canonicalHash, checkIdempotency, saveIdempotency, sha256Hex } from "../../common/idempotency.ts";
import type { UploadedFile } from "../../common/http/multipart.ts";
import { validateFile } from "../../common/http/multipart.ts";
import type { Ctx } from "../../context.ts";
import { expireInTx } from "../bookings/lifecycle.ts";
import type { BookingRow } from "../bookings/booking-views.ts";

export interface UploadResult {
  paymentId: string;
  replayed: boolean;
}

export function uploadStateError(ctx: Ctx, b: Pick<BookingRow, "status" | "expires_at" | "jumlah_unggah">, now: number) {
  if (b.status === "kedaluwarsa" || (b.status === "menunggu_pembayaran" && (b.expires_at ?? 0) <= now)) {
    return new AppError(409, "BOOKING_EXPIRED", "Waktu pembayaran telah habis. Buat pesanan baru.");
  }
  if (b.status !== "menunggu_pembayaran") return new AppError(409, "INVALID_STATE", "Pesanan tidak dapat menerima bukti pembayaran pada status ini.");
  if (b.jumlah_unggah >= ctx.config.MAX_PROOF_UPLOADS) {
    return new AppError(409, "UPLOAD_LIMIT_REACHED", "Batas unggah bukti tercapai. Hubungi admin.");
  }
  return null;
}

export function uploadProof(ctx: Ctx, o: { bookingId: string; userId: string; file: UploadedFile; idemKey: string | null; requestId: string }): UploadResult {
  const { db, config } = ctx;
  // Validasi format di luar transaksi.
  const type = validateFile(o.file, ["image/jpeg", "image/png", "application/pdf"]);
  const sha = sha256Hex(o.file.data);
  const key = `proofs/${crypto.randomUUID()}.${type.ext}`;
  const hash = canonicalHash({ booking: o.bookingId, sha256: sha });
  const scope = `POST /bookings/${o.bookingId}/payment-proof`;

  // File dipindah ke lokasi final sebelum transaksi; commit tidak pernah menunjuk file yang belum ada.
  ctx.files.put("proof", key, o.file.data);
  let expiredErr: AppError | null = null;
  try {
    const result = immediate(db, () => {
      const now = ctx.clock.now();
      if (o.idemKey) {
        const existing = checkIdempotency(db, o.userId, scope, o.idemKey, hash, now);
        if (existing) return { paymentId: existing, replayed: true };
      }
      const b = db.query<BookingRow, [string, string]>("SELECT * FROM bookings WHERE id = ? AND user_id = ?").get(o.bookingId, o.userId);
      if (!b) throw new AppError(404, "NOT_FOUND", "Pesanan tidak ditemukan.");
      const err = uploadStateError(ctx, b, now);
      if (err) {
        if (err.code === "BOOKING_EXPIRED") {
          expireInTx(db, now, o.requestId, { bookingId: b.id }); // commit pembaruan expiry, lalu tolak
          expiredErr = err;
          return null;
        }
        throw err;
      }
      const paymentId = crypto.randomUUID();
      db.query(
        `INSERT INTO payments (id, booking_id, attempt_no, metode, nominal, bukti_storage_key, bukti_mime, bukti_size, bukti_sha256, status, uploaded_at)
         VALUES (?, ?, ?, 'transfer_bank', ?, ?, ?, ?, ?, 'menunggu_verifikasi', ?)`,
      ).run(paymentId, b.id, b.jumlah_unggah + 1, b.total, key, type.mime, o.file.data.length, sha, now);
      db.query("UPDATE bookings SET status = 'diproses', expires_at = NULL, jumlah_unggah = jumlah_unggah + 1, version = version + 1, updated_at = ? WHERE id = ?")
        .run(now, b.id);
      recordEvent(db, { bookingId: b.id, type: "proof_uploaded", from: "menunggu_pembayaran", to: "diproses", actorId: o.userId, paymentId, requestId: o.requestId, now });
      if (o.idemKey) {
        saveIdempotency(db, { userId: o.userId, scope, key: o.idemKey, hash, type: "payment", resourceId: paymentId, now, retentionDays: config.IDEMPOTENCY_RETENTION_DAYS });
      }
      return { paymentId, replayed: false };
    });
    if (!result || result.replayed) ctx.files.remove("proof", key);
    if (!result) throw expiredErr!;
    return result;
  } catch (e) {
    ctx.files.remove("proof", key);
    throw e;
  }
}
