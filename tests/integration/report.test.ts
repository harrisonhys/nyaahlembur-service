import { describe, expect, test } from "bun:test";
import request from "supertest";
import { makeEnv } from "../helpers.ts";

describe("report web", () => {
  test("serves the page and restricts reports to administrators", async () => {
    const t = makeEnv();
    try {
      expect((await request(t.app).get("/")).text).toContain("Nyaah Lembur");
      expect((await request(t.app).get("/report/app.js")).status).toBe(200);
      expect((await t.api().get("/admin/report")).status).toBe(401);
      t.addUser("visitor");
      expect((await t.api("visitor").get("/admin/report")).status).toBe(403);
      await t.makeAdmin("admin");
      const report = await t.api("admin").get("/admin/report");
      expect(report.status).toBe(200);
      expect(report.body.data.summary.bookings).toBe(0);
      expect((await t.api("admin").get("/admin/report?from=2026-12-30&to=2026-12-01")).status).toBe(400);
      await t.newBooking("customer");
      const filtered = await t.api("admin").get("/admin/report?from=2026-12-01&to=2026-12-31");
      expect(filtered.body.data.summary.bookings).toBe(1);
      expect(filtered.body.data.summary.participants).toBe(3);
      expect(filtered.body.data.summary.revenue).toBe(0);
      expect((await t.api("admin").get("/admin/report?to=2026-11-30")).body.data.summary.bookings).toBe(0);
    } finally { t.cleanup(); }
  });
});
