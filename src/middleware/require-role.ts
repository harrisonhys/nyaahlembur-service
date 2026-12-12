import type { RequestHandler } from "express";
import { forbidden, unauthenticated } from "../common/errors/app-error.ts";

export const requireRole = (role: "admin"): RequestHandler => (_req, res, next) => {
  const p = res.locals.principal;
  if (!p) return next(unauthenticated());
  if (p.role !== role) return next(forbidden());
  next();
};
