import { pino } from "pino";
import { systemClock } from "../common/clock/clock.ts";
import { FileStore } from "../common/storage/file-store.ts";
import { loadConfig } from "../config/index.ts";
import type { Ctx } from "../context.ts";
import { backupDatabase } from "../database/backup.ts";
import { openDatabase } from "../database/connection.ts";

/** backup [--output-dir <dir>] */
export function backupCommand(args: string[]) {
  const i = args.indexOf("--output-dir");
  const config = loadConfig();
  const out = i >= 0 && args[i + 1] ? args[i + 1]! : config.BACKUP_DIR;
  const db = openDatabase(config.DATABASE_PATH);
  const ctx = {
    config, db, clock: systemClock, files: new FileStore(config.UPLOAD_DIR, config.MEDIA_DIR),
    log: pino({ level: "silent" }), auth: { me: async () => { throw new Error("n/a"); } },
  } as Ctx;
  try {
    console.log(`Backup selesai dan terverifikasi: ${backupDatabase(ctx, out)}`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  } finally {
    db.close();
  }
}
