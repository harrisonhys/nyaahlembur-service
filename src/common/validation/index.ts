import type { Request } from "express";
import { z } from "zod";
import { AppError, validation } from "../errors/app-error.ts";

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw validation(r.error.issues.map((i) => ({ field: i.path.join(".") || undefined, reason: i.message })));
  }
  return r.data;
}

/** Body JSON; 415 bila ada body dengan content-type selain JSON. */
export function jsonBody(req: Request): unknown {
  const hasBody = Number(req.headers["content-length"] ?? 0) > 0 || req.headers["transfer-encoding"] !== undefined;
  if (hasBody && !req.is("application/json")) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type harus application/json.");
  }
  return hasBody ? req.body : {};
}

export const paginationSchema = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export function normalizeWhatsapp(input: string): string | null {
  const s = input.replace(/[\s\-().]/g, "");
  let digits: string;
  if (/^\+628\d+$/.test(s)) digits = s.slice(1);
  else if (/^628\d+$/.test(s)) digits = s;
  else if (/^08\d+$/.test(s)) digits = `62${s.slice(1)}`;
  else return null;
  return /^628\d{7,12}$/.test(digits) ? `+${digits}` : null;
}

export const whatsappSchema = z
  .string()
  .trim()
  .refine((v) => normalizeWhatsapp(v) !== null, "Nomor WhatsApp tidak valid.")
  .transform((v) => normalizeWhatsapp(v)!);

export const uuidSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "UUID tidak valid.");
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.");
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format jam harus HH:mm.");

export const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");
