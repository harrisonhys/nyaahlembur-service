import type { Database } from "bun:sqlite";
import { migrations as defaultMigrations, type Migration } from "./migration-manifest.ts";

const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");

export function runMigrations(db: Database, migrations: Migration[] = defaultMigrations) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  )`);
  const applied = new Map(
    db.query<{ version: number; checksum: string }, []>("SELECT version, checksum FROM schema_migrations").all()
      .map((r) => [r.version, r.checksum]),
  );
  const done: number[] = [];
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    const checksum = sha256(m.sql);
    const existing = applied.get(m.version);
    if (existing) {
      if (existing !== checksum) throw new Error(`Checksum migrasi ${m.version} (${m.name}) berubah.`);
      continue;
    }
    db.transaction(() => {
      db.exec(m.sql);
      db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)")
        .run(m.version, m.name, checksum, Math.floor(Date.now() / 1000));
    }).immediate();
    done.push(m.version);
  }
  return done;
}

export function isMigrated(db: Database, migrations: Migration[] = defaultMigrations) {
  try {
    const row = db.query<{ v: number | null }, []>("SELECT MAX(version) AS v FROM schema_migrations").get();
    return (row?.v ?? 0) >= Math.max(...migrations.map((m) => m.version));
  } catch {
    return false;
  }
}
