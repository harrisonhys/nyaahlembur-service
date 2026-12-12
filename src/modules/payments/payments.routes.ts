import { Router } from "express";
import { iso } from "../../common/clock/jakarta.ts";
import { notFound } from "../../common/errors/app-error.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { noStore, ok } from "../../common/http/envelope.ts";
import { readSingleFile } from "../../common/http/multipart.ts";
import { rateLimit, wrap } from "../../common/http/rate-limit.ts";
import { readIdempotencyKey } from "../../common/idempotency.ts";
import { uuidSchema } from "../../common/validation/index.ts";
import type { Ctx } from "../../context.ts";
import { proofUrl, type PaymentRow } from "../bookings/booking-views.ts";
import { ownedBooking } from "../bookings/ownership.ts";
import { uploadProof, uploadStateError } from "./payments.service.ts";

export function sendProof(ctx: Ctx, res: import("express").Response, p: Pick<PaymentRow, "bukti_storage_key" | "bukti_mime">, filename: string) {
  const data = ctx.files.read("proof", p.bukti_storage_key);
  if (!data) {
    ctx.log.error({ request_id: res.locals.requestId }, "proof file missing");
    throw new AppError(503, "PROOF_UNAVAILABLE", "Berkas bukti tidak tersedia.");
  }
  res.setHeader("Content-Type", p.bukti_mime);
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(data);
}

export const proofFilename = (kode: string, attempt: number, mime: string) =>
  `bukti-${kode}-${attempt}.${mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : "jpg"}`;

export function paymentRoutes(ctx: Ctx) {
  const r = Router();
  const uploadLimit = rateLimit({ max: 10, key: (_q, res) => `upload:${res.locals.principal!.id}` });

  r.post("/:id/payment-proof", uploadLimit, wrap(async (req, res) => {
    noStore(res);
    const user = res.locals.principal!;
    const id = String(req.params.id);
    // Auth dan kepemilikan diperiksa sebelum body dibaca.
    const b = ownedBooking(ctx, id, user.id, res.locals.requestId);
    const key = readIdempotencyKey(req);
    if (!key) {
      const early = uploadStateError(ctx, b, ctx.clock.now());
      if (early) throw early;
    }
    const file = await readSingleFile(req, { field: "bukti", maxBytes: ctx.config.UPLOAD_MAX_BYTES });
    const out = uploadProof(ctx, { bookingId: id, userId: user.id, file, idemKey: key, requestId: res.locals.requestId });
    const p = ctx.db.query<PaymentRow & { jumlah_unggah: number; booking_status: string; booking_expires: number | null }, [string]>(
      `SELECT p.*, b.jumlah_unggah, b.status AS booking_status, b.expires_at AS booking_expires FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE p.id = ?`,
    ).get(out.paymentId)!;
    if (out.replayed) res.setHeader("Idempotency-Replayed", "true");
    ok(res, {
      payment_id: p.id,
      booking_id: p.booking_id,
      status_pembayaran: p.status,
      status_pesanan: p.booking_status,
      uploaded_at: iso(p.uploaded_at),
      expires_at: p.booking_expires ? iso(p.booking_expires) : null,
      jumlah_unggah: p.jumlah_unggah,
      proof_url: proofUrl(p.booking_id, p.id),
    }, out.replayed ? 200 : 201);
  }));

  r.get("/:id/payments/:paymentId/proof", wrap((req, res) => {
    noStore(res);
    const b = ownedBooking(ctx, String(req.params.id), res.locals.principal!.id, res.locals.requestId);
    const pid = String(req.params.paymentId);
    const p = uuidSchema.safeParse(pid).success
      ? ctx.db.query<PaymentRow, [string, string]>("SELECT * FROM payments WHERE id = ? AND booking_id = ?").get(pid, b.id)
      : null;
    if (!p) throw notFound("Pembayaran tidak ditemukan.");
    sendProof(ctx, res, p, proofFilename(b.kode_pesanan, p.attempt_no, p.bukti_mime));
  }));
  return r;
}
