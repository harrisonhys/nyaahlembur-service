import { Router } from "express";
import { parse } from "yaml";
import openapiYaml from "../../../openapi.yaml" with { type: "text" };

const spec = parse(openapiYaml);
const SWAGGER = "https://unpkg.com/swagger-ui-dist@5";

const html = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><title>Nyaah Lembur API</title>
<link rel="stylesheet" href="${SWAGGER}/swagger-ui.css"></head>
<body><div id="ui"></div>
<script src="${SWAGGER}/swagger-ui-bundle.js"></script>
<script src="/docs/init.js"></script></body></html>`;

const init = `window.ui = SwaggerUIBundle({ url: "/openapi.json", dom_id: "#ui", persistAuthorization: true });`;

/** Swagger UI dimuat dari CDN; hanya route dokumentasi ini yang memakai CSP longgar. */
export function docsRoutes() {
  const r = Router();
  const csp = [
    "default-src 'self'",
    "script-src 'self' https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://unpkg.com",
    "img-src 'self' data: https://unpkg.com",
    "connect-src 'self'",
  ].join("; ");
  r.get("/docs", (_req, res) => {
    res.setHeader("Content-Security-Policy", csp);
    res.type("html").send(html);
  });
  r.get("/docs/init.js", (_req, res) => {
    res.setHeader("Content-Security-Policy", csp);
    res.type("application/javascript").send(init);
  });
  r.get("/openapi.json", (_req, res) => res.json(spec));
  return r;
}
