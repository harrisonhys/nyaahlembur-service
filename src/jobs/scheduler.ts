import { jakartaDate, jakartaMinutes } from "../common/clock/jakarta.ts";
import type { Ctx } from "../context.ts";
import { dailyBackup, dailyJobs, expireBookings } from "./jobs.ts";

/** Satu proses; tiap job tidak overlap. Kegagalan dicatat dan dicoba pada siklus berikutnya. */
export function startScheduler(ctx: Ctx) {
  const running = new Set<string>();
  const run = (name: string, fn: () => unknown) => {
    if (running.has(name)) return;
    running.add(name);
    try {
      const r = fn();
      ctx.log.debug({ job: name, result: r }, "job done");
    } catch (e) {
      ctx.log.error({ job: name, err: (e as Error).message }, "job failed");
    } finally {
      running.delete(name);
    }
  };

  let lastDaily = "";
  let lastBackup = "";
  const tick = () => {
    run("expire", () => expireBookings(ctx));
    const now = ctx.clock.now();
    const today = jakartaDate(now);
    if (lastDaily !== today && jakartaMinutes(now) >= 5) {
      run("daily", () => dailyJobs(ctx));
      lastDaily = today;
    }
    if (lastBackup !== today && jakartaMinutes(now) >= 5) {
      run("backup", () => dailyBackup(ctx));
      lastBackup = today;
    }
  };
  // Catch-up saat startup
  run("expire", () => expireBookings(ctx));
  run("daily", () => dailyJobs(ctx));
  lastDaily = jakartaDate(ctx.clock.now());

  const timer = setInterval(tick, 60_000);
  return () => clearInterval(timer);
}
