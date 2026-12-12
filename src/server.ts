import pino from "pino";
import { createApp } from "./app.ts";
import { systemClock } from "./common/clock/clock.ts";
import { FileStore } from "./common/storage/file-store.ts";
import { loadConfig } from "./config/index.ts";
import type { Ctx } from "./context.ts";
import { openDatabase } from "./database/connection.ts";
import { runMigrations } from "./database/migrate.ts";
import { createHttpAuthClient } from "./integrations/auth-client.ts";
import { startScheduler } from "./jobs/scheduler.ts";

export function serve() {
  const config = loadConfig();
  const log = pino({
    level: config.LOG_LEVEL,
    redact: ["req.headers.authorization", "*.token", "*.access_token", "*.refresh_token", "*.kode_qr"],
  });
  const db = openDatabase(config.DATABASE_PATH);
  runMigrations(db);
  const files = new FileStore(config.UPLOAD_DIR, config.MEDIA_DIR);
  files.init();
  const ctx: Ctx = {
    config, db, log, files, clock: systemClock,
    auth: createHttpAuthClient({ baseUrl: config.AUTH_BASE_URL, timeoutMs: config.AUTH_TIMEOUT_MS }),
  };
  const stopScheduler = startScheduler(ctx);
  const app = createApp(ctx);

  const server = app.listen(config.PORT, "0.0.0.0", () => log.info({ port: config.PORT }, "nyahlembur listening"));
  const shutdown = (sig: string) => {
    log.info({ sig }, "shutting down");
    stopScheduler();
    const timer = setTimeout(() => process.exit(1), 20_000);
    timer.unref();
    server.close(() => { db.close(); process.exit(0); });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
