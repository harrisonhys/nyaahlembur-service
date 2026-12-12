import { z } from "zod";
import { AppError, authUnavailable, forbidden, unauthenticated } from "../common/errors/app-error.ts";

export interface AuthUser {
  id: string;
  email: string | null;
  email_verified: boolean;
  name: string | null;
}

export interface AuthClient {
  me(bearer: string, requestId: string): Promise<AuthUser>;
}

const meSchema = z.object({
  data: z.object({
    user: z.object({
      id: z.string().uuid(),
      email: z.string().nullable().optional(),
      email_verified: z.boolean().optional(),
      name: z.string().nullable().optional(),
    }),
  }),
});

const MAX_RESPONSE_BYTES = 64 * 1024;

export function createHttpAuthClient(opts: { baseUrl: string; timeoutMs: number }): AuthClient {
  const url = `${opts.baseUrl}/api/v1/auth/me`;
  return {
    async me(bearer, requestId) {
      let res: Response;
      try {
        res = await fetch(url, {
          headers: { Authorization: `Bearer ${bearer}`, "X-Request-ID": requestId, Accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(opts.timeoutMs),
        });
      } catch {
        throw authUnavailable();
      }
      const text = await readLimited(res);
      let body: any = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* handled below */ }

      if (res.status === 200) {
        const parsed = meSchema.safeParse(body);
        if (!parsed.success) throw authUnavailable();
        const u = parsed.data.data.user;
        return { id: u.id, email: u.email ?? null, email_verified: u.email_verified ?? false, name: u.name ?? null };
      }
      const code: string | undefined = body?.error?.code;
      if (res.status === 401) {
        throw code === "ACCESS_TOKEN_EXPIRED"
          ? unauthenticated("ACCESS_TOKEN_EXPIRED", "Access token kedaluwarsa.")
          : unauthenticated();
      }
      if (res.status === 403 && code === "ACCOUNT_DISABLED") throw forbidden("ACCOUNT_DISABLED", "Akun dinonaktifkan.");
      if (res.status === 429) {
        const ra = res.headers.get("retry-after");
        throw new AppError(429, "RATE_LIMITED", "Terlalu banyak permintaan.", undefined,
          ra && /^\d{1,5}$/.test(ra) ? { "Retry-After": ra } : undefined);
      }
      throw authUnavailable();
    },
  };
}

async function readLimited(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) { await reader.cancel(); throw authUnavailable(); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
