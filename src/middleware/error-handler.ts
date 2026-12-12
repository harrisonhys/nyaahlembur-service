import type { ErrorRequestHandler, RequestHandler } from "express";
import type { Logger } from "pino";
import { AppError } from "../common/errors/app-error.ts";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: "Rute tidak ditemukan." },
    request_id: res.locals.requestId,
  });
};

export const errorHandler =
  (log: Logger): ErrorRequestHandler =>
  (err, _req, res, _next) => {
    let status = 500;
    let code = "INTERNAL_ERROR";
    let message = "Terjadi kesalahan pada server.";
    let details: unknown;

    if (err instanceof AppError) {
      ({ status, code, message, details } = err);
      if (err.headers) for (const [k, v] of Object.entries(err.headers)) res.setHeader(k, v);
    } else if (err?.type === "entity.too.large") {
      status = 413;
      code = "PAYLOAD_TOO_LARGE";
      message = "Ukuran request terlalu besar.";
    } else if (err?.type === "entity.parse.failed") {
      status = 400;
      code = "VALIDATION_ERROR";
      message = "Body JSON tidak valid.";
    }
    if (/^SQLITE_BUSY|^SQLITE_LOCKED/.test(String(err?.code ?? ""))) {
      status = 503;
      code = "SERVICE_UNAVAILABLE";
      message = "Layanan sedang sibuk, coba lagi.";
    }
    if (err instanceof AppError && status >= 500) log.warn({ request_id: res.locals.requestId, code }, "integration error");
    else if (status >= 500) log.error({ request_id: res.locals.requestId, err: { name: err?.name, message: err?.message } }, "unhandled error");
    res.setHeader("Cache-Control", "no-store");
    res.status(status).json({ error: { code, message, ...(details ? { details } : {}) }, request_id: res.locals.requestId });
  };
