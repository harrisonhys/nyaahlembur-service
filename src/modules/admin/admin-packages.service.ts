import { z } from "zod";
import { audit, immediate } from "../../common/db.ts";
import { AppError, notFound, validation } from "../../common/errors/app-error.ts";
import { jakartaDate } from "../../common/clock/jakarta.ts";
import { timeSchema, uuidSchema } from "../../common/validation/index.ts";
import type { Ctx } from "../../context.ts";

const MAX_PRICE = 100_000_000;

const meetingPoint = z.strictObject({
  nama: z.string().trim().max(200).nullable().optional(),
  alamat: z.string().trim().max(500).nullable().optional(),
  keterangan: z.string().trim().max(1000).nullable().optional(),
});

const packageBase = {
  category_id: uuidSchema,
  nama: z.string().trim().min(2).max(150),
  ringkasan: z.string().trim().min(1).max(500),
  deskripsi: z.string().trim().min(1).max(5000),
  pricing_model: z.enum(["dewasa_anak", "umum"]),
  durasi_jam: z.number().positive().max(24 * 30).nullable().optional(),
  durasi_label: z.string().trim().min(1).max(50),
  menginap: z.boolean().default(false),
  jam_mulai: timeSchema,
  kuota_harian: z.number().int().min(1).max(100_000),
  is_aktif: z.boolean().default(true),
  is_recommended: z.boolean().default(false),
  display_order: z.number().int().default(0),
  prices: z.array(z.strictObject({
    tipe_peserta: z.enum(["dewasa", "anak", "umum"]),
    harga: z.number().int("Harga harus bilangan bulat.").min(0).max(MAX_PRICE),
    keterangan: z.string().trim().max(200).nullable().optional(),
  })).min(1).max(3),
  facilities: z.array(z.strictObject({ nama: z.string().trim().min(1).max(200), urutan: z.number().int().min(0) })).max(50).default([]),
  itineraries: z.array(z.strictObject({
    hari_ke: z.number().int().min(1).max(30).default(1),
    jam_mulai: timeSchema,
    jam_selesai: timeSchema,
    kegiatan: z.string().trim().min(1).max(500),
    urutan: z.number().int().min(0),
  })).max(100).default([]),
  image_ids: z.array(uuidSchema).max(20).default([]),
  meeting_point: meetingPoint.nullable().optional(),
};

export const createPackageSchema = z.strictObject(packageBase);
export const updatePackageSchema = z.strictObject({ ...packageBase, version: z.number().int().min(1) });
export const statusSchema = z.strictObject({ is_aktif: z.boolean(), version: z.number().int().min(1) });
export const meetingPointSchema = z.strictObject({
  nama: z.string().trim().max(200).nullable(),
  alamat: z.string().trim().max(500).nullable(),
  keterangan: z.string().trim().max(1000).nullable(),
  version: z.number().int().min(1),
});

type PackageInput = z.infer<typeof createPackageSchema>;

function semantic(i: PackageInput) {
  const bad = (field: string, reason: string) => { throw validation([{ field, reason }]); };
  const types = i.prices.map((p) => p.tipe_peserta).sort().join(",");
  if (i.pricing_model === "umum" && types !== "umum") bad("prices", "Model umum hanya menerima satu harga bertipe umum.");
  if (i.pricing_model === "dewasa_anak" && types !== "anak,dewasa") bad("prices", "Model dewasa_anak wajib berisi harga dewasa dan anak.");
  if (!i.menginap && (i.durasi_jam == null)) bad("durasi_jam", "durasi_jam wajib untuk paket non-menginap.");
  if (new Set(i.facilities.map((f) => f.urutan)).size !== i.facilities.length) bad("facilities", "Urutan fasilitas harus unik.");
  if (new Set(i.itineraries.map((f) => f.urutan)).size !== i.itineraries.length) bad("itineraries", "Urutan itinerary harus unik.");
  if (new Set(i.image_ids).size !== i.image_ids.length) bad("image_ids", "image_ids tidak boleh duplikat.");
}

function snapshot(ctx: Ctx, id: string) {
  return ctx.db.query<Record<string, unknown>, [string]>(
    "SELECT id, nama, category_id, is_aktif, is_recommended, kuota_harian, pricing_model, display_order, version FROM packages WHERE id = ?",
  ).get(id) ?? null;
}

function replaceChildren(ctx: Ctx, id: string, i: PackageInput) {
  const { db } = ctx;
  for (const t of ["package_prices", "package_facilities", "package_itineraries", "package_images"]) {
    db.query(`DELETE FROM ${t} WHERE package_id = ?`).run(id);
  }
  for (const p of i.prices) {
    db.query("INSERT INTO package_prices (id, package_id, tipe_peserta, harga, keterangan) VALUES (?,?,?,?,?)")
      .run(crypto.randomUUID(), id, p.tipe_peserta, p.harga, p.keterangan ?? null);
  }
  for (const f of i.facilities) {
    db.query("INSERT INTO package_facilities (id, package_id, nama, urutan) VALUES (?,?,?,?)").run(crypto.randomUUID(), id, f.nama, f.urutan);
  }
  for (const t of i.itineraries) {
    db.query("INSERT INTO package_itineraries (id, package_id, hari_ke, jam_mulai, jam_selesai, kegiatan, urutan) VALUES (?,?,?,?,?,?,?)")
      .run(crypto.randomUUID(), id, t.hari_ke, t.jam_mulai, t.jam_selesai, t.kegiatan, t.urutan);
  }
  i.image_ids.forEach((m, idx) => {
    if (!db.query("SELECT 1 FROM media_assets WHERE id = ?").get(m)) throw validation([{ field: "image_ids", reason: `Media ${m} tidak ditemukan.` }]);
    db.query("INSERT INTO package_images (package_id, media_id, urutan) VALUES (?,?,?)").run(id, m, idx + 1);
  });
}

function setMeetingPoint(ctx: Ctx, id: string, mp: z.infer<typeof meetingPoint> | null, now: number) {
  ctx.db.query(
    `INSERT INTO meeting_points (id, package_id, nama, alamat, keterangan, updated_at) VALUES (?,?,?,?,?,?)
     ON CONFLICT (package_id) DO UPDATE SET nama = excluded.nama, alamat = excluded.alamat, keterangan = excluded.keterangan, updated_at = excluded.updated_at`,
  ).run(crypto.randomUUID(), id, mp?.nama ?? null, mp?.alamat ?? null, mp?.keterangan ?? null, now);
}

function categoryMustExist(ctx: Ctx, id: string) {
  if (!ctx.db.query("SELECT 1 FROM categories WHERE id = ?").get(id)) throw validation([{ field: "category_id", reason: "Kategori tidak ditemukan." }]);
}

const COLS = `category_id = ?, nama = ?, ringkasan = ?, deskripsi = ?, pricing_model = ?, durasi_jam = ?, durasi_label = ?, menginap = ?,
  jam_mulai = ?, kuota_harian = ?, is_aktif = ?, is_recommended = ?, display_order = ?`;

const colValues = (i: PackageInput) => [
  i.category_id, i.nama, i.ringkasan, i.deskripsi, i.pricing_model, i.durasi_jam ?? null, i.durasi_label, i.menginap ? 1 : 0,
  i.jam_mulai, i.kuota_harian, i.is_aktif ? 1 : 0, i.is_recommended ? 1 : 0, i.display_order,
] as (string | number | null)[];

export function createPackage(ctx: Ctx, admin: { id: string }, input: PackageInput, requestId: string): string {
  semantic(input);
  return immediate(ctx.db, () => {
    const now = ctx.clock.now();
    categoryMustExist(ctx, input.category_id);
    const id = crypto.randomUUID();
    ctx.db.query(
      `INSERT INTO packages (id, category_id, nama, ringkasan, deskripsi, pricing_model, durasi_jam, durasi_label, menginap, jam_mulai,
         kuota_harian, is_aktif, is_recommended, display_order, version, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
    ).run(id, ...colValues(input), now, now);
    replaceChildren(ctx, id, input);
    if (input.meeting_point) setMeetingPoint(ctx, id, input.meeting_point, now);
    audit(ctx.db, { actorId: admin.id, action: "package.create", targetType: "package", targetId: id, after: snapshot(ctx, id), requestId, now });
    return id;
  });
}

/** Kuota tidak boleh di bawah reservasi aktif pada tanggal kunjungan hari ini/mendatang. */
function maxReservedFromToday(ctx: Ctx, packageId: string, now: number) {
  return ctx.db.query<{ n: number | null }, [string, string, number]>(
    `SELECT MAX(s) AS n FROM (SELECT SUM(total_peserta) AS s FROM bookings
       WHERE package_id = ? AND tanggal_kunjungan >= ?
         AND (status IN ('diproses','berhasil','selesai') OR (status = 'menunggu_pembayaran' AND expires_at > ?))
       GROUP BY tanggal_kunjungan)`,
  ).get(packageId, jakartaDate(now), now)?.n ?? 0;
}

function bumpVersion(ctx: Ctx, id: string, version: number, set: string, params: (string | number | null)[], now: number) {
  const r = ctx.db.query(`UPDATE packages SET ${set}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`).run(...params, now, id, version);
  if (!r.changes) {
    if (!ctx.db.query("SELECT 1 FROM packages WHERE id = ?").get(id)) throw notFound("Paket tidak ditemukan.");
    throw new AppError(409, "VERSION_CONFLICT", "Paket telah diubah pihak lain. Muat ulang data.");
  }
}

export function updatePackage(ctx: Ctx, admin: { id: string }, id: string, input: z.infer<typeof updatePackageSchema>, requestId: string) {
  const { version, ...rest } = input;
  semantic(rest);
  immediate(ctx.db, () => {
    const now = ctx.clock.now();
    const before = snapshot(ctx, id);
    if (!before) throw notFound("Paket tidak ditemukan.");
    categoryMustExist(ctx, input.category_id);
    if (before.version !== version) throw new AppError(409, "VERSION_CONFLICT", "Paket telah diubah pihak lain. Muat ulang data.");
    if (input.kuota_harian < maxReservedFromToday(ctx, id, now)) {
      throw new AppError(409, "QUOTA_EXCEEDED", "Kuota baru lebih kecil dari reservasi aktif.");
    }
    bumpVersion(ctx, id, version, COLS, colValues(rest), now);
    replaceChildren(ctx, id, rest);
    if (rest.meeting_point !== undefined) setMeetingPoint(ctx, id, rest.meeting_point, now);
    audit(ctx.db, { actorId: admin.id, action: "package.update", targetType: "package", targetId: id, before, after: snapshot(ctx, id), requestId, now });
  });
}

export function setPackageStatus(ctx: Ctx, admin: { id: string }, id: string, input: z.infer<typeof statusSchema>, requestId: string) {
  immediate(ctx.db, () => {
    const now = ctx.clock.now();
    const before = snapshot(ctx, id);
    if (!before) throw notFound("Paket tidak ditemukan.");
    bumpVersion(ctx, id, input.version, "is_aktif = ?", [input.is_aktif ? 1 : 0], now);
    audit(ctx.db, { actorId: admin.id, action: "package.status", targetType: "package", targetId: id, before, after: snapshot(ctx, id), requestId, now });
  });
}

export function updateMeetingPoint(ctx: Ctx, admin: { id: string }, id: string, input: z.infer<typeof meetingPointSchema>, requestId: string) {
  immediate(ctx.db, () => {
    const now = ctx.clock.now();
    if (!snapshot(ctx, id)) throw notFound("Paket tidak ditemukan.");
    const old = ctx.db.query<Record<string, unknown>, [string]>("SELECT nama, alamat, keterangan FROM meeting_points WHERE package_id = ?").get(id);
    bumpVersion(ctx, id, input.version, "id = id", [], now);
    setMeetingPoint(ctx, id, input, now);
    audit(ctx.db, { actorId: admin.id, action: "package.meeting_point", targetType: "package", targetId: id, before: old, after: { nama: input.nama, alamat: input.alamat, keterangan: input.keterangan }, requestId, now });
  });
}
