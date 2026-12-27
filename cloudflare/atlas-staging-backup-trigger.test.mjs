import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isVerifiedBackupSuccess } from "./atlas-staging-backup-trigger.mjs";

const config = JSON.parse(fs.readFileSync("cloudflare/wrangler.atlas-staging-backup-trigger.jsonc", "utf8"));
const source = fs.readFileSync("cloudflare/atlas-staging-backup-trigger.mjs", "utf8");

test("backup trigger is staging-only, non-public, and scheduled daily", () => {
  assert.equal(config.name, "atlas-staging-backup-trigger");
  assert.equal(config.workers_dev, false);
  assert.deepEqual(config.triggers.crons, ["0 3 * * *"]);
  assert.equal(config.vars.ATLAS_BACKUP_TRIGGER_URL, "https://atlas-staging-app.onrender.com/internal/staging/backup");
  assert.equal(config.vars.ATLAS_BACKUP_TRIGGER_ENABLED, "true");
  assert.equal(config.observability.enabled, true);
  assert.equal(config.observability.redact_query_string, true);
  assert.match(source, /ATLAS_BACKUP_TRIGGER_ENABLED !== "true"/);
  assert.doesNotMatch(JSON.stringify(config), /production|secret|token/i);
});

test("only the scheduled handler can invoke the backup; fetch always returns 404", () => {
  assert.match(source, /async scheduled\(controller, env, ctx\)/);
  assert.match(source, /ctx\.waitUntil\(runBackup\(env, controller\.scheduledTime\)\)/);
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
  assert.match(source, /REQUEST_TIMEOUT_MS = 120000/);
  assert.match(source, /RETRY_DELAYS_MS = \[5000, 15000\]/);
  assert.match(source, /attempt < 3/);
  assert.match(source, /RETRYABLE_STATUSES = new Set\(\[409, 502, 503, 504\]\)/);
});

test("only a successful response with verified=true is accepted", () => {
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "success", verified: true }), true);
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "success", verified: false }), false);
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "skipped", verified: true }), false);
  assert.equal(isVerifiedBackupSuccess({ ok: false }, { status: "success", verified: true }), false);
  assert.equal(isVerifiedBackupSuccess({ ok: true }, { status: "failed", verified: false }), false);
});
