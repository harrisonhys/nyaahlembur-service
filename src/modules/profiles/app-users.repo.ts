import type { Database } from "bun:sqlite";

export interface AppUser {
  id: string;
  auth_issuer: string;
  auth_user_id: string;
  nama_lengkap: string | null;
  no_whatsapp: string | null;
  role: "wisatawan" | "admin";
  is_active: number;
}

/** Upsert atomik; tidak menimpa profil yang sudah ada. */
export function findOrCreateAppUser(
  db: Database,
  issuer: string,
  authUserId: string,
  initialName: string | null,
  now = Math.floor(Date.now() / 1000),
): AppUser {
  db.query(
    `INSERT INTO app_users (id, auth_issuer, auth_user_id, nama_lengkap, role, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'wisatawan', 1, ?, ?)
     ON CONFLICT (auth_issuer, auth_user_id) DO NOTHING`,
  ).run(crypto.randomUUID(), issuer, authUserId, initialName, now, now);
  // Akun yang dibuat lewat provision-admin belum punya nama: isi sekali dari auth, tidak menimpa pilihan pengguna.
  if (initialName) {
    db.query("UPDATE app_users SET nama_lengkap = ?, updated_at = ? WHERE auth_issuer = ? AND auth_user_id = ? AND nama_lengkap IS NULL")
      .run(initialName, now, issuer, authUserId);
  }
  return db
    .query<AppUser, [string, string]>("SELECT * FROM app_users WHERE auth_issuer = ? AND auth_user_id = ?")
    .get(issuer, authUserId)!;
}
