import { loadConfig } from "../config/index.ts";
import { openDatabase } from "../database/connection.ts";
import { runMigrations } from "../database/migrate.ts";
import { seed } from "../database/seeds/seed.ts";

export function seedCommand(args: string[]) {
  const demo = args.includes("--demo");
  const config = loadConfig();
  if (demo && config.NODE_ENV === "production" && !args.includes("--force")) {
    console.error("Data demo tidak ditambahkan di produksi tanpa --force.");
    process.exit(1);
  }
  const db = openDatabase(config.DATABASE_PATH);
  runMigrations(db);
  seed(db, { demo });
  console.log(demo ? "Seed kategori + paket demo selesai." : "Seed kategori selesai.");
  db.close();
}
