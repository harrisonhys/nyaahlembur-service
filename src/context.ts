import type { Database } from "bun:sqlite";
import type { Logger } from "pino";
import type { Clock } from "./common/clock/clock.ts";
import type { FileStore } from "./common/storage/file-store.ts";
import type { Config } from "./config/index.ts";
import type { AuthClient } from "./integrations/auth-client.ts";

export interface Ctx {
  config: Config;
  db: Database;
  clock: Clock;
  auth: AuthClient;
  files: FileStore;
  log: Logger;
}

export interface Actor {
  id: string;
}
