import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isVerifiedBackupSuccess } from "./atlas-staging-backup-trigger.mjs";

const config = JSON.parse(fs.readFileSync("cloudflare/wrangler.atlas-staging-backup-trigger.jsonc", "utf8"));
const source = fs.readFileSync("cloudflare/atlas-staging-backup-trigger.mjs", "utf8");

test("backup trigger is staging-only, non-public, and temporarily scheduled every five minutes", () => {
  assert.equal(config.name, "atlas-staging-backup-trigger");
  assert.equal(config.workers_dev, false);
  assert.deepEqual(config.triggers.crons, ["*/5 * * * *"]);
  assert.equal(config.vars.ATLAS_BACKUP_TRIGGER_URL, "https://atlas-staging-app.onrender.com/internal/staging/backup");
  assert.equal(config.vars.ATLAS_BACKUP_TRIGGER_ENABLED, "true");
  assert.equal(config.observability.enabled, true);
  assert.equal(config.observability.redact_query_string, true);
  assert.match(source, /ATLAS_BACKUP_TRIGGER_ENABLED !== "true"/);
  assert.doesNotMatch(JSON.stringify(config), /production|secret|token/i);
});

test("scheduled handler awaits the backup and fetch always returns 404", () => {
  assert.match(source, /async scheduled\(controller, env\)/);
  assert.match(source, /return await runBackup\(env, controller\.scheduledTime\)/);
  assert.match(source, /ATLAS backup trigger invoked/);
  assert.doesNotMatch(source, /ctx\.waitUntil/);
  assert.match(source, /async fetch\(\)\s*\{\s*return new Response\("Not found", \{ status: 404 \}\);\s*\}/);
  const fetchBlock = source.match(/async fetch\(\)[\s\S]*?\n \}/)?.[0] || "";
  assert.doesNotMatch(fetchBlock, /runBackup|ATLAS_BACKUP_TRIGGER_SECRET|await fetch\s*\(/);
});

test("scheduled backup uses HTTPS, exact Render host/path, bearer secret, and rejects redirects", () => {
  assert.match(source, /url\.protocol !== "https:"/);
  assert.match(source, /url\.hostname !== "atlas-staging-app\.onrender\.com"/);
  assert.match(source, /url\.pathname !== "\/internal\/staging\/backup"/);
  assert.match(source, /"Authorization": "Bearer " \+ token/);
  assert.match(source, /redirect: "manual"/);
  assert.match(source, /45000/);
});

test("only a successful response with verified=true is accepted", () => {
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "success", verified: true }), true);
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "success", verified: false }), false);
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "skipped", verified: true }), false);
  assert.equal(isVerifiedBackupSuccess({ ok: false }, { status: "success", verified: true }), false);
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "failed", verified: false }), false);
});
