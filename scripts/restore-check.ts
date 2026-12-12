// Pemakaian: bun scripts/restore-check.ts <direktori-backup>
import { verifyBackup } from "../src/database/backup.ts";

const dir = process.argv[2];
if (!dir) {
  console.error("Pemakaian: bun scripts/restore-check.ts <direktori-backup>");
  process.exit(2);
}
const problems = verifyBackup(dir);
if (problems.length) {
  console.error(`Backup TIDAK valid:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("Backup valid: manifest, integrity_check, foreign_key_check, dan berkas rujukan lolos.");
