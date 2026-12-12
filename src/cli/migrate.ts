import { loadConfig } from "../config/index.ts";
import { openDatabase } from "../database/connection.ts";
import { runMigrations } from "../database/migrate.ts";

export function migrateCommand() {
  const config = loadConfig();
  const db = openDatabase(config.DATABASE_PATH);
  const applied = runMigrations(db);
  console.log(applied.length ? `Migrasi diterapkan: ${applied.join(", ")}` : "Tidak ada migrasi baru.");
  db.close();
}
