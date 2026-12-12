import { Router } from "express";
import { z } from "zod";
import { iso } from "../../common/clock/jakarta.ts";
import { noStore, ok, okList } from "../../common/http/envelope.ts";
import { wrap } from "../../common/http/rate-limit.ts";
import { readIdempotencyKey } from "../../common/idempotency.ts";
import { jsonBody, paginationSchema, parse } from "../../common/validation/index.ts";
import type { Ctx } from "../../context.ts";
import { bookingSummary, bookingView, canUploadProof, getBooking, type BookingRow } from "./booking-views.ts";
import { createBooking, TAB_STATUSES } from "./bookings.service.ts";
import { completeNow, expireNow } from "./lifecycle.ts";
import { ownedBooking } from "./ownership.ts";

const listQuery = z.object({
  tab: z.enum(["menunggu_pembayaran", "diproses", "selesai", "semua"]).default("semua"),
  ...paginationSchema,
});

export function bookingRoutes(ctx: Ctx) {
  const r = Router();
  const { db, config, clock } = ctx;

  const owned = (id: string, userId: string, requestId: string) => ownedBooking(ctx, id, userId, requestId);

  r.post("/", wrap((req, res) => {
    noStore(res);
    const key = readIdempotencyKey(req);
    const user = res.locals.principal!;
    const out = createBooking(ctx, user, jsonBody(req), key, res.locals.requestId);
    const b = getBooking(db, out.bookingId, user.id)!;
    if (out.replayed) res.setHeader("Idempotency-Replayed", "true");
    // Replay mengembalikan state terkini; booking yang sudah kedaluwarsa tetap dikembalikan sebagai kedaluwarsa.
    const fresh = out.replayed ? owned(out.bookingId, user.id, res.locals.requestId) : b;
    ok(res, bookingView(db, config, fresh, clock.now()), out.replayed ? 200 : 201);
  }));

  r.get("/", wrap((req, res) => {
    noStore(res);
    const q = parse(listQuery, req.query);
    const user = res.locals.principal!;
    const now = clock.now();
    expireNow(db, now, res.locals.requestId, { userId: user.id });
    completeNow(db, now, res.locals.requestId, { userId: user.id });
    const statuses = TAB_STATUSES[q.tab];
    const cond = statuses ? ` AND status IN (${statuses.map(() => "?").join(",")})` : "";
    const params = [user.id, ...(statuses ?? [])];
    const total = db.query<{ n: number }, string[]>(`SELECT COUNT(*) AS n FROM bookings WHERE user_id = ?${cond}`).get(...params)!.n;
    const rows = db
      .query<BookingRow, (string | number)[]>(`SELECT * FROM bookings WHERE user_id = ?${cond} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
      .all(...params, q.limit, (q.page - 1) * q.limit);
    okList(res, rows.map(bookingSummary), { page: q.page, limit: q.limit, total });
  }));

  r.get("/:id", wrap((req, res) => {
    noStore(res);
    const b = owned(String(req.params.id), res.locals.principal!.id, res.locals.requestId);
    ok(res, bookingView(db, config, b, clock.now()));
  }));

  r.get("/:id/payment", wrap((req, res) => {
    noStore(res);
    const b = owned(String(req.params.id), res.locals.principal!.id, res.locals.requestId);
    const now = clock.now();
    ok(res, {
      booking_id: b.id,
      metode: "transfer_bank",
      bank: b.bank_tujuan,
      nomor_rekening: b.no_rekening_tujuan,
      atas_nama: b.rekening_atas_nama,
      total: b.total,
      currency: "IDR",
      status: b.status,
      expires_at: b.expires_at ? iso(b.expires_at) : null,
      server_time: iso(now),
      remaining_seconds: b.status === "menunggu_pembayaran" && b.expires_at ? Math.max(0, b.expires_at - now) : 0,
      jumlah_unggah: b.jumlah_unggah,
      remaining_uploads: Math.max(0, config.MAX_PROOF_UPLOADS - b.jumlah_unggah),
      can_upload_proof: canUploadProof(b, now, config.MAX_PROOF_UPLOADS),
    });
  }));

  return r;
}
