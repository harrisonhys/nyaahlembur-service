import express from "express";
import helmet from "helmet";
import { rateLimit } from "./common/http/rate-limit.ts";
import type { Ctx } from "./context.ts";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.ts";
import { requestId } from "./middleware/request-id.ts";
import { requireIdentity } from "./middleware/require-identity.ts";
import { requireRole } from "./middleware/require-role.ts";
import { adminRoutes } from "./modules/admin/admin.routes.ts";
import { bookingRoutes } from "./modules/bookings/bookings.routes.ts";
import { catalogRoutes, contactRoutes, homeRoutes } from "./modules/catalog/catalog.routes.ts";
import { docsRoutes } from "./modules/docs/docs.routes.ts";
import { healthRoutes } from "./modules/health/health.routes.ts";
import { paymentRoutes } from "./modules/payments/payments.routes.ts";
import { profileRoutes } from "./modules/profiles/profiles.routes.ts";
import { reportWebRoutes, reportDataRoutes } from "./modules/report-web/report.routes.ts";
import { ticketRoutes } from "./modules/tickets/tickets.routes.ts";

export interface AppOptions {
  /** Hanya untuk pengujian. */
  rateLimits?: { public: number; user: number } | false;
}

export function createApp(ctx: Ctx, opts: AppOptions = {}) {
  const { config, db, auth, log } = ctx;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);
  app.use(requestId);
  app.use(helmet({ contentSecurityPolicy: { directives: { scriptSrc: ["'self'", "https://accounts.google.com"], styleSrc: ["'self'", "https://accounts.google.com"], frameSrc: ["https://accounts.google.com"], connectSrc: ["'self'", "https://accounts.google.com"] } }, crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" } }));
  app.use(express.json({ limit: "32kb" }));

  app.use(reportWebRoutes(ctx));

  const limits = opts.rateLimits === false ? null : (opts.rateLimits ?? { public: 120, user: 120 });
  const api = express.Router();
  if (limits) api.use(rateLimit({ max: limits.public, key: (req) => `ip:${req.ip}` }));

  api.use(healthRoutes(ctx));
  api.use(catalogRoutes(ctx));

  const identity = requireIdentity({ db, auth, issuer: config.AUTH_ISSUER_ID });
  const userLimit = limits
    ? rateLimit({ max: limits.user, key: (_q, res) => `user:${res.locals.principal?.id}` })
    : (_q: unknown, _r: unknown, next: () => void) => next();

  api.use(["/users", "/home", "/contact", "/bookings"], identity, userLimit);
  api.use("/users", profileRoutes(ctx));
  api.use("/home", homeRoutes(ctx));
  api.use("/contact", contactRoutes(ctx));
  api.use("/bookings", bookingRoutes(ctx), paymentRoutes(ctx), ticketRoutes(ctx));
  api.use("/admin", identity, requireRole("admin"), userLimit, reportDataRoutes(ctx), adminRoutes(ctx));

  if (config.DOCS_ENABLED) app.use(docsRoutes());
  app.use("/api/v1", api);
  app.use(notFoundHandler);
  app.use(errorHandler(log));
  return app;
}
