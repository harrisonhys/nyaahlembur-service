import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { CATEGORY_IDS, DEMO_PACKAGE_ID, JPG, PNG, makeEnv } from "../helpers.ts";

const env = makeEnv();
const { api, db } = env;
afterAll(env.cleanup);

beforeAll(async () => {
  env.addUser("u1");
  await env.makeAdmin("adm");
});

describe("profil", () => {
  test("GET/PUT /users/me, normalisasi WhatsApp, profile_complete", async () => {
    const g = await api("u1").get("/users/me").expect(200);
    expect(g.body.data.profile_complete).toBe(false);
    expect(g.body.data.nama_lengkap).toBe("Tester");
    expect(g.body.data.email).toBe("u1@example.com");
    for (const [input, want] of [["081234567890", "+6281234567890"], ["6281234567890", "+6281234567890"], ["+62 812-3456-7890", "+6281234567890"]]) {
      const r = await api("u1").put("/users/me").send({ nama_lengkap: "  Ajeng  ", no_whatsapp: input }).expect(200);
      expect(r.body.data.no_whatsapp).toBe(want);
      expect(r.body.data.nama_lengkap).toBe("Ajeng");
      expect(r.body.data.profile_complete).toBe(true);
    }
  });
  test("validasi dan field terlarang", async () => {
    await api("u1").put("/users/me").send({ nama_lengkap: "A", no_whatsapp: "081234567890" }).expect(400);
    await api("u1").put("/users/me").send({ nama_lengkap: "Ajeng", no_whatsapp: "12345" }).expect(400);
    const r = await api("u1").put("/users/me").send({ nama_lengkap: "Ajeng", no_whatsapp: "081234567890", role: "admin" }).expect(400);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
    expect(db.query("SELECT role FROM app_users WHERE nama_lengkap = 'Ajeng'").get()).toEqual({ role: "wisatawan" });
  });
  test("IT-06 login ulang tidak menimpa nama", async () => {
    await api("u1").put("/users/me").send({ nama_lengkap: "Pilihan Saya", no_whatsapp: "081234567890" }).expect(200);
    const g = await api("u1").get("/users/me").expect(200);
    expect(g.body.data.nama_lengkap).toBe("Pilihan Saya");
  });
});

describe("katalog publik", () => {
  test("kategori berurutan", async () => {
    const r = await api().get("/categories").expect(200);
    expect(r.body.data.map((c: any) => c.nama)).toEqual(["Alam", "Edukasi/Pertanian", "Kuliner", "Homestay"]);
    expect(r.headers["cache-control"]).toContain("max-age=60");
  });
  test("IT-08 filter dan pagination", async () => {
    const all = await api().get("/packages").expect(200);
    expect(all.body.meta).toEqual({ page: 1, limit: 20, total: 1, total_pages: 1 });
    const c = all.body.data[0];
    expect(c.harga_mulai).toBe(100000);
    expect(c.rating_rata).toBeNull();
    expect(c.cover_url).toBeNull();
    const q = (s: string) => api().get(`/packages?${s}`).expect(200).then((r) => r.body.meta.total);
    expect(await q("q=agro")).toBe(1);
    expect(await q("q=AGRO")).toBe(1);
    expect(await q("q=%25")).toBe(0); // % literal
    expect(await q(`kategori_id=${CATEGORY_IDS.edukasi}`)).toBe(1);
    expect(await q(`kategori_id=${CATEGORY_IDS.alam}`)).toBe(0);
    expect(await q("harga_min=100000&harga_max=100000")).toBe(1);
    expect(await q("harga_min=100001")).toBe(0);
    expect(await q("durasi=hingga_4_jam")).toBe(1);
    expect(await q("durasi=lebih_4_jam")).toBe(0);
    expect(await q("durasi=menginap")).toBe(0);
    await api().get("/packages?harga_min=5&harga_max=1").expect(400);
    await api().get("/packages?limit=101").expect(400);
  });
  test("detail paket", async () => {
    const r = await api().get(`/packages/${DEMO_PACKAGE_ID}`).expect(200);
    expect(r.body.data.prices).toEqual([
      { tipe_peserta: "dewasa", harga: 150000, keterangan: "Dewasa" },
      { tipe_peserta: "anak", harga: 100000, keterangan: "Usia 3–12 tahun" },
    ]);
    expect(r.body.data.meeting_point).toBeNull();
    expect(r.body.data.kuota_harian).toBe(30);
    await api().get("/packages/not-a-uuid").expect(404);
  });
  test("availability", async () => {
    const r = await api().get(`/packages/${DEMO_PACKAGE_ID}/availability?date=2026-12-05`).expect(200);
    expect(r.body.data).toMatchObject({ kuota_harian: 30, terpakai: 0, tersedia: 30, can_book: true });
    const lead = await api().get(`/packages/${DEMO_PACKAGE_ID}/availability?date=2026-11-28`).expect(200);
    expect(lead.body.data).toMatchObject({ can_book: false, reason: "LEAD_TIME_NOT_MET" });
    await api().get(`/packages/${DEMO_PACKAGE_ID}/availability?date=2026-02-30`).expect(400);
    await api().get(`/packages/${DEMO_PACKAGE_ID}/availability`).expect(400);
  });
  test("home dan kontak admin butuh login", async () => {
    await api().get("/home").expect(401);
    const h = await api("u1").get("/home").expect(200);
    expect(h.body.data.sapaan).toBe("Halo, Pilihan Saya");
    expect(h.body.data.rekomendasi).toHaveLength(1);
    expect(h.body.data.categories).toHaveLength(4);
    const c = await api("u1").get("/contact/admin").expect(200);
    expect(c.body.data).toEqual({ no_whatsapp: "+6281200000000", whatsapp_url: "https://wa.me/6281200000000" });
  });
});

describe("paket admin & media", () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    category_id: CATEGORY_IDS.alam, nama: "Trekking Curug", ringkasan: "Jalan kaki ke curug.", deskripsi: "Deskripsi",
    pricing_model: "umum", durasi_jam: 6, durasi_label: "6 jam", menginap: false, jam_mulai: "07:30", kuota_harian: 10,
    prices: [{ tipe_peserta: "umum", harga: 75000 }], facilities: [{ nama: "Pemandu", urutan: 1 }], itineraries: [], image_ids: [], ...over,
  });
  let id = "";
  let version = 1;

  test("IT-29 wisatawan tidak bisa memakai route admin", async () => {
    await api("u1").post("/admin/packages").send(payload()).expect(403);
    await api("u1").get("/admin/bookings").set("X-Role", "admin").expect(403);
    await api().get("/admin/packages").expect(401);
  });
  test("create, validasi model harga", async () => {
    await api("adm").post("/admin/packages").send(payload({ prices: [{ tipe_peserta: "dewasa", harga: 1 }] })).expect(400);
    await api("adm").post("/admin/packages").send(payload({ prices: [{ tipe_peserta: "umum", harga: 1.5 }] })).expect(400);
    await api("adm").post("/admin/packages").send(payload({ durasi_jam: null })).expect(400);
    await api("adm").post("/admin/packages").send(payload({ unknown: 1 })).expect(400);
    const r = await api("adm").post("/admin/packages").send(payload()).expect(201);
    id = r.body.data.id;
    version = r.body.data.version;
    expect((await api().get("/packages").expect(200)).body.meta.total).toBe(2);
    expect(db.query("SELECT COUNT(*) c FROM audit_logs WHERE action = 'package.create'").get()).toEqual({ c: 1 });
  });
  test("IT-35 version conflict", async () => {
    const ok = await api("adm").put(`/admin/packages/${id}`).send({ ...payload({ nama: "Trekking v2" }), version }).expect(200);
    expect(ok.body.data.version).toBe(version + 1);
    const stale = await api("adm").put(`/admin/packages/${id}`).send({ ...payload({ nama: "Trekking v3" }), version }).expect(409);
    expect(stale.body.error.code).toBe("VERSION_CONFLICT");
    version = ok.body.data.version;
  });
  test("meeting point & status", async () => {
    const mp = await api("adm").put(`/admin/packages/${id}/meeting-point`).send({ nama: "Gerbang Desa", alamat: "Jl. Desa", keterangan: null, version }).expect(200);
    expect(mp.body.data.meeting_point.nama).toBe("Gerbang Desa");
    version = mp.body.data.version;
    const off = await api("adm").patch(`/admin/packages/${id}/status`).send({ is_aktif: false, version }).expect(200);
    expect(off.body.data.is_aktif).toBe(false);
    await api().get(`/packages/${id}`).expect(404);
    expect((await api("adm").get(`/admin/packages/${id}`).expect(200)).body.data.is_aktif).toBe(false);
  });
  test("media: upload admin, publik hanya bila dipakai paket aktif", async () => {
    await api("u1").post("/admin/media").attach("file", PNG, { filename: "a.png", contentType: "image/png" }).expect(403);
    await api("adm").post("/admin/media").attach("file", Buffer.from("MZ not image"), { filename: "a.png", contentType: "image/png" }).expect(415);
    await api("adm").post("/admin/media").attach("file", JPG, { filename: "a.png", contentType: "image/png" }).expect(415);
    const m = await api("adm").post("/admin/media").attach("file", PNG, { filename: "foto.png", contentType: "image/png" }).expect(201);
    const mid = m.body.data.id;
    await api().get(`/media/${mid}`).expect(404); // belum dipakai
    const d = (await api("adm").get(`/admin/packages/${DEMO_PACKAGE_ID}`)).body.data;
    const put = await api("adm").put(`/admin/packages/${DEMO_PACKAGE_ID}`).send({
      category_id: CATEGORY_IDS.edukasi, nama: d.nama, ringkasan: d.ringkasan, deskripsi: d.deskripsi, pricing_model: d.pricing_model,
      durasi_jam: 4, durasi_label: "4 jam", menginap: false, jam_mulai: "08:00", kuota_harian: 30,
      prices: d.prices, facilities: d.facilities, itineraries: d.itineraries, image_ids: [mid], version: d.version,
    }).expect(200);
    expect(put.body.data.cover_url).toBe(`/api/v1/media/${mid}`);
    const img = await api().get(`/media/${mid}`).expect(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["x-content-type-options"]).toBe("nosniff");
  });
});
