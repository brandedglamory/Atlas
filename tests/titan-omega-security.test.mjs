import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("apps/web/titan-omega/index.html", "utf8");
const app = fs.readFileSync("apps/web/titan-omega/app.js", "utf8");
const css = fs.readFileSync("apps/web/titan-omega/style.css", "utf8");
const headers = fs.readFileSync("apps/web/titan-omega/_headers", "utf8");
const readme = fs.readFileSync("apps/web/titan-omega/README.md", "utf8");
const license = fs.readFileSync("apps/web/titan-omega/LICENSE", "utf8");
const provenance = JSON.parse(fs.readFileSync("apps/web/titan-omega/UPSTREAM_PROVENANCE.json", "utf8"));
const manifest = JSON.parse(fs.readFileSync("apps/web/titan-omega/candidate-manifest.json", "utf8"));
const sanitizerSource = fs.readFileSync("apps/web/titan-omega/terminal-sanitizer.js", "utf8");
const arithmeticSource = fs.readFileSync("apps/web/titan-omega/safe-arithmetic.js", "utf8");

test("TITAN is visibly disclosed as a local simulation with browser-only storage", () => {
  assert.match(html, /LOCAL SIMULATION · BROWSER ONLY/);
  assert.match(html, /Local Simulation · No Live Data or Services/);
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.match(readme, /localStorage/);
  assert.match(readme, /not encrypted/);
  assert.match(readme, /not synchronized/);
  assert.match(license, /MIT License/);
  assert.equal(provenance.license, "MIT");
  assert.equal(provenance.original_project_repository, "Leonydis138/Titan");
  assert.equal(manifest.license, "MIT");
  assert.equal(manifest.deployment_enabled, false);
});

test("TITAN has no inline scripts, third-party fonts, or network API capability", () => {
  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)[^>]*>/i);
  assert.match(html, /src="\.\/terminal-sanitizer\.js"/);
  assert.match(html, /src="\.\/safe-arithmetic\.js"/);
  assert.match(html, /src="\.\/app\.js"/);
  assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.doesNotMatch(app, /\bfetch\s*\(|WebSocket|new Worker|serviceWorker/);
  assert.doesNotMatch(app, /\bFunction\s*\(|\beval\s*\(/);
});

test("static host CSP allows only same-origin scripts and denies network connections", () => {
  assert.match(headers, /script-src 'self'/);
  assert.match(headers, /script-src-attr 'none'/);
  assert.doesNotMatch(headers, /script-src[^;]*unsafe-inline/);
  assert.match(headers, /connect-src 'none'/);
  assert.match(headers, /object-src 'none'/);
  assert.match(headers, /frame-ancestors 'none'/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
});

test("terminal sanitizer preserves safe spans and escapes injected elements", () => {
  const sandbox = { window: {} };
  new Function("window", sanitizerSource)(sandbox.window);
  const sanitize = sandbox.window.TitanTerminalSanitizer.sanitizeTerminalHtml;
  const clean = sanitize('<span style="color:rgba(87,217,196,1)">safe</span><img src=x onerror=alert(1)><script>alert(1)</script>');
  assert.match(clean, /<span style="color:rgba\(87,217,196,1\)">safe<\/span>/);
  assert.doesNotMatch(clean, /<img\b|<script\b|<span[^>]*\bonerror\s*=/i);
  assert.match(clean, /&lt;img/);
  assert.match(clean, /&lt;script/);
  assert.doesNotMatch(app, /line\.innerHTML\s*=\s*html/);
  assert.match(app, /TitanTerminalSanitizer\.sanitizeTerminalHtml\(html\)/);
});

test("calculators use bounded arithmetic parsing without dynamic code evaluation", () => {
  const sandbox = { window: {} };
  new Function("window", arithmeticSource)(sandbox.window);
  const calculate = sandbox.window.TitanSafeArithmetic.evaluateArithmetic;
  assert.equal(calculate("2+2"), 4);
  assert.equal(calculate("(3+4)*2"), 14);
  assert.equal(calculate("2^3^2"), 512);
  assert.throws(() => calculate("1/0"), /Division by zero/);
  assert.throws(() => calculate("2^13"), /Exponent limit/);
  assert.throws(() => calculate("1;alert(1)"), /Only numbers and arithmetic operators/);
  assert.throws(() => calculate("1e9"), /Only numbers and arithmetic operators/);
  assert.match(app, /TitanSafeArithmetic\.evaluateArithmetic\(expr\)/);
  assert.match(app, /TitanSafeArithmetic\.evaluateArithmetic\(display\)/);
  assert.doesNotMatch(app, /\bFunction\s*\(|\beval\s*\(/);
});

test("all extracted application assets parse", () => {
  new Function(app);
  assert.ok(css.length > 90000);
});
