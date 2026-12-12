import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import type { Ctx } from "../context.ts";

const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

export interface Manifest {
  created_at: string;
  files: { path: string; sha256: string; size: number }[];
}

/**
 * Snapshot konsisten: VACUUM INTO ke direktori baru, salin berkas yang dirujuk snapshot,
 * tulis manifest hash, lalu verifikasi integritas. Mengembalikan direktori backup.
 */
export function backupDatabase(ctx: Ctx, outputDir: string): string {
  const out = resolve(outputDir);
  for (const root of [ctx.files.uploadDir, ctx.files.mediaDir]) {
    if (out === root || out.startsWith(root + sep)) throw new Error("Direktori backup tidak boleh berada di dalam direktori data berkas.");
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(out, `backup-${stamp}`);
  if (existsSync(dir)) throw new Error("Tujuan backup sudah ada.");
  mkdirSync(join(dir, "files", "proofs"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "files", "media"), { recursive: true, mode: 0o700 });

  const dbFile = join(dir, "db.sqlite");
  ctx.db.query("VACUUM INTO ?").run(dbFile);

  const snap = new Database(dbFile, { readonly: true });
  try {
    const proofs = snap.query<{ k: string }, []>("SELECT bukti_storage_key AS k FROM payments").all().map((r) => r.k);
    const media = snap.query<{ k: string }, []>("SELECT storage_key AS k FROM media_assets").all().map((r) => r.k);
    for (const k of proofs) copyKey(ctx.files.uploadDir, k, join(dir, "files", "proofs"), "proofs/");
    for (const k of media) copyKey(ctx.files.mediaDir, k, join(dir, "files", "media"), "");
  } finally {
    snap.close();
  }

  const files = listFiles(dir).filter((f) => f !== "manifest.json").map((f) => ({
    path: f.split(sep).join("/"), sha256: sha(join(dir, f)), size: statSync(join(dir, f)).size,
  }));
  const manifest: Manifest = { created_at: new Date().toISOString(), files };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), { mode: 0o600 });

  const problems = verifyBackup(dir);
  if (problems.length) throw new Error(`Verifikasi backup gagal: ${problems.join("; ")}`);
  return dir;
}

function copyKey(srcRoot: string, key: string, destRoot: string, prefix: string) {
  const src = resolve(srcRoot, key);
  if (!src.startsWith(resolve(srcRoot) + sep)) throw new Error("storage key tidak valid");
  if (!existsSync(src)) throw new Error(`Berkas dirujuk snapshot tidak ditemukan: ${key}`);
  copyFileSync(src, join(destRoot, key.startsWith(prefix) ? key.slice(prefix.length) : key));
}

function listFiles(root: string, base = root): string[] {
  const out: string[] = [];
  for (const n of readdirSync(root)) {
    const p = join(root, n);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, base));
    else out.push(relative(base, p));
  }
  return out;
}

/** Periksa manifest, integrity_check, foreign_key_check, dan keberadaan berkas yang dirujuk. Mengembalikan daftar masalah. */
export function verifyBackup(dir: string): string[] {
  const problems: string[] = [];
  const mf = join(dir, "manifest.json");
  if (!existsSync(mf)) return ["manifest.json tidak ada"];
  const manifest = JSON.parse(readFileSync(mf, "utf8")) as Manifest;
  for (const f of manifest.files) {
    const p = join(dir, f.path);
    if (!existsSync(p)) problems.push(`hilang: ${f.path}`);
    else if (sha(p) !== f.sha256) problems.push(`hash berbeda: ${f.path}`);
  }
  const dbFile = join(dir, "db.sqlite");
  if (!existsSync(dbFile)) return [...problems, "db.sqlite tidak ada"];
  const db = new Database(dbFile, { readonly: true });
  try {
    const ic = db.query<{ integrity_check: string }, []>("PRAGMA integrity_check").all();
    if (ic.length !== 1 || ic[0]?.integrity_check !== "ok") problems.push("integrity_check gagal");
    if (db.query("PRAGMA foreign_key_check").all().length) problems.push("foreign_key_check gagal");
    for (const r of db.query<{ k: string }, []>("SELECT bukti_storage_key AS k FROM payments").all()) {
      if (!existsSync(join(dir, "files", r.k))) problems.push(`bukti tidak ada di backup: ${r.k}`);
    }
    for (const r of db.query<{ k: string }, []>("SELECT storage_key AS k FROM media_assets").all()) {
      if (!existsSync(join(dir, "files", "media", r.k))) problems.push(`media tidak ada di backup: ${r.k}`);
    }
  } finally {
    db.close();
  }
  return problems;
}

/** Hapus backup-* yang lebih tua dari `days` hari. */
export function pruneBackups(dir: string, days: number, nowMs: number) {
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const name of readdirSync(dir)) {
    if (!/^backup-\d{4}-\d{2}-\d{2}T/.test(name)) continue;
    const p = join(dir, name);
    if (nowMs - statSync(p).mtimeMs > days * 86400_000) { rmSync(p, { recursive: true, force: true }); n++; }
  }
  return n;
}

void dirname;
