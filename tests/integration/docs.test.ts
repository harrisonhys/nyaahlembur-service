import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { makeEnv } from "../helpers.ts";

describe("Swagger UI", () => {
  test("/docs, /openapi.json aktif; nonaktif bila DOCS_ENABLED=false", async () => {
    const e = makeEnv();
    const { default: request } = await import("supertest");
    const html = await request(e.app).get("/docs").expect(200);
    expect(html.headers["content-security-policy"]).toContain("unpkg.com");
    expect(html.text).toContain("swagger-ui");
    await request(e.app).get("/docs/init.js").expect(200);
    const spec = await request(e.app).get("/openapi.json").expect(200);
    expect(spec.body.openapi).toBe("3.0.3");
    expect(Object.keys(spec.body.paths).length).toBeGreaterThan(25);
    e.cleanup();
    const off = makeEnv({ DOCS_ENABLED: "false" });
    await request(off.app).get("/docs").expect(404);
    off.cleanup();
  });
});

describe("REST client file", () => {
  test("setiap operasi di openapi.yaml punya request di http/nyaahlembur.http", () => {
    const doc: any = parse(readFileSync(new URL("../../openapi.yaml", import.meta.url), "utf8"));
    const http = readFileSync(new URL("../../http/nyaahlembur.http", import.meta.url), "utf8");
    const norm = (p: string) => p.replace(/\{\{[^}]+\}\}/g, "{}").replace(/\{[^}]+\}/g, "{}").replace(/[?].*$/, "");
    const have = new Set<string>();
    for (const m of http.matchAll(/^(GET|POST|PUT|PATCH|DELETE) \{\{baseUrl\}\}(\S+)/gm)) have.add(`${m[1]} ${norm(m[2]!)}`);
    const missing: string[] = [];
    for (const [path, item] of Object.entries<any>(doc.paths)) {
      for (const method of Object.keys(item)) {
        if (!have.has(`${method.toUpperCase()} ${norm(path)}`)) missing.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
