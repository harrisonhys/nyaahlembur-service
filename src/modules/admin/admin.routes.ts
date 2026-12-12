import { Router } from "express";
import { z } from "zod";
import { iso, isoOrNull, isValidDate } from "../../common/clock/jakarta.ts";
import { AppError, notFound, validation } from "../../common/errors/app-error.ts";
import { noStore, ok, okList } from "../../common/http/envelope.ts";
import { readSingleFile, validateFile } from "../../common/http/multipart.ts";
import { rateLimit, wrap } from "../../common/http/rate-limit.ts";
import { dateSchema, escapeLike, jsonBody, paginationSchema, parse, uuidSchema } from "../../common/validation/index.ts";
import { sha256Hex } from "../../common/idempotency.ts";
import type { Ctx } from "../../context.ts";
import { bookingSummary, latestPayment, participants, getBooking, proofUrl, type BookingRow, type PaymentRow } from "../bookings/booking-views.ts";
import { completeNow, expireNow } from "../bookings/lifecycle.ts";
import { listPackages, packageDetail, toCard } from "../catalog/catalog.service.ts";
import { proofFilename, sendProof } from "../payments/payments.routes.ts";
import { scanTicket } from "../tickets/tickets.service.ts";
import { approvePayment, reasonLooksUnsafe, rejectPayment } from "./admin-payments.service.ts";
import { createPackage, createPackageSchema, meetingPointSchema, setPackageStatus, statusSchema, updateMeetingPoint, updatePackage, updatePackageSchema } from "./admin-packages.service.ts";

const idParam = (req: import("express").Request, name = "id") => {
  const v = String(req.params[name]);
  if (!uuidSchema.safeParse(v).success) throw notFound();
  return v;
};

export function adminRoutes(ctx: Ctx) {
  const r = Router();
  const { db, clock } = ctx;
  r.use((_req, res, next) => { noStore(res); next(); });

  // ---- Bookings
  const bookingsQuery = z.object({
    status: z.enum(["menunggu_pembayaran", "diproses", "berhasil", "selesai", "kedaluwarsa"]).optional(),
    date: dateSchema.optional(),
    q: z.string().trim().max(100).optional(),
    ...paginationSchema,
  });
  r.get("/bookings", wrap((req, res) => {
    const q = parse(bookingsQuery, req.query);
    if (q.date && !isValidDate(q.date)) throw validation([{ field: "date", reason: "Tanggal tidak valid." }]);
    const now = clock.now();
    expireNow(db, now, res.locals.requestId);
    completeNow(db, now, res.locals.requestId);
    const c: string[] = [];
    const p: (string | number)[] = [];
    if (q.status) { c.push("b.status = ?"); p.push(q.status); }
    if (q.date) { c.push("b.tanggal_kunjungan = ?"); p.push(q.date); }
    if (q.q) {
      c.push("(b.kode_pesanan LIKE ? ESCAPE '\\' OR d.nama_pemesan LIKE ? ESCAPE '\\')");
      p.push(`%${escapeLike(q.q)}%`, `%${escapeLike(q.q)}%`);
    }
    const w = c.length ? `WHERE ${c.join(" AND ")}` : "";
    const from = `FROM bookings b JOIN booking_details d ON d.booking_id = b.id ${w}`;
    const total = db.query<{ n: number }, (string | number)[]>(`SELECT COUNT(*) AS n ${from}`).get(...p)!.n;
    const rows = db.query<BookingRow & { nama_pemesan: string }, (string | number)[]>(
      `SELECT b.*, d.nama_pemesan ${from} ORDER BY b.created_at DESC, b.id LIMIT ? OFFSET ?`,
    ).all(...p, q.limit, (q.page - 1) * q.limit);
    okList(res, rows.map((b) => ({ ...bookingSummary(b), nama_pemesan: b.nama_pemesan })), { page: q.page, limit: q.limit, total });
  }));

  r.get("/bookings/:id", wrap((req, res) => {
    const id = idParam(req);
    const now = clock.now();
    expireNow(db, now, res.locals.requestId, { bookingId: id });
    completeNow(db, now, res.locals.requestId, { bookingId: id });
    const b = getBooking(db, id);
    if (!b) throw notFound("Pesanan tidak ditemukan.");
    const d = db.query<Record<string, unknown>, [string]>("SELECT nama_pemesan, no_whatsapp, catatan FROM booking_details WHERE booking_id = ?").get(id);
    const payments = db.query<PaymentRow, [string]>("SELECT * FROM payments WHERE booking_id = ? ORDER BY attempt_no").all(id).map((x) => ({
      id: x.id, attempt_no: x.attempt_no, nominal: x.nominal, status: x.status, alasan_penolakan: x.alasan_penolakan,
      uploaded_at: iso(x.uploaded_at), verified_at: isoOrNull(x.verified_at), proof_url: `/api/v1/admin/payments/${x.id}/proof`,
    }));
    const events = db.query<Record<string, any>, [string]>(
      "SELECT event_type, from_status, to_status, actor_id, payment_id, reason, created_at FROM booking_events WHERE booking_id = ? ORDER BY created_at, rowid",
    ).all(id).map((e) => ({ ...e, created_at: iso(e.created_at) }));
    const t = db.query<{ id: string; digunakan_at: number | null }, [string]>("SELECT id, digunakan_at FROM tickets WHERE booking_id = ?").get(id);
    ok(res, {
      ...bookingSummary(b), package_id: b.package_id, user_id: b.user_id, ...d, peserta: participants(db, id),
      subtotal_peserta: b.subtotal_peserta, biaya_layanan: b.biaya_layanan, jumlah_unggah: b.jumlah_unggah,
      completion_reason: b.completion_reason, ticket: t ? { id: t.id, digunakan_at: isoOrNull(t.digunakan_at) } : null,
      payments, events, version: b.version,
    });
  }));

  // ---- Payments
  const paymentsQuery = z.object({
    status: z.enum(["menunggu_verifikasi", "disetujui", "ditolak"]).default("menunggu_verifikasi"),
    ...paginationSchema,
  });
  r.get("/payments", wrap((req, res) => {
    const q = parse(paymentsQuery, req.query);
    const total = db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM payments WHERE status = ?").get(q.status)!.n;
    const rows = db.query<Record<string, any>, [string, number, number]>(
      `SELECT p.id, p.booking_id, p.attempt_no, p.nominal, p.status, p.uploaded_at, b.kode_pesanan, d.nama_pemesan
       FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN booking_details d ON d.booking_id = b.id
       WHERE p.status = ? ORDER BY p.uploaded_at, p.id LIMIT ? OFFSET ?`,
    ).all(q.status, q.limit, (q.page - 1) * q.limit);
    okList(res, rows.map((x) => ({ ...x, uploaded_at: iso(x.uploaded_at) })), { page: q.page, limit: q.limit, total });
  }));

  const paymentOr404 = (id: string) => {
    const p = db.query<PaymentRow, [string]>("SELECT * FROM payments WHERE id = ?").get(id);
    if (!p) throw notFound("Pembayaran tidak ditemukan.");
    return p;
  };

  r.get("/payments/:id", wrap((req, res) => {
    const p = paymentOr404(idParam(req));
    const b = getBooking(db, p.booking_id)!;
    const lp = latestPayment(db, b.id);
    ok(res, {
      id: p.id, attempt_no: p.attempt_no, status: p.status, nominal_diharapkan: p.nominal, currency: "IDR",
      alasan_penolakan: p.alasan_penolakan, uploaded_at: iso(p.uploaded_at), verified_at: isoOrNull(p.verified_at),
      is_latest: lp?.id === p.id,
      booking: { ...bookingSummary(b), peserta: participants(db, b.id) },
      proof_url: `/api/v1/admin/payments/${p.id}/proof`,
    });
  }));

  r.get("/payments/:id/proof", wrap((req, res) => {
    const p = paymentOr404(idParam(req));
    const b = getBooking(db, p.booking_id)!;
    sendProof(ctx, res, p, proofFilename(b.kode_pesanan, p.attempt_no, p.bukti_mime));
  }));

  r.post("/payments/:id/approve", wrap((req, res) => {
    const id = idParam(req);
    const body = parse(z.strictObject({}), jsonBody(req));
    void body;
    ok(res, approvePayment(ctx, res.locals.principal!, id, res.locals.requestId));
  }));

  r.post("/payments/:id/reject", wrap((req, res) => {
    const id = idParam(req);
    const { alasan } = parse(z.strictObject({ alasan: z.string().trim().min(5, "Minimal 5 karakter.").max(500, "Maksimal 500 karakter.") }), jsonBody(req));
    if (reasonLooksUnsafe(alasan)) throw validation([{ field: "alasan", reason: "Alasan tidak boleh memuat token atau path berkas." }]);
    ok(res, rejectPayment(ctx, res.locals.principal!, id, alasan, res.locals.requestId));
  }));

  // ---- Packages
  const pkgQuery = z.object({
    q: z.string().trim().max(100).optional(),
    kategori_id: uuidSchema.optional(),
    is_aktif: z.enum(["true", "false"]).optional(),
    ...paginationSchema,
  });
  r.get("/packages", wrap((req, res) => {
    const q = parse(pkgQuery, req.query);
    const { rows, total } = listPackages(db, {
      q: q.q || undefined, kategori_id: q.kategori_id, onlyActive: false,
      is_aktif: q.is_aktif === undefined ? undefined : q.is_aktif === "true" ? 1 : 0,
    }, q.page, q.limit);
    okList(res, rows.map((x) => ({ ...toCard(x), is_aktif: x.is_aktif === 1, is_recommended: x.is_recommended === 1, display_order: x.display_order })), { page: q.page, limit: q.limit, total });
  }));
  r.get("/packages/:id", wrap((req, res) => {
    const d = packageDetail(db, idParam(req), { onlyActive: false, admin: true });
    if (!d) throw notFound("Paket tidak ditemukan.");
    ok(res, d);
  }));
  r.post("/packages", wrap((req, res) => {
    const input = parse(createPackageSchema, jsonBody(req));
    const id = createPackage(ctx, res.locals.principal!, input, res.locals.requestId);
    ok(res, packageDetail(db, id, { onlyActive: false, admin: true }), 201);
  }));
  r.put("/packages/:id", wrap((req, res) => {
    const id = idParam(req);
    updatePackage(ctx, res.locals.principal!, id, parse(updatePackageSchema, jsonBody(req)), res.locals.requestId);
    ok(res, packageDetail(db, id, { onlyActive: false, admin: true }));
  }));
  r.patch("/packages/:id/status", wrap((req, res) => {
    const id = idParam(req);
    setPackageStatus(ctx, res.locals.principal!, id, parse(statusSchema, jsonBody(req)), res.locals.requestId);
    ok(res, packageDetail(db, id, { onlyActive: false, admin: true }));
  }));
  r.put("/packages/:id/meeting-point", wrap((req, res) => {
    const id = idParam(req);
    updateMeetingPoint(ctx, res.locals.principal!, id, parse(meetingPointSchema, jsonBody(req)), res.locals.requestId);
    ok(res, packageDetail(db, id, { onlyActive: false, admin: true }));
  }));

  // ---- Media
  r.post("/media", rateLimit({ max: 10, key: (_q, res) => `upload:${res.locals.principal!.id}` }), wrap(async (req, res) => {
    const file = await readSingleFile(req, { field: "file", maxBytes: ctx.config.UPLOAD_MAX_BYTES });
    const type = validateFile(file, ["image/jpeg", "image/png", "image/webp"]);
    const id = crypto.randomUUID();
    const key = `${crypto.randomUUID()}.${type.ext}`;
    ctx.files.put("media", key, file.data);
    try {
      db.query("INSERT INTO media_assets (id, storage_key, mime, size_bytes, sha256, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id, key, type.mime, file.data.length, sha256Hex(file.data), res.locals.principal!.id, clock.now());
    } catch (e) {
      ctx.files.remove("media", key);
      throw e;
    }
    ok(res, { id, url: `/api/v1/media/${id}`, mime: type.mime, size_bytes: file.data.length }, 201);
  }));

  // ---- Scan
  const scanLimit = rateLimit({ max: 120, key: (_q, res) => `scan:${res.locals.principal!.id}` });
  r.post("/tickets/scan", scanLimit, wrap((req, res) => {
    const { kode_qr } = parse(z.strictObject({ kode_qr: z.string().min(1).max(256) }), jsonBody(req));
    ok(res, scanTicket(ctx, res.locals.principal!, kode_qr, res.locals.requestId));
  }));

  void AppError; void proofUrl;
  return r;
}
