import type { Database } from "bun:sqlite";
import type { RequestHandler } from "express";
import { forbidden, unauthenticated } from "../common/errors/app-error.ts";
import type { AuthClient, AuthUser } from "../integrations/auth-client.ts";
import { findOrCreateAppUser, type AppUser } from "../modules/profiles/app-users.repo.ts";

declare global {
  namespace Express {
    interface Locals {
      requestId: string;
      principal?: AppUser;
      authUser?: AuthUser;
    }
  }
}

const MAX_TOKEN_LEN = 4096;

export function requireIdentity(deps: { db: Database; auth: AuthClient; issuer: string }): RequestHandler {
  return async (req, res, next) => {
    try {
      const header = req.headers.authorization;
      const m = typeof header === "string" ? /^Bearer ([^\s,]+)$/.exec(header) : null;
      const token = m?.[1];
      if (!token || token.length > MAX_TOKEN_LEN) throw unauthenticated();

      // Tidak ada transaksi SQLite terbuka selama menunggu jaringan.
      const user = await deps.auth.me(token, res.locals.requestId);
      const principal = findOrCreateAppUser(deps.db, deps.issuer, user.id, user.name);
      if (!principal.is_active) throw forbidden("ACCOUNT_DISABLED", "Akun dinonaktifkan.");

      res.locals.principal = principal;
      res.locals.authUser = user;
      res.setHeader("Cache-Control", "no-store");
      next();
    } catch (e) {
      next(e);
    }
  };
}
