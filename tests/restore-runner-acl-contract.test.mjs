import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../cloudflare/staging-restore-runner-least-privilege.sql", import.meta.url), "utf8");

test("restore ACL script uses valid dollar-quoted PL/pgSQL blocks", () => {
  assert.equal((sql.match(/DO [$]{2}/g) || []).length, 3);
  assert.equal((sql.match(/END[ \t\r\n]*[$]{2};/g) || []).length, 3);
  assert.doesNotMatch(sql, /DO [$][ \t\r\n]+BEGIN/);
});

test("restore runner is a SET-only capability limited to disposable staging", () => {
  assert.match(sql, /current_database\(\) !~\* '\(restore\|disposable\)'/);
  assert.match(sql, /current_database\(\) !~\* 'staging'/);
  assert.match(sql, /Provision atlas_restore_runner as a NOLOGIN Neon capability role/);
  assert.match(sql, /member[.]rolname='atlas_owner'/);
  assert.match(sql, /REVOKE INHERIT OPTION FOR atlas_restore_runner FROM atlas_owner/);
  assert.match(sql, /REVOKE SET OPTION FOR atlas_restore_runner FROM atlas_owner/);
  assert.match(sql, /capability_owner_bad_options<>0/);
  assert.match(sql, /capability_runtime_members<>1/);
  assert.match(sql, /ALTER ROLE atlas_restore_runtime LOGIN NOINHERIT;/);
  assert.doesNotMatch(sql, /ALTER ROLE atlas_restore_runtime[^;]*NOSUPERUSER/);
  assert.match(sql, /GRANT atlas_restore_runner TO atlas_restore_runtime WITH INHERIT FALSE, SET TRUE/);
  assert.doesNotMatch(sql, /CREATE ROLE atlas_restore_runtime/);
  assert.doesNotMatch(sql, /PASSWORD\s+'[^']+'/i);
});

test("restore runner can read and insert only the restore set without update or delete", () => {
  assert.match(sql, /GRANT SELECT ON TABLE[\s\S]*public\.release_gate_definitions,[\s\S]*public\.release_gate_evidence[\s\S]*TO atlas_restore_runner/);
  assert.match(sql, /GRANT INSERT ON TABLE[\s\S]*public\.release_gate_evidence[\s\S]*TO atlas_restore_runner/);
  assert.match(sql, /GRANT USAGE,SELECT,UPDATE ON SEQUENCE/);
  assert.match(sql, /privilege_type IN \('UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'\)/);
  assert.match(sql, /release_gate_evidence','INSERT/);
  assert.match(sql, /release_gate_definitions','INSERT/);
});
