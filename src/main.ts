export {};
const [cmd, ...args] = process.argv.slice(2);

switch (cmd) {
  case "serve":
    (await import("./server.ts")).serve();
    break;
  case "migrate":
    (await import("./cli/migrate.ts")).migrateCommand();
    break;
  case "seed":
    (await import("./cli/seed.ts")).seedCommand(args);
    break;
  case "provision-admin":
    (await import("./cli/provision-admin.ts")).provisionAdminCommand(args);
    break;
  case "backup":
    (await import("./cli/backup.ts")).backupCommand(args);
    break;
  case "healthcheck":
    await (await import("./cli/healthcheck.ts")).healthcheckCommand();
    break;
  default:
    console.error("Pemakaian: nyahlembur <serve|migrate|seed [--demo]|provision-admin|backup|healthcheck>");
    process.exit(2);
}
