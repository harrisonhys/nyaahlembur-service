import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const doc: any = parse(readFileSync(new URL("../../openapi.yaml", import.meta.url), "utf8"));

describe("openapi.yaml", () => {
  test("struktur valid, operationId unik, semua $ref terselesaikan", () => {
    expect(doc.openapi).toBe("3.0.3");
    const ids: string[] = [];
    for (const [path, item] of Object.entries<any>(doc.paths)) {
      expect(path.startsWith("/")).toBe(true);
      for (const [m, op] of Object.entries<any>(item)) {
        expect(["get", "post", "put", "patch", "delete"]).toContain(m);
        expect(op.operationId).toBeTruthy();
        expect(Object.keys(op.responses).length).toBeGreaterThan(0);
        ids.push(op.operationId);
        for (const name of [...path.matchAll(/\{(\w+)\}/g)].map((x) => x[1])) {
          const declared = [...(item.parameters ?? []), ...(op.parameters ?? [])].some((p: any) => resolve(p).name === name);
          expect(declared).toBe(true);
        }
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
    const refs: string[] = [];
    JSON.stringify(doc, (_k, v) => { if (typeof v === "object" && v && "$ref" in v) refs.push(v.$ref); return v; });
    for (const r of refs) expect(resolveRef(r)).toBeDefined();
  });
});

function resolveRef(ref: string) {
  return ref.replace(/^#\//, "").split("/").reduce((o: any, k) => o?.[k], doc);
}
function resolve(p: any) { return p.$ref ? resolveRef(p.$ref) : p; }
