import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const htmlPath = "../vendor/upstream/projects/titan-omega/index.html";
const readmePath = "../vendor/upstream/projects/titan-omega/README.md";

test("TITAN Ω remains a static local workspace with execution disabled", async () => {
  const html = await readFile(new URL(htmlPath, import.meta.url), "utf8");
  const runHandler = html.match(/document\.getElementById\(["']run-code["']\)\.addEventListener\(["']click["'],\s*\(\)\s*=>\s*\{[\s\S]*?\n\s*\}\);/);
  assert.ok(runHandler, "the code editor Run handler must remain present");
  assert.match(runHandler[0], /Execution disabled/);
  assert.doesNotMatch(runHandler[0], /new Function|\beval\s*\(|\bFunction\s*\(/);
  assert.doesNotMatch(html, /\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b|\bEventSource\b|\bsendBeacon\b|\bimportScripts\b|\bSharedWorker\b|\bnew Worker\b|navigator\.serviceWorker|document\.cookie|<iframe/i);
});

test("TITAN Ω renders terminal user input as escaped text", async () => {
  const html = await readFile(new URL(htmlPath, import.meta.url), "utf8");
  assert.match(html, /function escapeHtml\(str\)/);
  assert.match(html, /function print\(text, color = COLORS\.info\)\s*\{\s*const escaped = Utils\.escapeHtml\(text\)/);
  assert.match(html, /function printPair\(label, value[\s\S]{0,250}Utils\.escapeHtml\(label\)[\s\S]{0,150}Utils\.escapeHtml\(value\)/);
  assert.match(html, /function printInput\(cmd\)[\s\S]{0,450}Utils\.escapeHtml\(display\)/);
  assert.match(html, /node\.appendChild\(kid instanceof Node \? kid : document\.createTextNode\(String\(kid\)\)\)/);
});

test("TITAN Ω local persistence and simulated panels are disclosed", async () => {
  const html = await readFile(new URL(htmlPath, import.meta.url), "utf8");
  const readme = await readFile(new URL(readmePath, import.meta.url), "utf8");
  assert.match(html, /localStorage/);
  assert.match(readme, /not currently account-synchronized, encrypted at rest, or backed up/);
  assert.match(readme, /local simulations, not connected production services or verified live measurements/);
  assert.match(readme, /Code Editor remains available for editing, but its Run action is deliberately disabled/);
});
