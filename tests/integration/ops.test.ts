import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { backupDatabase, pruneBackups, verifyBackup } from "../../src/database/backup.ts";
import { cleanupIdempotency, cleanupOrphans, completeBookings, expireBookings, reconcileFiles } from "../../src/jobs/jobs.ts";
import { seed } from "../../src/database/seeds/seed.ts";
import { T0, makeEnv, PNG } from "../helpers.ts";

let env: ReturnType<typeof makeEnv>;
beforeEach(() => { env = makeEnv(); });
afterEach(() => env.cleanup());

describe("jobs", () => {
  test("IT-33 expire & completion catch-up tanpa event ganda", async () => {
    await env.makeAdmin("adm");
    const b1 = await env.newBooking("a");
    const b2 = (await env.book("a")).body.data;
    const up = (await env.upload("a", b2.id)).body.data;
    await env.api("adm").post(`/admin/payments/${up.payment_id}/approve`).send({}).expect(200);

    env.clock.t = Date.UTC(2026, 11, 20) / 1000; // scheduler "mati" beberapa minggu
    expect(expireBookings(env.ctx)).toBe(1);
    expect(expireBookings(env.ctx)).toBe(0);
    expect(completeBookings(env.ctx)).toBe(1);
    expect(completeBookings(env.ctx)).toBe(0);
    const ev = (id: string) => env.db.query("SELECT event_type FROM booking_events WHERE booking_id = ? ORDER BY rowid").all(id).map((r: any) => r.event_type);
    expect(ev(b1.id)).toEqual(["created", "expired"]);
    expect(ev(b2.id)).toEqual(["created", "proof_uploaded", "payment_approved", "completed_auto"]);
  });

  test("cleanup idempotency & orphan; reconcile", async () => {
    const b = await env.newBooking("a");
    await env.book("a", {}, "key-cleanup-01").expect(201);
    await env.upload("a", b.id).expect(201);
    const orphan = "proofs/orphan.png";
    env.files.put("proof", orphan, PNG);
    const staged = join(env.config.UPLOAD_DIR, ".staging", "stale");
    writeFileSync(staged, "x");
    const old = new Date(Date.now() - 48 * 3600_000);
    utimesSync(join(env.config.UPLOAD_DIR, orphan), old, old);
    utimesSync(staged, old, old);
    env.files.put("proof", "proofs/fresh-orphan.png", PNG); // < 24 jam, dipertahankan

    expect(cleanupOrphans(env.ctx)).toBe(2);
    expect(env.files.exists("proof", orphan)).toBe(false);
    expect(env.files.exists("proof", "proofs/fresh-orphan.png")).toBe(true);
    expect(env.files.list("proof").length).toBe(2); // bukti sah + fresh orphan

    env.clock.t = T0 + 8 * 86400;
    expect(cleanupIdempotency(env.ctx)).toBe(1);

    expect(reconcileFiles(env.ctx)).toEqual([]);
    const key = (env.db.query("SELECT bukti_storage_key k FROM payments").get() as any).k;
    env.files.remove("proof", key);
    expect(reconcileFiles(env.ctx)).toHaveLength(1);
    expect(env.db.query("SELECT status FROM payments").get()).toEqual({ status: "menunggu_verifikasi" }); // tidak diubah otomatis
  });
});

describe("backup & restore", () => {
  test("IT-37 snapshot, manifest, verifikasi, deteksi korupsi, retensi", async () => {
    await env.makeAdmin("adm");
    const b = await env.newBooking("a");
    const up = (await env.upload("a", b.id)).body.data;
    await env.api("adm").post(`/admin/payments/${up.payment_id}/approve`).send({}).expect(200);
    const m = await env.api("adm").post("/admin/media").attach("file", PNG, { filename: "m.png", contentType: "image/png" }).expect(201);

    const dir = backupDatabase(env.ctx, env.config.BACKUP_DIR);
    expect(verifyBackup(dir)).toEqual([]);
    const snap = new Database(join(dir, "db.sqlite"), { readonly: true });
    expect(snap.query("SELECT COUNT(*) c FROM tickets").get()).toEqual({ c: 1 });
    expect(snap.query("SELECT COUNT(*) c FROM bookings").get()).toEqual({ c: 1 });
    snap.close();
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    expect(manifest.files.some((f: any) => f.path.startsWith("files/proofs/"))).toBe(true);
    expect(manifest.files.some((f: any) => f.path.startsWith("files/media/"))).toBe(true);
    expect(m.status).toBe(201);

    // korupsi terdeteksi
    const proof = manifest.files.find((f: any) => f.path.startsWith("files/proofs/")).path;
    writeFileSync(join(dir, proof), "tampered");
    expect(verifyBackup(dir).join()).toContain("hash berbeda");

    // direktori tujuan tidak boleh di dalam direktori data berkas
    expect(() => backupDatabase(env.ctx, join(env.config.UPLOAD_DIR, "backups"))).toThrow();

    // retensi
    expect(pruneBackups(env.config.BACKUP_DIR, 7, Date.now())).toBe(0);
    expect(pruneBackups(env.config.BACKUP_DIR, 7, Date.now() + 8 * 86400_000)).toBe(1);
    expect(existsSync(dir)).toBe(false);
  });

  test("backup gagal bila berkas yang dirujuk hilang", async () => {
    const b = await env.newBooking("a");
    await env.upload("a", b.id).expect(201);
    for (const f of env.files.list("proof")) env.files.remove("proof", f.key);
    expect(() => backupDatabase(env.ctx, env.config.BACKUP_DIR)).toThrow(/tidak ditemukan/);
  });
});

describe("seed", () => {
  test("idempotent dan tidak menimpa edit admin", () => {
    seed(env.db, { demo: true }, T0);
    env.db.query("UPDATE packages SET kuota_harian = 5, nama = 'Diedit'").run();
    seed(env.db, { demo: true }, T0);
    expect(env.db.query("SELECT COUNT(*) c FROM categories").get()).toEqual({ c: 4 });
    expect(env.db.query("SELECT COUNT(*) c FROM packages").get()).toEqual({ c: 1 });
    expect(env.db.query("SELECT kuota_harian, nama FROM packages").get()).toEqual({ kuota_harian: 5, nama: "Diedit" });
    expect((env.db.query("SELECT deskripsi FROM packages").get() as any).deskripsi).toContain("[DEMO]");
  });
});

describe("rate limit & keamanan", () => {
  test("429 dengan Retry-After", async () => {
    const e = makeEnv({}, { rateLimits: { public: 3, user: 100 } });
    for (let i = 0; i < 3; i++) await e.api().get("/categories").expect(200);
    const r = await e.api().get("/categories");
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe("RATE_LIMITED");
    expect(Number(r.headers["retry-after"])).toBeGreaterThan(0);
    e.cleanup();
  });

  test("IT-38 respons dan log tidak membocorkan token, path privat, atau data pengguna lain", async () => {
    await env.makeAdmin("adm");
    const b = await env.newBooking("a");
    const up = await env.upload("a", b.id).expect(201);
    const all = JSON.stringify([
      up.body, (await env.api("a").get(`/bookings/${b.id}`)).body, (await env.api("a").get(`/bookings/${b.id}/payment`)).body,
    ]);
    expect(all).not.toContain(env.config.UPLOAD_DIR);
    expect(all).not.toContain("storage_key");
    expect(all).not.toContain("bukti_storage_key");
    expect(all).not.toContain("kode_qr");
    const listed = JSON.stringify((await env.api("adm").get("/admin/payments")).body);
    expect(listed).not.toContain(env.config.UPLOAD_DIR);
    // header identitas dari client diabaikan
    await env.api("a").get("/admin/bookings").set("X-User-Role", "admin").expect(403);
  });

  test("body JSON > 32 KiB ditolak 413; JSON rusak 400; content-type salah 415", async () => {
    env.addUser("a");
    const big = await env.api("a").put("/users/me").send({ nama_lengkap: "x".repeat(40_000), no_whatsapp: "081234567890" });
    expect(big.status).toBe(413);
    const bad = await env.api("a").put("/users/me").set("Content-Type", "application/json").send("{oops");
    expect(bad.status).toBe(400);
    const ct = await env.api("a").put("/users/me").set("Content-Type", "text/plain").send("nama");
    expect(ct.status).toBe(415);
  });
});
