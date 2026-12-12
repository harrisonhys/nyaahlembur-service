import { Router } from "express";
import { z } from "zod";
import { ok, noStore } from "../../common/http/envelope.ts";
import { jsonBody, parse, whatsappSchema } from "../../common/validation/index.ts";
import { wrap } from "../../common/http/rate-limit.ts";
import { normalizeWhatsapp } from "../../common/validation/index.ts";
import type { Ctx } from "../../context.ts";
import type { AppUser } from "./app-users.repo.ts";

export const isProfileComplete = (u: Pick<AppUser, "nama_lengkap" | "no_whatsapp">) =>
  (u.nama_lengkap?.trim().length ?? 0) >= 2 && u.no_whatsapp != null && normalizeWhatsapp(u.no_whatsapp) !== null;

const updateSchema = z.strictObject({
  nama_lengkap: z.string().trim().min(2, "Minimal 2 karakter.").max(100, "Maksimal 100 karakter."),
  no_whatsapp: whatsappSchema,
});

export function profileRoutes(ctx: Ctx) {
  const r = Router();
  const view = (id: string, email: string | null, verified: boolean) => {
    const u = ctx.db.query<AppUser, [string]>("SELECT * FROM app_users WHERE id = ?").get(id)!;
    return {
      id: u.id,
      nama_lengkap: u.nama_lengkap,
      email,
      email_verified: verified,
      no_whatsapp: u.no_whatsapp,
      role: u.role,
      profile_complete: isProfileComplete(u),
    };
  };

  r.get("/me", wrap((_req, res) => {
    noStore(res);
    const au = res.locals.authUser!;
    ok(res, view(res.locals.principal!.id, au.email, au.email_verified));
  }));

  r.put("/me", wrap((req, res) => {
    noStore(res);
    const body = parse(updateSchema, jsonBody(req));
    const p = res.locals.principal!;
    ctx.db.query("UPDATE app_users SET nama_lengkap = ?, no_whatsapp = ?, updated_at = ? WHERE id = ?")
      .run(body.nama_lengkap, body.no_whatsapp, ctx.clock.now(), p.id);
    const au = res.locals.authUser!;
    ok(res, view(p.id, au.email, au.email_verified));
  }));
  return r;
}
