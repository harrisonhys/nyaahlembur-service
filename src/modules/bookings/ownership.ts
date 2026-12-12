import { notFound } from "../../common/errors/app-error.ts";
import { uuidSchema } from "../../common/validation/index.ts";
import type { Ctx } from "../../context.ts";
import { getBooking, type BookingRow } from "./booking-views.ts";
import { completeNow, expireNow } from "./lifecycle.ts";

/** Booking milik pemanggil setelah expiry/completion ditegakkan. Bukan miliknya atau tidak ada: 404 yang sama. */
export function ownedBooking(ctx: Ctx, id: string, userId: string, requestId: string): BookingRow {
  if (!uuidSchema.safeParse(id).success) throw notFound("Pesanan tidak ditemukan.");
  const now = ctx.clock.now();
  expireNow(ctx.db, now, requestId, { bookingId: id, userId });
  completeNow(ctx.db, now, requestId, { bookingId: id, userId });
  const b = getBooking(ctx.db, id, userId);
  if (!b) throw notFound("Pesanan tidak ditemukan.");
  return b;
}
