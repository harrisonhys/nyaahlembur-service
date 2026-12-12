import { Router } from "express";
import { z } from "zod";
import { AppError, notFound, validation } from "../../common/errors/app-error.ts";
import { addDays, isValidDate, jakartaDate, iso } from "../../common/clock/jakarta.ts";
import { ok, okList, noStore } from "../../common/http/envelope.ts";
import { wrap } from "../../common/http/rate-limit.ts";
import { dateSchema, paginationSchema, parse, uuidSchema } from "../../common/validation/index.ts";
import type { Ctx } from "../../context.ts";
import { reservedCount } from "../availability/availability.service.ts";
import { curatedCards, listCategories, listPackages, packageDetail, toCard } from "./catalog.service.ts";

const cachePublic = (res: import("express").Response) => res.setHeader("Cache-Control", "public, max-age=60");

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  kategori_id: uuidSchema.optional(),
  harga_min: z.coerce.number().int().min(0).optional(),
  harga_max: z.coerce.number().int().min(0).optional(),
  durasi: z.enum(["semua", "hingga_4_jam", "lebih_4_jam", "menginap"]).default("semua"),
  ...paginationSchema,
});

export function catalogRoutes(ctx: Ctx) {
  const r = Router();

  r.get("/categories", wrap((_req, res) => {
    cachePublic(res);
    ok(res, listCategories(ctx.db));
  }));

  r.get("/packages", wrap((req, res) => {
    const q = parse(listQuery, req.query);
    if (q.harga_min !== undefined && q.harga_max !== undefined && q.harga_min > q.harga_max) {
      throw validation([{ field: "harga_min", reason: "harga_min tidak boleh melebihi harga_max." }]);
    }
    cachePublic(res);
    const { rows, total } = listPackages(ctx.db, { ...q, q: q.q || undefined, onlyActive: true }, q.page, q.limit);
    okList(res, rows.map(toCard), { page: q.page, limit: q.limit, total });
  }));

  r.get("/packages/:id", wrap((req, res) => {
    const d = packageDetail(ctx.db, String(req.params.id), { onlyActive: true });
    if (!d) throw notFound("Paket tidak ditemukan.");
    cachePublic(res);
    ok(res, d);
  }));

  r.get("/packages/:id/availability", wrap((req, res) => {
    const { date } = parse(z.object({ date: dateSchema }), req.query);
    if (!isValidDate(date)) throw validation([{ field: "date", reason: "Tanggal kalender tidak valid." }]);
    const pkg = ctx.db.query<{ id: string; kuota_harian: number; is_aktif: number }, [string]>(
      "SELECT id, kuota_harian, is_aktif FROM packages WHERE id = ?",
    ).get(String(req.params.id));
    if (!pkg || pkg.is_aktif !== 1) throw notFound("Paket tidak ditemukan.");
    const now = ctx.clock.now();
    const terpakai = reservedCount(ctx.db, pkg.id, date, now);
    const tersedia = Math.max(0, pkg.kuota_harian - terpakai);
    const leadOk = date >= addDays(jakartaDate(now), ctx.config.MIN_BOOKING_LEAD_DAYS);
    noStore(res);
    ok(res, {
      package_id: pkg.id,
      date,
      kuota_harian: pkg.kuota_harian,
      terpakai,
      tersedia,
      can_book: leadOk && tersedia > 0,
      ...(!leadOk ? { reason: "LEAD_TIME_NOT_MET" } : tersedia === 0 ? { reason: "QUOTA_FULL" } : {}),
      server_time: iso(now),
    });
  }));

  r.get("/media/:id", wrap((req, res) => {
    const m = ctx.db.query<{ storage_key: string; mime: string }, [string]>(
      `SELECT m.storage_key, m.mime FROM media_assets m
       WHERE m.id = ? AND EXISTS (SELECT 1 FROM package_images pi JOIN packages p ON p.id = pi.package_id WHERE pi.media_id = m.id AND p.is_aktif = 1)`,
    ).get(String(req.params.id));
    if (!m) throw notFound("Media tidak ditemukan.");
    const data = ctx.files.read("media", m.storage_key);
    if (!data) throw notFound("Media tidak ditemukan.");
    res.setHeader("Content-Type", m.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    cachePublic(res);
    res.end(data);
  }));
  return r;
}

export function homeRoutes(ctx: Ctx) {
  const r = Router();
  r.get("/", wrap((_req, res) => {
    noStore(res);
    const nama = res.locals.principal!.nama_lengkap?.trim();
    ok(res, {
      sapaan: `Halo, ${nama || "Wisatawan"}`,
      rekomendasi: curatedCards(ctx.db, true),
      categories: listCategories(ctx.db),
      pilihan_untuk_anda: curatedCards(ctx.db, false),
    });
  }));
  return r;
}

export function contactRoutes(ctx: Ctx) {
  const r = Router();
  r.get("/admin", wrap((_req, res) => {
    noStore(res);
    const digits = ctx.config.ADMIN_WHATSAPP.replace(/\D/g, "");
    if (!digits) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Kontak admin belum dikonfigurasi.");
    }
    ok(res, { no_whatsapp: `+${digits}`, whatsapp_url: `https://wa.me/${digits}` });
  }));
  return r;
}
