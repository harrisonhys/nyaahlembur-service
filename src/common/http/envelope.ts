import type { Response } from "express";

export function ok(res: Response, data: unknown, status = 200) {
  res.status(status).json({ data, request_id: res.locals.requestId });
}

export function okList(
  res: Response,
  data: unknown[],
  page: { page: number; limit: number; total: number },
) {
  res.json({
    data,
    meta: { ...page, total_pages: Math.ceil(page.total / page.limit) },
    request_id: res.locals.requestId,
  });
}

export const noStore = (res: Response) => res.setHeader("Cache-Control", "no-store");
