// Pemakaian: bun scripts/bench-read.ts
// Ukur latensi endpoint baca (20 request bersamaan) dengan Auth Service tiruan di loopback.
// Hasil hanya berlaku untuk mesin dan dataset ini; bukan bukti target PRD.
import pino from "pino";
import { createApp } from "../src/app.ts";
import { systemClock } from "../src/common/clock/clock.ts";
import { FileStore } from "../src/common/storage/file-store.ts";
import { loadConfig } from "../src/config/index.ts";
import { openDatabase } from "../src/database/connection.ts";
import { runMigrations } from "../src/database/migrate.ts";
import { seed } from "../src/database/seeds/seed.ts";

const auth = Bun.serve({ port: 0, fetch: () => Response.json({ data: { user: { id: "2be3064a-3abe-4d78-8d26-37dd774837d0", email: "b@example.com", email_verified: true, name: "Bench" } } }) });
const config = loadConfig({ AUTH_BASE_URL: `http://127.0.0.1:${auth.port}`, AUTH_ISSUER_ID: "bench", NODE_ENV: "test", UPLOAD_DIR: "/tmp/nl-bench/up", MEDIA_DIR: "/tmp/nl-bench/media" });
const db = openDatabase(":memory:");
runMigrations(db);
seed(db, { demo: true });
const files = new FileStore(config.UPLOAD_DIR, config.MEDIA_DIR);
files.init();
const { createHttpAuthClient } = await import("../src/integrations/auth-client.ts");
const app = createApp({ config, db, files, clock: systemClock, log: pino({ level: "silent" }), auth: createHttpAuthClient({ baseUrl: config.AUTH_BASE_URL, timeoutMs: 2000 }) }, { rateLimits: false });
const server = app.listen(0);
const port = (server.address() as { port: number }).port;

async function run(name: string, path: string, headers: Record<string, string> = {}) {
  const lat: number[] = [];
  let errors = 0;
  const worker = async () => {
    for (let i = 0; i < 100; i++) {
      const t = performance.now();
      const r = await fetch(`http://127.0.0.1:${port}/api/v1${path}`, { headers });
      await r.arrayBuffer();
      lat.push(performance.now() - t);
      if (!r.ok) errors++;
    }
  };
  await Promise.all(Array.from({ length: 20 }, worker));
  lat.sort((a, b) => a - b);
  const q = (p: number) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))]!.toFixed(1);
  console.log(`${name.padEnd(22)} n=${lat.length} err=${errors} p50=${q(0.5)}ms p95=${q(0.95)}ms p99=${q(0.99)}ms`);
}
console.log(`Bun ${Bun.version}, SQLite ${db.query<{ v: string }, []>("select sqlite_version() v").get()!.v}, ${process.platform}/${process.arch}`);
await run("GET /packages", "/packages");
await run("GET /home (auth)", "/home", { Authorization: "Bearer x" });
server.close();
auth.stop();
