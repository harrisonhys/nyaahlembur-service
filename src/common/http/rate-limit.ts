import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../errors/app-error.ts";

export function rateLimit(o: { max: number; windowMs?: number; key: (req: Request, res: Response) => string; now?: () => number }): RequestHandler {
  const windowMs = o.windowMs ?? 60_000;
  const now = o.now ?? Date.now;
  const buckets = new Map<string, { count: number; reset: number }>();
  return (req, res, next) => {
    const t = now();
    if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.reset <= t) buckets.delete(k);
    const k = o.key(req, res);
    let b = buckets.get(k);
    if (!b || b.reset <= t) { b = { count: 0, reset: t + windowMs }; buckets.set(k, b); }
    if (++b.count > o.max) {
      const retry = Math.max(1, Math.ceil((b.reset - t) / 1000));
      return next(new AppError(429, "RATE_LIMITED", "Terlalu banyak permintaan.", undefined, { "Retry-After": String(retry) }));
    }
    next();
  };
}

export const wrap =
  (fn: (req: Request, res: Response) => Promise<void> | void): RequestHandler =>
  (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res))
      .catch(next);
  };
