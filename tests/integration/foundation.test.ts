import { beforeEach, describe, expect, test } from "bun:test";
import request from "supertest";
import pino from "pino";
import { createApp } from "../../src/app.ts";
import { loadConfig } from "../../src/config/index.ts";
import { openDatabase } from "../../src/database/connection.ts";
import { runMigrations } from "../../src/database/migrate.ts";
import { AppError, authUnavailable, forbidden, unauthenticated } from "../../src/common/errors/app-error.ts";
import type { AuthClient } from "../../src/integrations/auth-client.ts";
import { findOrCreateAppUser } from "../../src/modules/profiles/app-users.repo.ts";
import { requireIdentity } from "../../src/middleware/require-identity.ts";
import { requireRole } from "../../src/middleware/require-role.ts";
import express from "express";
import { FileStore } from "../../src/common/storage/file-store.ts";
import { errorHandler } from "../../src/middleware/error-handler.ts";
import { requestId } from "../../src/middleware/request-id.ts";

const AUTH_ID = "2be3064a-3abe-4d78-8d26-37dd774837d0";
const log = pino({ level: "silent" });
const config = loadConfig({ AUTH_BASE_URL: "http://auth.test", AUTH_ISSUER_ID: "test-issuer", NODE_ENV: "test" });

const fsInit = () => { const f = new FileStore(config.UPLOAD_DIR, config.MEDIA_DIR); f.init(); return f; };
let behavior: (token: string) => Promise<any>;
const auth: AuthClient = { me: (t) => behavior(t) };

function setup() {
  const db = openDatabase(":memory:");
  runMigrations(db);
  const app = express();
  app.use(requestId);
  app.get("/me", requireIdentity({ db, auth, issuer: "test-issuer" }), (_q, res) => res.json(res.locals.principal));
  app.get("/admin", requireIdentity({ db, auth, issuer: "test-issuer" }), requireRole("admin"), (_q, res) => res.json({ ok: true }));
  app.use(errorHandler(log));
  return { db, app };
}

beforeEach(() => {
  behavior = async () => ({ id: AUTH_ID, email: "a@b.c", email_verified: true, name: "Ajeng" });
});

describe("config", () => {
  test("menolak AUTH_BASE_URL kosong", () => {
    expect(() => loadConfig({})).toThrow(/AUTH_BASE_URL/);
  });
  test("produksi mewajibkan rekening", () => {
    expect(() => loadConfig({ AUTH_BASE_URL: "http://a", AUTH_ISSUER_ID: "x", NODE_ENV: "production" })).toThrow(/PAYMENT_BANK_NAME/);
  });
});

describe("migrations", () => {
  test("idempotent", () => {
    const db = openDatabase(":memory:");
    expect(runMigrations(db)).toEqual([1]);
    expect(runMigrations(db)).toEqual([]);
  });
  test("checksum berubah ditolak", () => {
    const db = openDatabase(":memory:");
    runMigrations(db);
    expect(() => runMigrations(db, [{ version: 1, name: "initial", sql: "SELECT 1" }])).toThrow(/Checksum/);
  });
});

describe("health & envelope", () => {
  test("live, ready, 404 dengan request_id", async () => {
    const db = openDatabase(":memory:");
    runMigrations(db);
    const app = createApp({ config, db, auth, log, clock: {now:()=>0}, files: fsInit() });
    expect((await request(app).get("/api/v1/health/live")).status).toBe(200);
    expect((await request(app).get("/api/v1/health/ready")).status).toBe(200);
    const nf = await request(app).get("/api/v1/nope");
    expect(nf.status).toBe(404);
    expect(nf.body.request_id).toBe(nf.headers["x-request-id"]);
  });
  test("ready 503 tanpa migrasi", async () => {
    const db = openDatabase(":memory:");
    const app = createApp({ config, db, auth, log, clock: {now:()=>0}, files: fsInit() });
    expect((await request(app).get("/api/v1/health/ready")).status).toBe(503);
  });
});

describe("requireIdentity", () => {
  test("tanpa bearer -> 401", async () => {
    const { app } = setup();
    const r = await request(app).get("/me");
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("UNAUTHENTICATED");
  });
  test("membuat app_user sekali dan tidak menimpa profil", async () => {
    const { app, db } = setup();
    await request(app).get("/me").set("Authorization", "Bearer t").expect(200);
    db.query("UPDATE app_users SET nama_lengkap = 'Diubah'").run();
    const r = await request(app).get("/me").set("Authorization", "Bearer t").expect(200);
    expect(r.body.nama_lengkap).toBe("Diubah");
    expect(r.body.role).toBe("wisatawan");
    expect(db.query("SELECT COUNT(*) c FROM app_users").get()).toEqual({ c: 1 });
  });
  test("pemetaan error auth", async () => {
    const { app } = setup();
    const cases: [Error, number, string][] = [
      [unauthenticated("ACCESS_TOKEN_EXPIRED"), 401, "ACCESS_TOKEN_EXPIRED"],
      [forbidden("ACCOUNT_DISABLED"), 403, "ACCOUNT_DISABLED"],
      [authUnavailable(), 503, "AUTH_SERVICE_UNAVAILABLE"],
      [new AppError(429, "RATE_LIMITED", "x", undefined, { "Retry-After": "5" }), 429, "RATE_LIMITED"],
    ];
    for (const [err, status, code] of cases) {
      behavior = async () => { throw err; };
      const r = await request(app).get("/me").set("Authorization", "Bearer t");
      expect(r.status).toBe(status);
      expect(r.body.error.code).toBe(code);
    }
  });
  test("akun lokal nonaktif -> 403", async () => {
    const { app, db } = setup();
    findOrCreateAppUser(db, "test-issuer", AUTH_ID, null);
    db.query("UPDATE app_users SET is_active = 0").run();
    const r = await request(app).get("/me").set("Authorization", "Bearer t");
    expect(r.status).toBe(403);
  });
  test("admin hanya dari role di database", async () => {
    const { app, db } = setup();
    await request(app).get("/admin").set("Authorization", "Bearer t").expect(403);
    db.query("UPDATE app_users SET role = 'admin'").run();
    await request(app).get("/admin").set("Authorization", "Bearer t").expect(200);
  });
});
