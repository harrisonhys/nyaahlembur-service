import { mkdirSync, readdirSync, statSync, unlinkSync, existsSync, renameSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";

export type FileKind = "proof" | "media";

/** Penyimpanan berkas lokal. Kunci dibuat server; path selalu dikunci di bawah root. */
export class FileStore {
  constructor(
    readonly uploadDir: string,
    readonly mediaDir: string,
  ) {}

  init() {
    for (const d of [join(this.uploadDir, "proofs"), join(this.uploadDir, ".staging"), this.mediaDir, join(this.mediaDir, ".staging")]) {
      mkdirSync(d, { recursive: true, mode: 0o700 });
    }
  }

  private root(kind: FileKind) {
    return kind === "proof" ? this.uploadDir : this.mediaDir;
  }

  private path(kind: FileKind, key: string) {
    const root = resolve(this.root(kind));
    const p = resolve(root, key);
    if (!p.startsWith(root + sep)) throw new Error("storage key tidak valid");
    return p;
  }

  /** Tulis ke staging lalu rename atomik (satu filesystem). */
  put(kind: FileKind, key: string, data: Uint8Array) {
    const staging = join(this.root(kind), ".staging", crypto.randomUUID());
    writeFileSync(staging, data, { mode: 0o600 });
    renameSync(staging, this.path(kind, key));
  }

  read(kind: FileKind, key: string): Buffer | null {
    const p = this.path(kind, key);
    return existsSync(p) ? readFileSync(p) : null;
  }

  exists(kind: FileKind, key: string) {
    return existsSync(this.path(kind, key));
  }

  remove(kind: FileKind, key: string) {
    try {
      unlinkSync(this.path(kind, key));
    } catch { /* sudah tidak ada */ }
  }

  /** Daftar berkas (termasuk staging) beserta umur untuk cleanup. */
  list(kind: FileKind): { key: string; mtimeMs: number }[] {
    const root = this.root(kind);
    const dirs = kind === "proof" ? ["proofs", ".staging"] : ["", ".staging"];
    const out: { key: string; mtimeMs: number }[] = [];
    for (const d of dirs) {
      let names: string[] = [];
      try { names = readdirSync(join(root, d)); } catch { continue; }
      for (const n of names) {
        if (n === ".staging") continue;
        const full = join(root, d, n);
        try {
          const st = statSync(full);
          if (st.isFile()) out.push({ key: d ? `${d}/${n}` : n, mtimeMs: st.mtimeMs });
        } catch { /* hilang saat iterasi */ }
      }
    }
    return out;
  }

  writable(): boolean {
    try {
      const probe = join(this.uploadDir, ".staging", `.probe-${crypto.randomUUID()}`);
      writeFileSync(probe, "");
      unlinkSync(probe);
      return true;
    } catch {
      return false;
    }
  }
}
