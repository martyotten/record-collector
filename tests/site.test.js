// Checks on the page and its Static Web Apps config: sign-in rules, headers,
// and that nothing in the page could hold or ask for an API key.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const config = JSON.parse(read("app/staticwebapp.config.json"));

test("every page and API route needs the collector role", () => {
  const byRoute = Object.fromEntries(config.routes.map((r) => [r.route, r]));
  assert.deepEqual(byRoute["/api/*"].allowedRoles, ["collector"]);
  assert.deepEqual(byRoute["/*"].allowedRoles, ["collector"]);
  // The catch-all must come last, after the few public files.
  assert.equal(config.routes.at(-1).route, "/*");
  const publicRoutes = config.routes.filter((r) => (r.allowedRoles || []).includes("anonymous")).map((r) => r.route);
  assert.deepEqual(publicRoutes.sort(), ["/403.html", "/app.css", "/favicon.svg"]);
  assert.equal(byRoute["/.auth/login/github"].statusCode, 404);
});

test("signed-out visitors go to Microsoft sign-in", () => {
  assert.match(config.responseOverrides["401"].redirect, /^\/\.auth\/login\/aad/);
});

test("the CSP allows no inline script and only our own API", () => {
  const csp = config.globalHeaders["Content-Security-Policy"];
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /connect-src 'self';/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
});

test("the CSP lets the page preview covers from the hosts the API can fetch", () => {
  const csp = config.globalHeaders["Content-Security-Policy"];
  for (const host of ["https://coverartarchive.org", "https://*.archive.org", "https://*.mzstatic.com", "https://*.dzcdn.net"]) {
    assert.ok(csp.includes(host), host);
  }
});

test("the page has no inline script or style", () => {
  const html = read("app/index.html");
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\sstyle=/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
});

test("nothing in the page mentions an API key", () => {
  for (const f of ["app/index.html", "app/app.js"]) {
    const text = read(f);
    assert.doesNotMatch(text, /api[ _-]?key|anthropic\.com|sk-ant-/i, f);
  }
});

test("the API runtime is a supported Node version", () => {
  assert.equal(config.platform.apiRuntime, "node:22");
});

test("the wish list adds through a lookup and moves items with one call", () => {
  const html = read("app/index.html");
  const form = /<form id="wish-form"[\s\S]*?<\/form>/.exec(html)[0];
  assert.match(form, /Look up album/);
  assert.doesNotMatch(form, /name="notes"/);
  assert.match(html, /id="wish-review"/);
  const js = read("app/app.js");
  assert.match(js, /wishlist\/\$\{encodeURIComponent\(w\.id\)\}\/got/);
  assert.match(js, /primary: "wish"/);
});
