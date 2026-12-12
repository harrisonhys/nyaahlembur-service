import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pino from "pino";
import request from "supertest";
import { createApp } from "../src/app.ts";
import { unauthenticated } from "../src/common/errors/app-error.ts";
import { FileStore } from "../src/common/storage/file-store.ts";
import { loadConfig } from "../src/config/index.ts";
import type { Ctx } from "../src/context.ts";
import { openDatabase } from "../src/database/connection.ts";
import { runMigrations } from "../src/database/migrate.ts";
import { seed, DEMO_PACKAGE_ID, CATEGORY_IDS } from "../src/database/seeds/seed.ts";
import type { AuthClient, AuthUser } from "../src/integrations/auth-client.ts";

export const T0 = Date.UTC(2026, 10, 28, 0, 0, 0) / 1000; // 28 Nov 2026 00:00Z = 07:00 WIB
export const VISIT = "2026-12-05";
export { DEMO_PACKAGE_ID, CATEGORY_IDS };

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("fake-png-body")]);
export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("fake-jpg-body")]);
export const PDF = Buffer.from("%PDF-1.4 fake");

export function makeEnv(over: Record<string, string> = {}, opts: { rateLimits?: any } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "nl-test-"));
  const config = loadConfig({
    NODE_ENV: "test", AUTH_BASE_URL: "http://auth.test", AUTH_ISSUER_ID: "test-issuer",
    DATABASE_PATH: join(dir, "db.sqlite"), UPLOAD_DIR: join(dir, "uploads"), MEDIA_DIR: join(dir, "media"), BACKUP_DIR: join(dir, "backups"),
    PAYMENT_BANK_NAME: "Bank Contoh", PAYMENT_ACCOUNT_NUMBER: "0012345678", PAYMENT_ACCOUNT_HOLDER: "Pengelola Contoh", ADMIN_WHATSAPP: "+6281200000000",
    ...over,
  });
  const db = openDatabase(":memory:");
  runMigrations(db);
  const files = new FileStore(config.UPLOAD_DIR, config.MEDIA_DIR);
  files.init();
  const clock = { t: T0, now() { return this.t; } };
  const users = new Map<string, AuthUser>();
  const auth: AuthClient = {
    async me(token) {
      const u = users.get(token);
      if (!u) throw unauthenticated();
      return u;
    },
  };
  const ctx: Ctx = { config, db, clock, auth, files, log: pino({ level: "silent" }) };
  const app = createApp(ctx, { rateLimits: opts.rateLimits ?? false });
  seed(db, { demo: true }, T0);

  let n = 0;
  const addUser = (token: string, name = "Tester", email = `${token}@example.com`) => {
    n++;
    users.set(token, { id: crypto.randomUUID(), email, email_verified: true, name });
    return users.get(token)!;
  };
  const api = (token?: string) => {
    const h = (r: request.Test) => (token ? r.set("Authorization", `Bearer ${token}`) : r);
    return {
      get: (p: string) => h(request(app).get(`/api/v1${p}`)),
      post: (p: string) => h(request(app).post(`/api/v1${p}`)),
      put: (p: string) => h(request(app).put(`/api/v1${p}`)),
      patch: (p: string) => h(request(app).patch(`/api/v1${p}`)),
    };
  };
  const completeProfile = async (token: string) =>
    api(token).put("/users/me").send({ nama_lengkap: "Ajeng Sumawi", no_whatsapp: "081234567890" }).expect(200);
  const makeAdmin = async (token: string) => {
    addUser(token, "Admin");
    await api(token).get("/users/me").expect(200);
    db.query("UPDATE app_users SET role = 'admin' WHERE auth_user_id = ?").run(users.get(token)!.id);
  };
  const bookingBody = (over: Record<string, unknown> = {}) => ({
    package_id: DEMO_PACKAGE_ID, tanggal_kunjungan: VISIT,
    peserta: [{ tipe_peserta: "dewasa", jumlah: 2 }, { tipe_peserta: "anak", jumlah: 1 }],
    nama_pemesan: "Ajeng Sumawi", no_whatsapp: "081234567890", ...over,
  });
  const book = (token: string, over: Record<string, unknown> = {}, key?: string) => {
    const r = api(token).post("/bookings");
    if (key) r.set("Idempotency-Key", key);
    return r.send(bookingBody(over));
  };
  const upload = (token: string, bookingId: string, buf = PNG, filename = "bukti.png", contentType = "image/png", key?: string) => {
    const r = api(token).post(`/bookings/${bookingId}/payment-proof`);
    if (key) r.set("Idempotency-Key", key);
    return r.attach("bukti", buf, { filename, contentType });
  };
  /** User siap pesan + booking baru. */
  const newBooking = async (token: string, over: Record<string, unknown> = {}) => {
    if (!users.has(token)) addUser(token);
    await completeProfile(token);
    const r = await book(token, over);
    if (r.status !== 201) throw new Error(`booking gagal: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.data as { id: string };
  };
  return {
    ctx, app, db, clock, config, files, api, addUser, completeProfile, makeAdmin, bookingBody, book, upload, newBooking,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
void express;
