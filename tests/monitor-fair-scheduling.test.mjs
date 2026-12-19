import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../src/migrations.mjs", import.meta.url), "utf8");
const worker = readFileSync(new URL("../workers/atlas-monitor-worker.ts", import.meta.url), "utf8");

test("migration 8 adds indexed due-time scheduling for monitors and watchlists", () => {
  assert.match(migration, /version:\s*8,\s*name:\s*"fair_monitor_scheduling"/);
  assert.match(migration, /endpoint_monitors ADD COLUMN IF NOT EXISTS next_check_at timestamptz/);
  assert.match(migration, /watchlists ADD COLUMN IF NOT EXISTS next_check_at timestamptz/);
  assert.match(migration, /endpoint_monitors_due_idx/);
  assert.match(migration, /watchlists_due_idx/);
});

test("monitor worker claims bounded due rows with SKIP LOCKED", () => {
  assert.match(worker, /endpoint_monitors WHERE next_check_at IS NULL OR next_check_at<=now\(\)/);
  assert.match(worker, /watchlists WHERE next_check_at IS NULL OR next_check_at<=now\(\)/);
  assert.equal((worker.match(/LIMIT (?:50|20) FOR UPDATE SKIP LOCKED/g) || []).length, 2);
  assert.doesNotMatch(worker, /FOR UPDATE SKIP LOCKED LIMIT/);
  assert.doesNotMatch(worker, /ORDER BY created_at ASC LIMIT (?:100|200)/);
});
