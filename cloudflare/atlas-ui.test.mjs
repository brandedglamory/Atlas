import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./atlas-ui/", import.meta.url);
const html = await readFile(new URL("index.html", root), "utf8");
const app = await readFile(new URL("app.js", root), "utf8");
const headers = await readFile(new URL("_headers", root), "utf8");

test("staging dashboard is served from the same origin as the live API", () => {
  assert.match(html, /ATLAS \\| Global Intelligence Command/);
  assert.match(html, /Generate evidence-based briefing/);
  assert.match(html, /AI-generated analysis can be wrong/);
  for (const endpoint of ["/api/system/health", "/api/system/ingestion", "/api/ai/briefing", "/api/intelligence/earthquakes", "/api/intelligence/natural-events", "/api/intelligence/news", "/api/knowledge/graph"]) {
    assert.ok(app.includes(endpoint), "missing live endpoint " + endpoint);
  }
  assert.match(app, /redirect:"error"/);
});

test("dashboard validates every external source link before assigning href", () => {
  assert.match(app, /function safeExternalUrl\(value\)/);
  assert.match(app, /url\.protocol!==\"https:\"&&url\.protocol!==\"http:\"/);
  assert.match(app, /url\.username\|\|url\.password/);
  for (const source of ["q.url", "e.url", "n.url", "n.sourceUrl", "source.url"]) assert.ok(app.includes("safeExternalUrl("+source+")"), "unsafe link assignment for "+source);
  assert.doesNotMatch(app, /(?:a|link)\.href=(?:q|e|n|source)\.(?:url|sourceUrl)/);
});

test("dashboard reports missing source data honestly and does not seed demo metrics", () => {
  assert.match(app, /No values are substituted/);
  assert.match(app, /No headlines are fabricated/);
  assert.match(app, /No verified graph records have been ingested/);
  assert.doesNotMatch(app, /demoData|fakeData|mockData|sampleEvents/i);
});

test("dashboard JavaScript parses before deployment", () => {
  assert.doesNotThrow(() => new Function(app));
});

test("dashboard requires fresh GDACS coverage while preserving NASA degraded status", () => {
  assert.match(app, /const required=\["usgs","gdacs"\]/);
  assert.match(app, /source\.sourceKey==="nasa-eonet"/);
  assert.match(app, /nasaCheck\?\.ok===true/);
});

test("dashboard identifies Google News RSS as a separate GDELT fallback", () => {
  assert.match(app, /newsProvider=data\.news\?\.provider\|\|"GDELT"/);
  assert.match(app, /newsProvider==="GDELT"\?"AVAILABLE":"RSS FALLBACK"/);
  assert.match(app, /Google News RSS unavailable/);
});

test("dashboard labels and maps GDACS natural-event fallback records", () => {
  assert.match(app, /eventProvider=data\.events\?\.provider\|\|"NASA EONET"/);
  assert.match(app, /item\.coordinates&&Number\.isFinite/);
  assert.match(app, /provider==="GDACS"/);
  assert.match(app, /safeExternalUrl\(e\.url\)/);
});

test("dashboard marks old ingestion records stale instead of showing false availability", () => {
  assert.match(app, /INGESTION_FRESHNESS_LIMIT_MS=10\*60\*1000/);
  assert.match(app, /Date.parse\(value\|\|""\)/);
  assert.match(app, /now-timestamp<=INGESTION_FRESHNESS_LIMIT_MS/);
  assert.match(app, /runFresh/);
  assert.match(app, /checksFresh/);
  assert.match(app, /"STALE"/);
  assert.match(app, /"DEGRADED"/);
  assert.match(app, /"FRESH"/);
});

test("static dashboard headers restrict content and browser permissions", () => {
  assert.match(headers, /Content-Security-Policy/);
  assert.match(headers, /frame-ancestors 'none'/);
  assert.match(headers, /Permissions-Policy: geolocation=\(\), camera=\(\), microphone=\(\)/);
  assert.match(headers, /X-Frame-Options: DENY/);
  assert.match(headers, /X-Robots-Tag: noindex, nofollow/);
});

test("dashboard external URL validator rejects script schemes and credential-bearing URLs", () => {
  const start = app.indexOf("function safeExternalUrl(value){");
  const end = app.indexOf("\n", start);
  const definition = start >= 0 && end > start ? app.slice(start, end + 1) : null;
  assert.ok(definition, "safeExternalUrl helper is present");
  const safeExternalUrl = new Function(definition + "; return safeExternalUrl;")();
  assert.equal(safeExternalUrl("javascript:alert(1)"), null);
  assert.equal(safeExternalUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(safeExternalUrl("https://user:pass@example.com/article"), null);
  assert.equal(safeExternalUrl("https://example.com/article"), "https://example.com/article");
  assert.equal(safeExternalUrl("http://example.com/article"), "http://example.com/article");
});
