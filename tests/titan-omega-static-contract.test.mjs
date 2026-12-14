import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../apps/web/titan-omega/index.html", import.meta.url), "utf8");
const readme = await readFile(new URL("../apps/web/titan-omega/README.md", import.meta.url), "utf8");

test("TITAN Omega is visibly marked as a private local simulation workspace", () => {
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.match(html, /<title>ATLAS · TITAN Ω<\/title>/);
  assert.match(html, /LOCAL · SIMULATED/);
  assert.match(html, /Browser-local workspace only/);
  assert.match(html, /No account sync or encryption at rest/);
  assert.match(readme, /localStorage/);
  assert.match(readme, /not currently account-synchronized, encrypted at rest, or backed up/);
  assert.match(readme, /local simulations/);
});

test("TITAN Omega cannot execute arbitrary code in the page origin", () => {
  assert.match(html, /Execution disabled: source is editable but is not run in the TITAN Ω page context/);
  assert.doesNotMatch(html, /new Function\(codeToRun\)/);
  assert.doesNotMatch(html, /\beval\s*\(/);
  assert.match(readme, /Run action is deliberately disabled/);
  assert.match(readme, /virtual filesystem and command simulator/);
});

test("TITAN Omega has no third-party scripts, font CDN or live service transport", () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.doesNotMatch(html, /WebSocket|XMLHttpRequest/);
  assert.doesNotMatch(html, /https:\/\//);
});

test("TITAN Markdown renderers enforce URL and origin boundaries", () => {
  assert.equal((html.match(/function safeMarkdownUrl\(raw, image = false\)/g) || []).length, 2);
  assert.equal((html.match(/if \(parsed\.username \|\| parsed\.password\) return null;/g) || []).length, 2);
  assert.equal((html.match(/if \(parsed\.protocol !== "https:" && parsed\.origin !== window\.location\.origin\) return null;/g) || []).length, 2);
  assert.match(html, /referrerpolicy="no-referrer"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test("TITAN workspace import is atomic and rejects untrusted structures", () => {
  assert.match(html, /Array\.isArray\(data\)/);
  assert.match(html, /Object\.getPrototypeOf\(data\)/);
  assert.match(html, /Object\.prototype\.hasOwnProperty\.call\(this\._state, k\)/);
  assert.match(html, /serialized\.length > 1500000/);
  assert.match(html, /const updates = new Map\(\)/);
  assert.match(html, /if \(!this\._saveNow\(\)\)/);
  assert.match(html, /Workspace file is invalid, unsupported, too large, or could not be saved\./);
  assert.doesNotMatch(html, /EventBus\.emit\("workspace:import", \{ data \}\)/);
});
