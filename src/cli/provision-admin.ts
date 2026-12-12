import { audit, immediate } from "../common/db.ts";
import { uuidSchema } from "../common/validation/index.ts";
import { loadConfig } from "../config/index.ts";
import { openDatabase } from "../database/connection.ts";
import { runMigrations } from "../database/migrate.ts";

/** provision-admin --auth-user-id <uuid auth> [--revoke] */
export function provisionAdminCommand(args: string[]) {
  const i = args.indexOf("--auth-user-id");
  const authUserId = i >= 0 ? args[i + 1] : undefined;
  if (!authUserId || !uuidSchema.safeParse(authUserId).success) {
    console.error("Pemakaian: provision-admin --auth-user-id <uuid> [--revoke]");
    process.exit(2);
  }
  const role = args.includes("--revoke") ? "wisatawan" : "admin";
  const config = loadConfig();
  const db = openDatabase(config.DATABASE_PATH);
  runMigrations(db);
  immediate(db, () => {
    const now = Math.floor(Date.now() / 1000);
    db.query(
      `INSERT INTO app_users (id, auth_issuer, auth_user_id, role, is_active, created_at, updated_at) VALUES (?,?,?,?,1,?,?)
       ON CONFLICT (auth_issuer, auth_user_id) DO NOTHING`,
    ).run(crypto.randomUUID(), config.AUTH_ISSUER_ID, authUserId, "wisatawan", now, now);
    const u = db.query<{ id: string; role: string }, [string, string]>(
      "SELECT id, role FROM app_users WHERE auth_issuer = ? AND auth_user_id = ?",
    ).get(config.AUTH_ISSUER_ID, authUserId)!;
    db.query("UPDATE app_users SET role = ?, updated_at = ? WHERE id = ?").run(role, now, u.id);
    audit(db, { actorId: u.id, action: "role.provision", targetType: "app_user", targetId: u.id,
      before: { role: u.role }, after: { role, via: "cli" }, requestId: "cli", now });
  });
  console.log(`Role ${role} diterapkan untuk auth user ${authUserId}.`);
  db.close();
}
