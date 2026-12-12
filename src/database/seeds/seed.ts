import type { Database } from "bun:sqlite";
import { immediate } from "../../common/db.ts";

export const CATEGORY_IDS = {
  alam: "0f5c3a10-0000-4000-8000-000000000001",
  edukasi: "0f5c3a10-0000-4000-8000-000000000002",
  kuliner: "0f5c3a10-0000-4000-8000-000000000003",
  homestay: "0f5c3a10-0000-4000-8000-000000000004",
};
export const DEMO_PACKAGE_ID = "0f5c3a10-0000-4000-8000-0000000000a1";

/** Idempotent: tidak menimpa data yang sudah ada (mis. hasil edit admin). */
export function seed(db: Database, opts: { demo: boolean }, now = Math.floor(Date.now() / 1000)) {
  immediate(db, () => {
    const cats: [string, string, number][] = [
      [CATEGORY_IDS.alam, "Alam", 1],
      [CATEGORY_IDS.edukasi, "Edukasi/Pertanian", 2],
      [CATEGORY_IDS.kuliner, "Kuliner", 3],
      [CATEGORY_IDS.homestay, "Homestay", 4],
    ];
    for (const [id, nama, urutan] of cats) {
      db.query("INSERT INTO categories (id, nama, urutan) VALUES (?,?,?) ON CONFLICT DO NOTHING").run(id, nama, urutan);
    }
    if (!opts.demo) return;
    if (db.query("SELECT 1 FROM packages WHERE id = ?").get(DEMO_PACKAGE_ID)) return;
    db.query(
      `INSERT INTO packages (id, category_id, nama, ringkasan, deskripsi, pricing_model, durasi_jam, durasi_label, menginap, jam_mulai,
         kuota_harian, is_aktif, is_recommended, display_order, version, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,0,'08:00',30,1,1,1,1,?,?)`,
    ).run(DEMO_PACKAGE_ID, CATEGORY_IDS.edukasi, "Paket Agrowisata", "Menjelajah pertanian Desa Purwabakti.",
      "[DEMO] Contoh deskripsi; konten final disediakan pengelola.", "dewasa_anak", 4, "4 jam", now, now);
    db.query("INSERT INTO package_prices (id, package_id, tipe_peserta, harga, keterangan) VALUES (?,?,?,?,?)")
      .run("0f5c3a10-0000-4000-8000-0000000000b1", DEMO_PACKAGE_ID, "dewasa", 150000, "Dewasa");
    db.query("INSERT INTO package_prices (id, package_id, tipe_peserta, harga, keterangan) VALUES (?,?,?,?,?)")
      .run("0f5c3a10-0000-4000-8000-0000000000b2", DEMO_PACKAGE_ID, "anak", 100000, "Usia 3–12 tahun");
    db.query("INSERT INTO package_facilities (id, package_id, nama, urutan) VALUES (?,?,?,?)")
      .run("0f5c3a10-0000-4000-8000-0000000000c1", DEMO_PACKAGE_ID, "Pemandu", 1);
    db.query("INSERT INTO package_itineraries (id, package_id, hari_ke, jam_mulai, jam_selesai, kegiatan, urutan) VALUES (?,?,?,?,?,?,?)")
      .run("0f5c3a10-0000-4000-8000-0000000000d1", DEMO_PACKAGE_ID, 1, "08:00", "09:00", "Titik temu dan pengarahan", 1);
  });
}
