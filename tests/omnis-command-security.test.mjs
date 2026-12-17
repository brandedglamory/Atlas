import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("apps/web/omnis-command/index.html", "utf8");

test("OMNIS Command has no implicit external API fallback", () => {
  assert.match(html, /const defaultBase=\(\)=>\{[^}]*return location\.origin\}/);
  assert.doesNotMatch(html, /omnis-api-p51m\.onrender\.com|\.vercel\.app/);
  assert.match(html, /name="atlas-omnis-allowed-origins" content=""/);
  assert.doesNotMatch(html, /href="\/sites\/titan-omega\//);
});

test("all API requests require an exact host-approved origin", () => {
  assert.match(html, /if\(!approvedTenantOrigins\.has\(u\.origin\)\)/);
  assert.match(html, /OMNIS API requests require HTTPS except for local development/);
  assert.match(html, /credentials:'omit'/);
  assert.match(html, /redirect:'error'/);
  assert.match(html, /cache:'no-store'/);
  assert.match(html, /AbortController/);
  assert.match(html, /tenantEpoch!==state\.tenantEpoch/);
});

test("operator UI does not persist credentials or render untrusted HTML", () => {
  assert.doesNotMatch(html, /localStorage|sessionStorage|\.innerHTML\s*=|\beval\s*\(|new Function\s*\(/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<meta name="atlas-omnis-allowed-origins" content="">/);
});

test("inline application script parses and no third-party script is loaded", () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
  assert.ok(scripts.length > 0, "inline app script exists");
  for (const source of scripts) new Function(source);
});
