import Busboy from "busboy";
import type { Request } from "express";
import { AppError, validation } from "../errors/app-error.ts";

export interface UploadedFile {
  filename: string;
  mime: string;
  data: Buffer;
}

/** Membaca tepat satu berkas pada field `field`, dengan batas ukuran streaming dan timeout. */
export function readSingleFile(req: Request, o: { field: string; maxBytes: number; timeoutMs?: number }): Promise<UploadedFile> {
  if (!req.is("multipart/form-data")) {
    return Promise.reject(new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type harus multipart/form-data."));
  }
  return new Promise((resolve, reject) => {
    let bb: Busboy.Busboy;
    try {
      bb = Busboy({ headers: req.headers, limits: { files: 1, fields: 0, parts: 2, fileSize: o.maxBytes, fieldNameSize: 100 } });
    } catch {
      return reject(validation([{ field: o.field, reason: "Body multipart tidak valid." }]));
    }
    let file: UploadedFile | null = null;
    let tooLarge = false;
    let settled = false;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.unpipe(bb);
      if (err) { req.resume(); return reject(err); }
      if (tooLarge) return reject(new AppError(413, "FILE_TOO_LARGE", "Ukuran berkas melebihi batas."));
      if (!file) return reject(validation([{ field: o.field, reason: "Berkas wajib diunggah." }]));
      resolve(file);
    };
    const timer = setTimeout(() => finish(new AppError(408, "REQUEST_TIMEOUT", "Unggahan terlalu lama.")), o.timeoutMs ?? 30_000);

    bb.on("file", (name, stream, info) => {
      if (name !== o.field) {
        stream.resume();
        return finish(validation([{ field: name, reason: `Field berkas harus bernama "${o.field}".` }]));
      }
      const chunks: Buffer[] = [];
      stream.on("data", (c: Buffer) => chunks.push(c));
      stream.on("limit", () => { tooLarge = true; });
      stream.on("end", () => {
        file = { filename: info.filename ?? "", mime: (info.mimeType ?? "").toLowerCase(), data: Buffer.concat(chunks) };
      });
    });
    bb.on("field", () => finish(validation([{ reason: "Field non-berkas tidak diizinkan." }])));
    bb.on("filesLimit", () => finish(validation([{ field: o.field, reason: "Hanya satu berkas diizinkan." }])));
    bb.on("partsLimit", () => finish(validation([{ reason: "Terlalu banyak bagian multipart." }])));
    bb.on("error", () => finish(validation([{ field: o.field, reason: "Body multipart tidak valid." }])));
    bb.on("close", () => finish());
    req.on("error", () => finish(validation([{ reason: "Koneksi terputus." }])));
    req.pipe(bb);
  });
}

export interface DetectedType {
  mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  ext: string;
}

const EXT: Record<string, DetectedType["mime"]> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf",
};

function sniff(b: Buffer): DetectedType["mime"] | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  return null;
}

/** Validasi ekstensi, MIME deklarasi, dan signature bytes harus saling cocok. */
export function validateFile(f: UploadedFile, allowed: DetectedType["mime"][]): DetectedType {
  if (f.data.length === 0) throw validation([{ field: "file", reason: "Berkas kosong." }]);
  const ext = f.filename.includes(".") ? f.filename.split(".").pop()!.toLowerCase() : "";
  const byExt = EXT[ext];
  const bySig = sniff(f.data);
  const unsupported = () => new AppError(415, "UNSUPPORTED_FILE_TYPE", "Tipe berkas tidak didukung.");
  if (!byExt || !bySig || byExt !== bySig || f.mime !== bySig || !allowed.includes(bySig)) throw unsupported();
  return { mime: bySig, ext: bySig === "image/jpeg" ? "jpg" : ext };
}
