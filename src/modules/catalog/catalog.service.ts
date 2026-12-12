import type { Database } from "bun:sqlite";
import { escapeLike } from "../../common/validation/index.ts";
import { isoOrNull } from "../../common/clock/jakarta.ts";

export const mediaUrl = (id: string) => `/api/v1/media/${id}`;

export interface PackageFilter {
  q?: string;
  kategori_id?: string;
  harga_min?: number;
  harga_max?: number;
  durasi?: "semua" | "hingga_4_jam" | "lebih_4_jam" | "menginap";
  is_aktif?: 0 | 1;
  onlyActive: boolean;
}

const MIN_PRICE = "(SELECT MIN(harga) FROM package_prices WHERE package_id = p.id)";

function where(f: PackageFilter) {
  const c: string[] = [];
  const params: (string | number)[] = [];
  if (f.onlyActive) c.push("p.is_aktif = 1");
  else if (f.is_aktif !== undefined) { c.push("p.is_aktif = ?"); params.push(f.is_aktif); }
  if (f.q) { c.push("p.nama LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(f.q)}%`); }
  if (f.kategori_id) { c.push("p.category_id = ?"); params.push(f.kategori_id); }
  if (f.harga_min !== undefined) { c.push(`${MIN_PRICE} >= ?`); params.push(f.harga_min); }
  if (f.harga_max !== undefined) { c.push(`${MIN_PRICE} <= ?`); params.push(f.harga_max); }
  if (f.durasi === "hingga_4_jam") c.push("p.menginap = 0 AND p.durasi_jam <= 4");
  if (f.durasi === "lebih_4_jam") c.push("p.menginap = 0 AND p.durasi_jam > 4");
  if (f.durasi === "menginap") c.push("p.menginap = 1");
  return { sql: c.length ? `WHERE ${c.join(" AND ")}` : "", params };
}

interface CardRow {
  id: string; nama: string; category_id: string; category_nama: string; ringkasan: string;
  durasi_jam: number | null; durasi_label: string; menginap: number; harga_mulai: number | null; cover: string | null;
  is_aktif: number; is_recommended: number; display_order: number;
}

const CARD_SQL = `SELECT p.id, p.nama, p.category_id, c.nama AS category_nama, p.ringkasan, p.durasi_jam, p.durasi_label, p.menginap,
  p.is_aktif, p.is_recommended, p.display_order, ${MIN_PRICE} AS harga_mulai,
  (SELECT media_id FROM package_images WHERE package_id = p.id ORDER BY urutan LIMIT 1) AS cover
  FROM packages p JOIN categories c ON c.id = p.category_id`;

export function toCard(r: CardRow) {
  return {
    id: r.id,
    nama: r.nama,
    category: { id: r.category_id, nama: r.category_nama },
    ringkasan: r.ringkasan,
    durasi_jam: r.durasi_jam,
    durasi_label: r.durasi_label,
    menginap: r.menginap === 1,
    harga_mulai: r.harga_mulai,
    currency: "IDR",
    cover_url: r.cover ? mediaUrl(r.cover) : null,
    rating_rata: null,
  };
}

export function listPackages(db: Database, f: PackageFilter, page: number, limit: number) {
  const w = where(f);
  const total = db.query<{ n: number }, (string | number)[]>(`SELECT COUNT(*) AS n FROM packages p ${w.sql}`).get(...w.params)!.n;
  const rows = db
    .query<CardRow, (string | number)[]>(`${CARD_SQL} ${w.sql} ORDER BY p.display_order, p.nama, p.id LIMIT ? OFFSET ?`)
    .all(...w.params, limit, (page - 1) * limit);
  return { rows, total };
}

export function curatedCards(db: Database, recommendedOnly: boolean) {
  return db
    .query<CardRow, []>(
      `${CARD_SQL} WHERE p.is_aktif = 1 ${recommendedOnly ? "AND p.is_recommended = 1" : ""} ORDER BY p.display_order, p.nama, p.id LIMIT 10`,
    )
    .all()
    .map(toCard);
}

export function listCategories(db: Database) {
  return db.query<{ id: string; nama: string; urutan: number }, []>("SELECT id, nama, urutan FROM categories ORDER BY urutan, id").all();
}

export function packageDetail(db: Database, id: string, opts: { onlyActive: boolean; admin?: boolean }) {
  const row = db.query<CardRow & Record<string, any>, [string]>(`${CARD_SQL.replace("p.id, p.nama", "p.id, p.deskripsi, p.pricing_model, p.jam_mulai, p.kuota_harian, p.version, p.created_at, p.updated_at, p.nama")} WHERE p.id = ?`).get(id);
  if (!row || (opts.onlyActive && row.is_aktif !== 1)) return null;
  const prices = db.query<{ tipe_peserta: string; harga: number; keterangan: string | null }, [string]>(
    "SELECT tipe_peserta, harga, keterangan FROM package_prices WHERE package_id = ? ORDER BY CASE tipe_peserta WHEN 'dewasa' THEN 1 WHEN 'anak' THEN 2 ELSE 3 END",
  ).all(id);
  const facilities = db.query<{ nama: string; urutan: number }, [string]>(
    "SELECT nama, urutan FROM package_facilities WHERE package_id = ? ORDER BY urutan",
  ).all(id);
  const itineraries = db.query<{ hari_ke: number; jam_mulai: string; jam_selesai: string; kegiatan: string; urutan: number }, [string]>(
    "SELECT hari_ke, jam_mulai, jam_selesai, kegiatan, urutan FROM package_itineraries WHERE package_id = ? ORDER BY urutan",
  ).all(id);
  const images = db.query<{ media_id: string; urutan: number }, [string]>(
    "SELECT media_id, urutan FROM package_images WHERE package_id = ? ORDER BY urutan",
  ).all(id).map((i) => ({ id: i.media_id, url: mediaUrl(i.media_id), urutan: i.urutan }));
  const mp = db.query<{ nama: string | null; alamat: string | null; keterangan: string | null; updated_at: number }, [string]>(
    "SELECT nama, alamat, keterangan, updated_at FROM meeting_points WHERE package_id = ?",
  ).get(id);
  const meeting_point = mp && (mp.nama || mp.alamat || mp.keterangan)
    ? { nama: mp.nama, alamat: mp.alamat, keterangan: mp.keterangan, updated_at: isoOrNull(mp.updated_at) }
    : null;
  return {
    ...toCard(row),
    deskripsi: row.deskripsi,
    pricing_model: row.pricing_model,
    prices,
    facilities,
    itineraries,
    images,
    jam_mulai: row.jam_mulai,
    kuota_harian: row.kuota_harian,
    meeting_point,
    version: row.version,
    ...(opts.admin
      ? { is_aktif: row.is_aktif === 1, is_recommended: row.is_recommended === 1, display_order: row.display_order, created_at: isoOrNull(row.created_at), updated_at: isoOrNull(row.updated_at) }
      : {}),
  };
}
