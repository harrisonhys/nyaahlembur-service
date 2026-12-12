// Pemakaian: bun scripts/release-check.ts
// Memeriksa artefak dist/, menulis SHA256SUMS, laporan ukuran, dan SBOM CycloneDX sederhana.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";
const bins = existsSync(dist) ? readdirSync(dist).filter((f) => f.startsWith("nyahlembur-linux-")) : [];
if (!bins.length) {
  console.error("Tidak ada executable di dist/. Jalankan bun run build:native:linux-x64 / linux-arm64.");
  process.exit(1);
}

const sums: string[] = [];
const sizes: string[] = [];
for (const f of bins) {
  const data = readFileSync(join(dist, f));
  sums.push(`${createHash("sha256").update(data).digest("hex")}  ${f}`);
  sizes.push(`${f}\t${(statSync(join(dist, f)).size / 1024 / 1024).toFixed(1)} MiB`);
}
writeFileSync(join(dist, "SHA256SUMS"), `${sums.join("\n")}\n`);
writeFileSync(join(dist, "size-report.txt"), `${sizes.join("\n")}\n`);

// SBOM: closure dependensi produksi dari node_modules
const seen = new Map<string, string>();
const walk = (name: string) => {
  if (seen.has(name)) return;
  const p = join("node_modules", name, "package.json");
  if (!existsSync(p)) return;
  const pkg = JSON.parse(readFileSync(p, "utf8"));
  seen.set(name, pkg.version);
  for (const d of Object.keys(pkg.dependencies ?? {})) walk(d);
};
for (const d of Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies ?? {})) walk(d);
writeFileSync(
  join(dist, "sbom.cdx.json"),
  JSON.stringify({
    bomFormat: "CycloneDX", specVersion: "1.5", version: 1,
    components: [...seen].sort().map(([name, version]) => ({ type: "library", name, version, purl: `pkg:npm/${name}@${version}` })),
  }, null, 2),
);
console.log(sums.join("\n"));
console.log(sizes.join("\n"));
console.log(`SBOM: ${seen.size} komponen produksi`);
