import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { DEMO_PACKAGE_ID, JPG, PDF, PNG, T0, VISIT, makeEnv } from "../helpers.ts";

let env: ReturnType<typeof makeEnv>;
beforeEach(() => { env = makeEnv(); });
afterEach(() => env.cleanup());

const count = (table: string) => (env.db.query(`SELECT COUNT(*) c FROM ${table}`).get() as { c: number }).c;

describe("pembuatan booking", () => {
  test("IT-10 total 400000, satu booking/detail, dua baris peserta", async () => {
    env.addUser("a");
    await env.completeProfile("a");
    const r = await env.book("a").then((x) => x);
    expect(r.status).toBe(201);
    const d = r.body.data;
    expect(d).toMatchObject({ kode_pesanan: "NL-20261128-0001", status: "menunggu_pembayaran", total: 400000, subtotal_peserta: 400000, biaya_layanan: 0, total_peserta: 3, currency: "IDR", version: 1 });
    expect(d.peserta).toEqual([
      { tipe_peserta: "dewasa", jumlah: 2, harga_satuan: 150000, subtotal: 300000 },
      { tipe_peserta: "anak", jumlah: 1, harga_satuan: 100000, subtotal: 100000 },
    ]);
    expect(d.expires_at).toBe("2026-11-28T00:30:00.000Z");
    expect(d.server_time).toBe("2026-11-28T00:00:00.000Z");
    expect(count("bookings")).toBe(1);
    expect(count("booking_details")).toBe(1);
    expect(count("booking_participants")).toBe(2);
    expect(count("booking_events")).toBe(1);
  });

  test("kode pesanan berurutan", async () => {
    env.addUser("a"); await env.completeProfile("a");
    await env.book("a").expect(201);
    const r2 = await env.book("a");
    expect(r2.body.data.kode_pesanan).toBe("NL-20261128-0002");
  });

  test("IT-07 profil belum lengkap", async () => {
    env.addUser("a");
    const r = await env.book("a");
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("PROFILE_INCOMPLETE");
    expect(count("bookings")).toBe(0);
  });

  test("IT-11 harga/total client diabaikan, user_id/status ditolak", async () => {
    env.addUser("a"); await env.completeProfile("a");
    const r = await env.book("a", { total: 1, harga: 1, subtotal: 1, peserta: [{ tipe_peserta: "dewasa", jumlah: 2, harga_satuan: 1, subtotal: 2 }] });
    expect(r.status).toBe(201);
    expect(r.body.data.total).toBe(300000);
    expect((await env.book("a", { user_id: "x" })).status).toBe(400);
    expect((await env.book("a", { status: "berhasil" })).status).toBe(400);
  });

  test("IT-12 input peserta tidak valid, tanpa booking parsial", async () => {
    env.addUser("a"); await env.completeProfile("a");
    const bad: unknown[] = [
      [{ tipe_peserta: "dewasa", jumlah: 0 }],
      [{ tipe_peserta: "dewasa", jumlah: -1 }],
      [{ tipe_peserta: "dewasa", jumlah: 1.5 }],
      [{ tipe_peserta: "dewasa", jumlah: 1 }, { tipe_peserta: "dewasa", jumlah: 1 }],
      [{ tipe_peserta: "umum", jumlah: 1 }],
      [{ tipe_peserta: "dewasa", jumlah: 1 }, { tipe_peserta: "umum", jumlah: 0 }],
      [],
      [{ tipe_peserta: "dewasa", jumlah: 1001 }],
    ];
    for (const peserta of bad) {
      const r = await env.book("a", { peserta });
      expect(r.status).toBe(400);
    }
    expect(count("bookings")).toBe(0);
    expect(count("booking_counters")).toBe(0);
    // entri nol dibuang
    const ok = await env.book("a", { peserta: [{ tipe_peserta: "dewasa", jumlah: 1 }, { tipe_peserta: "anak", jumlah: 0 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.data.peserta).toHaveLength(1);
  });

  test("IT-13 H+1 mengikuti tanggal Jakarta di sekitar pergantian hari UTC", async () => {
    env.addUser("a"); await env.completeProfile("a");
    // 28 Nov 17:30Z = 29 Nov 00:30 WIB → minimum 30 Nov
    env.clock.t = Date.UTC(2026, 10, 28, 17, 30) / 1000;
    expect((await env.book("a", { tanggal_kunjungan: "2026-11-29" })).status).toBe(400);
    expect((await env.book("a", { tanggal_kunjungan: "2026-11-30" })).status).toBe(201);
    // 28 Nov 16:59Z = 28 Nov 23:59 WIB → minimum 29 Nov
    env.clock.t = Date.UTC(2026, 10, 28, 16, 59) / 1000;
    expect((await env.book("a", { tanggal_kunjungan: "2026-11-28" })).status).toBe(400);
    expect((await env.book("a", { tanggal_kunjungan: "2026-11-29" })).status).toBe(201);
    expect((await env.book("a", { tanggal_kunjungan: "2026-02-30" })).status).toBe(400);
  });

  test("IT-14 kursi terakhir diperebutkan paralel", async () => {
    env.db.query("UPDATE packages SET kuota_harian = 3").run();
    for (const t of ["a", "b"]) { env.addUser(t); await env.completeProfile(t); }
    const [x, y] = await Promise.all([env.book("a"), env.book("b")]);
    const statuses = [x.status, y.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = x.status === 409 ? x : y;
    expect(loser.body.error.code).toBe("QUOTA_EXCEEDED");
    expect(count("bookings")).toBe(1);
    const av = await env.api().get(`/packages/${DEMO_PACKAGE_ID}/availability?date=${VISIT}`);
    expect(av.body.data).toMatchObject({ terpakai: 3, tersedia: 0, can_book: false });
  });

  test("pending kedaluwarsa melepas kuota", async () => {
    env.db.query("UPDATE packages SET kuota_harian = 3").run();
    for (const t of ["a", "b"]) { env.addUser(t); await env.completeProfile(t); }
    await env.book("a").expect(201);
    env.clock.t = T0 + 31 * 60;
    const av = await env.api().get(`/packages/${DEMO_PACKAGE_ID}/availability?date=${VISIT}`);
    expect(av.body.data.terpakai).toBe(0); // walau scheduler belum jalan
    const r = await env.book("b");
    expect(r.status).toBe(201);
    const first = env.db.query("SELECT status FROM bookings WHERE kode_pesanan = 'NL-20261128-0001'").get();
    expect(first).toEqual({ status: "kedaluwarsa" });
    expect(count("booking_events")).toBe(3); // created, expired, created
  });

  test("IT-15 rollback penuh bila insert gagal", async () => {
    env.addUser("a"); await env.completeProfile("a");
    env.db.exec("CREATE TRIGGER boom BEFORE INSERT ON booking_participants BEGIN SELECT RAISE(ABORT, 'boom'); END");
    const r = await env.book("a", {}, "key-12345678");
    expect(r.status).toBe(500);
    for (const t of ["bookings", "booking_details", "booking_participants", "booking_events", "booking_counters", "idempotency_keys"]) {
      expect(count(t)).toBe(0);
    }
  });

  test("IT-16 idempotency", async () => {
    env.addUser("a"); await env.completeProfile("a");
    const k = "idem-key-0001";
    const first = await env.book("a", {}, k);
    expect(first.status).toBe(201);
    const again = await env.book("a", { no_whatsapp: "+6281234567890" }, k); // payload ekuivalen setelah normalisasi
    expect(again.status).toBe(200);
    expect(again.headers["idempotency-replayed"]).toBe("true");
    expect(again.body.data.id).toBe(first.body.data.id);
    expect(count("bookings")).toBe(1);
    const diff = await env.book("a", { peserta: [{ tipe_peserta: "dewasa", jumlah: 1 }] }, k);
    expect(diff.status).toBe(409);
    expect(diff.body.error.code).toBe("IDEMPOTENCY_CONFLICT");
    expect((await env.book("a", {}, "short")).status).toBe(400);
    // replay setelah expired mengembalikan booking yang sama sebagai expired
    env.clock.t = T0 + 3600;
    const late = await env.book("a", {}, k);
    expect(late.status).toBe(200);
    expect(late.body.data.status).toBe("kedaluwarsa");
    expect(count("bookings")).toBe(1);
  });

  test("IT-17 snapshot tidak berubah saat paket berubah", async () => {
    const b = await env.newBooking("a");
    env.db.query("UPDATE package_prices SET harga = 999999").run();
    env.db.query("UPDATE packages SET nama = 'Nama Baru', jam_mulai = '10:00', durasi_label = '9 jam'").run();
    const d = (await env.api("a").get(`/bookings/${b.id}`).expect(200)).body.data;
    expect(d).toMatchObject({ nama_paket: "Paket Agrowisata", waktu_mulai: "08:00", durasi_label: "4 jam", total: 400000 });
    const pay = (await env.api("a").get(`/bookings/${b.id}/payment`).expect(200)).body.data;
    expect(pay).toMatchObject({ bank: "Bank Contoh", nomor_rekening: "0012345678", atas_nama: "Pengelola Contoh", remaining_seconds: 1800, remaining_uploads: 3, can_upload_proof: true });
  });

  test("IT-09 paket nonaktif: publik 404, booking lama terbaca; booking baru 404", async () => {
    const b = await env.newBooking("a");
    env.db.query("UPDATE packages SET is_aktif = 0").run();
    await env.api().get(`/packages/${DEMO_PACKAGE_ID}`).expect(404);
    expect((await env.api("a").get(`/bookings/${b.id}`).expect(200)).body.data.nama_paket).toBe("Paket Agrowisata");
    expect((await env.book("a")).status).toBe(404);
  });

  test("IT-05 dua pengguna dengan email sama punya data terpisah; IT-28 akses lintas pengguna 404", async () => {
    env.addUser("a", "A", "sama@example.com");
    env.addUser("b", "B", "sama@example.com");
    const ba = await env.newBooking("a");
    await env.completeProfile("b");
    expect((await env.api("b").get("/bookings").expect(200)).body.meta.total).toBe(0);
    for (const p of [`/bookings/${ba.id}`, `/bookings/${ba.id}/payment`, `/bookings/${ba.id}/ticket`, `/bookings/${ba.id}/payments/${crypto.randomUUID()}/proof`]) {
      expect((await env.api("b").get(p)).status).toBe(404);
    }
    expect((await env.upload("b", ba.id)).status).toBe(404);
    expect(count("payments")).toBe(0);
  });

  test("daftar dengan tab", async () => {
    env.addUser("a"); await env.completeProfile("a");
    const b1 = (await env.book("a")).body.data;
    await env.book("a").expect(201);
    await env.upload("a", b1.id).expect(201);
    const tab = async (t: string) => (await env.api("a").get(`/bookings?tab=${t}`).expect(200)).body.meta.total;
    expect(await tab("semua")).toBe(2);
    expect(await tab("diproses")).toBe(1);
    expect(await tab("menunggu_pembayaran")).toBe(1);
    expect(await tab("selesai")).toBe(0);
    env.clock.t = T0 + 3600;
    expect(await tab("menunggu_pembayaran")).toBe(0);
    expect(await tab("semua")).toBe(2);
    await env.api("a").get("/bookings?tab=xx").expect(400);
  });
});

describe("unggah bukti", () => {
  test("IT-18 upload valid", async () => {
    const b = await env.newBooking("a");
    const r = await env.upload("a", b.id);
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ status_pembayaran: "menunggu_verifikasi", status_pesanan: "diproses", expires_at: null, jumlah_unggah: 1 });
    expect(r.body.data.proof_url).toBe(`/api/v1/bookings/${b.id}/payments/${r.body.data.payment_id}/proof`);
    const row = env.db.query("SELECT status, expires_at, jumlah_unggah FROM bookings").get();
    expect(row).toEqual({ status: "diproses", expires_at: null, jumlah_unggah: 1 });
    // pemilik dapat mengunduh
    const dl = await env.api("a").get(r.body.data.proof_url.replace("/api/v1", "")).expect(200);
    expect(dl.headers["content-disposition"]).toContain("attachment");
    expect(dl.headers["x-content-type-options"]).toBe("nosniff");
    expect(dl.headers["cache-control"]).toBe("no-store");
    expect(Buffer.from(dl.body).equals(PNG)).toBe(true);
    // PDF & JPEG juga diterima pada percobaan lain: lihat bawah
  });

  test("IT-19 terlambat ditolak, berkas tidak direferensikan", async () => {
    const b = await env.newBooking("a");
    env.clock.t = T0 + 1800; // tepat deadline
    const r = await env.upload("a", b.id);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("BOOKING_EXPIRED");
    expect(count("payments")).toBe(0);
    expect(env.files.list("proof")).toHaveLength(0);
    expect(env.db.query("SELECT status FROM bookings").get()).toEqual({ status: "kedaluwarsa" });
  });

  test("IT-20 oversize, MIME/ekstensi palsu, kosong", async () => {
    const b = await env.newBooking("a");
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await env.upload("a", b.id, big)).status).toBe(413);
    expect((await env.upload("a", b.id, Buffer.from("<script>alert(1)</script>"), "x.png", "image/png")).status).toBe(415);
    expect((await env.upload("a", b.id, JPG, "x.png", "image/png")).status).toBe(415);
    expect((await env.upload("a", b.id, PNG, "x.png", "image/jpeg")).status).toBe(415);
    expect((await env.upload("a", b.id, PNG, "x.exe", "image/png")).status).toBe(415);
    expect((await env.upload("a", b.id, Buffer.alloc(0), "x.png", "image/png")).status).toBe(400);
    const wrongField = await env.api("a").post(`/bookings/${b.id}/payment-proof`).attach("file", PNG, { filename: "x.png", contentType: "image/png" });
    expect(wrongField.status).toBe(400);
    const json = await env.api("a").post(`/bookings/${b.id}/payment-proof`).send({ a: 1 });
    expect(json.status).toBe(415);
    expect(count("payments")).toBe(0);
    expect(env.db.query("SELECT status, jumlah_unggah FROM bookings").get()).toEqual({ status: "menunggu_pembayaran", jumlah_unggah: 0 });
    expect(env.files.list("proof")).toHaveLength(0);
  });

  test("PDF dan JPEG diterima", async () => {
    const b1 = await env.newBooking("a");
    expect((await env.upload("a", b1.id, PDF, "bukti.pdf", "application/pdf")).status).toBe(201);
    const b2 = (await env.book("a")).body.data;
    expect((await env.upload("a", b2.id, JPG, "bukti.jpeg", "image/jpeg")).status).toBe(201);
  });

  test("IT-21 dua upload paralel dan retry key sama", async () => {
    const b = await env.newBooking("a");
    const [x, y] = await Promise.all([env.upload("a", b.id), env.upload("a", b.id)]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    expect(count("payments")).toBe(1);
    expect(env.db.query("SELECT jumlah_unggah FROM bookings").get()).toEqual({ jumlah_unggah: 1 });
    expect(env.files.list("proof")).toHaveLength(1);

    const b2 = (await env.book("a")).body.data;
    const k = "upload-key-0001";
    const first = await env.upload("a", b2.id, PNG, "a.png", "image/png", k);
    const replay = await env.upload("a", b2.id, PNG, "a.png", "image/png", k);
    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(replay.body.data.payment_id).toBe(first.body.data.payment_id);
    const other = await env.upload("a", b2.id, JPG, "a.jpg", "image/jpeg", k);
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(env.db.query("SELECT jumlah_unggah FROM bookings WHERE id = ?").get(b2.id)).toEqual({ jumlah_unggah: 1 });
    expect(env.files.list("proof")).toHaveLength(2);
  });

  test("upload saat sudah diproses: INVALID_STATE", async () => {
    const b = await env.newBooking("a");
    await env.upload("a", b.id).expect(201);
    const r = await env.upload("a", b.id);
    expect(r.body.error.code).toBe("INVALID_STATE");
  });

  test("file hilang: 503 PROOF_UNAVAILABLE, status payment tidak berubah", async () => {
    const b = await env.newBooking("a");
    const up = (await env.upload("a", b.id)).body.data;
    for (const f of env.files.list("proof")) env.files.remove("proof", f.key);
    const r = await env.api("a").get(up.proof_url.replace("/api/v1", ""));
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("PROOF_UNAVAILABLE");
    expect(env.db.query("SELECT status FROM payments").get()).toEqual({ status: "menunggu_verifikasi" });
  });
});

describe("verifikasi admin, tiket, scan", () => {
  const setup = async () => {
    await env.makeAdmin("adm");
    const b = await env.newBooking("a");
    const up = (await env.upload("a", b.id)).body.data;
    return { b, paymentId: up.payment_id as string };
  };

  test("IT-23 reject lalu upload ulang; IT-24 penolakan ketiga", async () => {
    const { b, paymentId } = await setup();
    const rej = await env.api("adm").post(`/admin/payments/${paymentId}/reject`).send({ alasan: "Nominal tidak sesuai tagihan." });
    expect(rej.status).toBe(200);
    expect(rej.body.data).toMatchObject({ status_pembayaran: "ditolak", status_pesanan: "menunggu_pembayaran" });
    let d = (await env.api("a").get(`/bookings/${b.id}`)).body.data;
    expect(d).toMatchObject({ status: "menunggu_pembayaran", alasan_penolakan: "Nominal tidak sesuai tagihan.", remaining_uploads: 2, can_upload_proof: true });
    expect(d.expires_at).toBe("2026-11-28T00:30:00.000Z");

    // reject ulang idempotent, tidak memperpanjang expiry
    env.clock.t = T0 + 60;
    const again = await env.api("adm").post(`/admin/payments/${paymentId}/reject`).send({ alasan: "Nominal tidak sesuai tagihan." });
    expect(again.status).toBe(200);
    expect(again.body.data.expires_at).toBe(rej.body.data.expires_at);
    const diff = await env.api("adm").post(`/admin/payments/${paymentId}/reject`).send({ alasan: "Alasan lain sama sekali." });
    expect(diff.status).toBe(409);
    expect((await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({})).body.error.code).toBe("INVALID_STATE");

    // percobaan 2 dan 3
    const u2 = (await env.upload("a", b.id, JPG, "b.jpg", "image/jpeg")).body.data;
    expect(u2.jumlah_unggah).toBe(2);
    await env.api("adm").post(`/admin/payments/${u2.payment_id}/reject`).send({ alasan: "Bukti tidak terbaca jelas." }).expect(200);
    const u3 = (await env.upload("a", b.id)).body.data;
    await env.api("adm").post(`/admin/payments/${u3.payment_id}/reject`).send({ alasan: "Rekening tujuan berbeda." }).expect(200);
    d = (await env.api("a").get(`/bookings/${b.id}`)).body.data;
    expect(d).toMatchObject({ status: "menunggu_pembayaran", remaining_uploads: 0, can_upload_proof: false });
    const fourth = await env.upload("a", b.id);
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.code).toBe("UPLOAD_LIMIT_REACHED");
    expect(count("tickets")).toBe(0);
    // payment lama bukan terbaru tidak dapat disetujui
    expect((await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({})).status).toBe(409);
  });

  test("validasi alasan penolakan", async () => {
    const { paymentId } = await setup();
    const rj = (alasan: unknown) => env.api("adm").post(`/admin/payments/${paymentId}/reject`).send({ alasan });
    expect((await rj("abc")).status).toBe(400);
    expect((await rj(undefined)).status).toBe(400);
    expect((await rj("lihat proofs/abc.png sekarang")).status).toBe(400);
    expect((await rj("x".repeat(501))).status).toBe(400);
  });

  test("IT-25 approve sekali dan diulang; IT-30 tiket", async () => {
    const { b, paymentId } = await setup();
    expect((await env.api("a").get(`/bookings/${b.id}/ticket`)).body.error.code).toBe("TICKET_NOT_AVAILABLE");
    const q = await env.api("adm").get("/admin/payments").expect(200);
    expect(q.body.data).toHaveLength(1);
    const ap = await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({}).expect(200);
    expect(ap.body.data).toMatchObject({ status_pembayaran: "disetujui", status_pesanan: "berhasil" });
    const ap2 = await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({}).expect(200);
    expect(ap2.body.data.ticket_id).toBe(ap.body.data.ticket_id);
    expect(count("tickets")).toBe(1);
    expect(env.db.query("SELECT COUNT(*) c FROM payments WHERE status = 'disetujui'").get()).toEqual({ c: 1 });
    const t = (await env.api("a").get(`/bookings/${b.id}/ticket`).expect(200)).body.data;
    expect(t).toMatchObject({ status: "berhasil", total_dibayar: 400000, can_check_in: false, digunakan_at: null, total_peserta: 3 });
    expect(Buffer.from(t.kode_qr, "base64url")).toHaveLength(32);
    expect(JSON.stringify(t)).not.toContain(b.id.slice(0, 0) + "NL-" + "x");
    expect((await env.api("a").get(`/bookings/${b.id}`)).body.data.ticket_available).toBe(true);
    // reject setelah approve
    expect((await env.api("adm").post(`/admin/payments/${paymentId}/reject`).send({ alasan: "Terlambat menolak." })).body.error.code).toBe("INVALID_STATE");
    expect(count("audit_logs")).toBe(1);
  });

  test("IT-26 approve dan reject bersamaan: satu pemenang", async () => {
    const { paymentId } = await setup();
    const [x, y] = await Promise.all([
      env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({}),
      env.api("adm").post(`/admin/payments/${paymentId}/reject`).send({ alasan: "Nominal tidak sesuai." }),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const st = (env.db.query("SELECT status FROM payments").get() as any).status;
    expect(count("tickets")).toBe(st === "disetujui" ? 1 : 0);
  });

  test("IT-27 kegagalan penerbitan tiket membatalkan seluruh approve", async () => {
    const { paymentId } = await setup();
    env.db.exec("CREATE TRIGGER boom BEFORE INSERT ON tickets BEGIN SELECT RAISE(ABORT, 'boom'); END");
    expect((await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({})).status).toBe(500);
    expect(env.db.query("SELECT status FROM payments").get()).toEqual({ status: "menunggu_verifikasi" });
    expect(env.db.query("SELECT status FROM bookings").get()).toEqual({ status: "diproses" });
  });

  test("VISIT_DATE_PASSED pada approve", async () => {
    const { paymentId } = await setup();
    env.clock.t = Date.UTC(2026, 11, 5, 17, 0) / 1000; // 6 Des 00:00 WIB
    const r = await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({});
    expect(r.body.error.code).toBe("VISIT_DATE_PASSED");
  });

  test("diproses tidak kedaluwarsa karena timer", async () => {
    const { b } = await setup();
    env.clock.t = T0 + 86400;
    expect((await env.api("a").get(`/bookings/${b.id}`)).body.data.status).toBe("diproses");
  });

  test("IT-31/32 scan: sekali, tanggal, auto selesai", async () => {
    const { b, paymentId } = await setup();
    await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({}).expect(200);
    const qr = (await env.api("a").get(`/bookings/${b.id}/ticket`)).body.data.kode_qr as string;
    const scan = (code = qr) => env.api("adm").post("/admin/tickets/scan").send({ kode_qr: code });

    expect((await scan()).body.error.code).toBe("TICKET_DATE_INVALID"); // sebelum hari kunjungan
    expect((await scan("tidak-dikenal")).status).toBe(404);
    expect(env.db.query("SELECT digunakan_at FROM tickets").get()).toEqual({ digunakan_at: null });

    env.clock.t = Date.UTC(2026, 11, 5, 2, 0) / 1000; // 5 Des 09:00 WIB
    expect((await env.api("a").get(`/bookings/${b.id}/ticket`)).body.data.can_check_in).toBe(true);
    const [s1, s2] = await Promise.all([scan(), scan()]);
    expect([s1.status, s2.status].sort()).toEqual([200, 409]);
    const loser = s1.status === 409 ? s1 : s2;
    expect(loser.body.error.code).toBe("TICKET_USED");
    const win = s1.status === 200 ? s1 : s2;
    expect(win.body.data).toMatchObject({ status: "selesai", kode_pesanan: "NL-20261128-0001", nama_pemesan: "Ajeng Sumawi" });
    expect(env.db.query("SELECT status, completion_reason FROM bookings").get()).toEqual({ status: "selesai", completion_reason: "scan" });
    expect((await env.api("a").get(`/bookings/${b.id}/ticket`)).body.data).toMatchObject({ status: "selesai", can_check_in: false, completion_reason: "scan" });
    expect((await env.api("a").get("/bookings?tab=selesai")).body.meta.total).toBe(1);
  });

  test("scan setelah auto selesai: TICKET_NOT_VALID, tidak ditandai hadir", async () => {
    const { b, paymentId } = await setup();
    await env.api("adm").post(`/admin/payments/${paymentId}/approve`).send({}).expect(200);
    const qr = (await env.api("a").get(`/bookings/${b.id}/ticket`)).body.data.kode_qr as string;
    env.clock.t = Date.UTC(2026, 11, 6, 3, 0) / 1000;
    const r = await env.api("adm").post("/admin/tickets/scan").send({ kode_qr: qr });
    expect(r.body.error.code).toBe("TICKET_NOT_VALID");
    expect(env.db.query("SELECT digunakan_at FROM tickets").get()).toEqual({ digunakan_at: null });
    expect(env.db.query("SELECT status, completion_reason FROM bookings").get()).toEqual({ status: "selesai", completion_reason: "auto" });
    expect(count("booking_events")).toBe(4); // created, proof, approved, completed_auto
  });

  test("IT-34 turunkan kuota di bawah reservasi aktif", async () => {
    const { } = await setup();
    const d = (await env.api("adm").get(`/admin/packages/${DEMO_PACKAGE_ID}`)).body.data;
    const body = (kuota: number) => ({
      category_id: d.category.id, nama: d.nama, ringkasan: d.ringkasan, deskripsi: d.deskripsi, pricing_model: d.pricing_model,
      durasi_jam: 4, durasi_label: "4 jam", menginap: false, jam_mulai: "08:00", kuota_harian: kuota,
      prices: d.prices, facilities: d.facilities, itineraries: d.itineraries, image_ids: [], version: d.version,
    });
    const r = await env.api("adm").put(`/admin/packages/${DEMO_PACKAGE_ID}`).send(body(2));
    expect(r.status).toBe(409);
    expect(env.db.query("SELECT kuota_harian, version FROM packages").get()).toEqual({ kuota_harian: 30, version: d.version });
    await env.api("adm").put(`/admin/packages/${DEMO_PACKAGE_ID}`).send(body(3)).expect(200);
  });

  test("admin booking list/detail", async () => {
    const { b } = await setup();
    const l = await env.api("adm").get("/admin/bookings?status=diproses&q=NL-2026").expect(200);
    expect(l.body.data).toHaveLength(1);
    expect((await env.api("adm").get(`/admin/bookings?date=${VISIT}&q=ajeng`)).body.meta.total).toBe(1);
    const d = (await env.api("adm").get(`/admin/bookings/${b.id}`).expect(200)).body.data;
    expect(d.payments).toHaveLength(1);
    expect(d.events.map((e: any) => e.event_type)).toEqual(["created", "proof_uploaded"]);
    const pay = (await env.api("adm").get(`/admin/payments/${d.payments[0].id}`).expect(200)).body.data;
    expect(pay.nominal_diharapkan).toBe(400000);
    await env.api("adm").get(`/admin/payments/${d.payments[0].id}/proof`).expect(200);
  });
});
