import { Router } from "express";
import type { Ctx } from "../../context.ts";
import { isMigrated } from "../../database/migrate.ts";

export function healthRoutes(ctx: Ctx) {
  const r = Router();
  r.get("/health/live", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ status: "ok" });
  });
  r.get("/health/ready", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    let ready = false;
    try {
      ctx.db.query("SELECT 1").get();
      ready = isMigrated(ctx.db) && ctx.files.writable();
    } catch { /* not ready */ }
    res.status(ready ? 200 : 503).json({ status: ready ? "ok" : "unavailable" });
  });
  return r;
}
