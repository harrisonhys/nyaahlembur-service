import { Router } from "express";
import { noStore, ok } from "../../common/http/envelope.ts";
import { wrap } from "../../common/http/rate-limit.ts";
import type { Ctx } from "../../context.ts";
import { ownedBooking } from "../bookings/ownership.ts";
import { ticketView } from "./tickets.service.ts";

export function ticketRoutes(ctx: Ctx) {
  const r = Router();
  r.get("/:id/ticket", wrap((req, res) => {
    noStore(res);
    const b = ownedBooking(ctx, String(req.params.id), res.locals.principal!.id, res.locals.requestId);
    ok(res, ticketView(ctx, b, ctx.clock.now()));
  }));
  return r;
}
