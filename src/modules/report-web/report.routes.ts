import { Router } from "express";
import { z } from "zod";
import type { Ctx } from "../../context.ts";
import { wrap, rateLimit } from "../../common/http/rate-limit.ts";
import { ok } from "../../common/http/envelope.ts";
import { parse, dateSchema } from "../../common/validation/index.ts";
import { isValidDate } from "../../common/clock/jakarta.ts";
import { validation } from "../../common/errors/app-error.ts";
import { completeNow, expireNow } from "../bookings/lifecycle.ts";
import html from "./index.html" with { type: "text" };
import css from "./style.css" with { type: "text" };
import js from "./app.js" with { type: "text" };

export function reportWebRoutes(ctx: Ctx) {
  const r = Router();
  r.get("/", (_req, res) => res.type("html").send(html));
  r.get("/report/style.css", (_req, res) => res.type("css").send(css));
  r.get("/report/app.js", (_req, res) => res.type("js").send(js));
  r.post("/report/login", rateLimit({ max: 20, key: (req) => `report-login:${req.ip}` }), wrap(async (req, res) => {
    const { id_token } = parse(z.object({ id_token: z.string().min(1).max(16384) }), req.body);
    res.setHeader("Cache-Control", "no-store");
    try {
      const upstream = await fetch(`${ctx.config.AUTH_BASE_URL}/api/v1/auth/google`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Request-ID": res.locals.requestId },
        body: JSON.stringify({ id_token, device_name: "Nyaah Lembur Report" }),
        signal: AbortSignal.timeout(ctx.config.AUTH_TIMEOUT_MS), redirect: "error",
      });
      const body = await upstream.json() as any;
      if (!upstream.ok) { res.status(upstream.status >= 500 ? 502 : upstream.status).json({ error: { message: "Login Google gagal. Silakan coba kembali." } }); return; }
      if (typeof body?.data?.tokens?.access_token !== "string") throw new Error("Invalid auth response");
      res.json({ access_token: body.data.tokens.access_token });
    } catch {
      res.status(502).json({ error: { message: "Layanan login tidak tersedia. Silakan coba kembali." } });
    }
  }));
  return r;
}

export function reportDataRoutes(ctx: Ctx) {
  const r = Router();
  r.get("/report", wrap((req, res) => {
    const q = parse(z.object({ from: dateSchema.optional(), to: dateSchema.optional() }), req.query);
    if ((q.from && !isValidDate(q.from)) || (q.to && !isValidDate(q.to)) || (q.from && q.to && q.from > q.to)) throw validation([{ field: "date", reason: "Rentang tanggal tidak valid." }]);
    const now = ctx.clock.now();
    expireNow(ctx.db, now, res.locals.requestId);
    completeNow(ctx.db, now, res.locals.requestId);
    const where = [q.from ? "b.tanggal_kunjungan >= ?" : "", q.to ? "b.tanggal_kunjungan <= ?" : ""].filter(Boolean).join(" AND ");
    const params = [q.from, q.to].filter((v): v is string => !!v);
    const filter = where ? `WHERE ${where}` : "";
    const summary = ctx.db.query<any, string[]>(`SELECT COUNT(*) AS bookings, COALESCE(SUM(total_peserta), 0) AS participants, COALESCE(SUM(CASE WHEN status IN ('berhasil', 'selesai') THEN total ELSE 0 END), 0) AS revenue, COALESCE(SUM(CASE WHEN status = 'diproses' THEN 1 ELSE 0 END), 0) AS pending FROM bookings b ${filter}`).get(...params);
    const statuses = ctx.db.query<any, string[]>(`SELECT status, COUNT(*) AS count FROM bookings b ${filter} GROUP BY status`).all(...params);
    const packages = ctx.db.query<any, string[]>(`SELECT nama_paket, COUNT(*) AS count FROM bookings b ${filter} GROUP BY nama_paket ORDER BY count DESC, nama_paket LIMIT 5`).all(...params);
    const recent = ctx.db.query<any, string[]>(`SELECT b.kode_pesanan, b.nama_paket, b.tanggal_kunjungan, b.total_peserta, b.total, b.status, d.nama_pemesan FROM bookings b JOIN booking_details d ON d.booking_id = b.id ${filter} ORDER BY b.created_at DESC, b.id DESC LIMIT 10`).all(...params);
    res.setHeader("Cache-Control", "no-store");
    ok(res, { summary, statuses, packages, recent });
  }));
  return r;
}
