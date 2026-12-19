import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../cloudflare/staging-release-evidence-runtime-least-privilege.sql", import.meta.url), "utf8");

test("release evidence writer is a single-purpose SET-only capability", () => {
  assert.match(sql, /CREATE ROLE atlas_release_evidence_writer NOLOGIN/);
  assert.match(sql, /ALTER ROLE atlas_release_evidence_runtime LOGIN NOINHERIT/);
  assert.match(sql, /ALTER ROLE atlas_release_evidence_owner NOLOGIN NOINHERIT/);
  assert.match(sql, /GRANT atlas_release_evidence_writer TO atlas_release_evidence_runtime WITH INHERIT FALSE, SET TRUE/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.release_gate_definitions, public\.release_gate_evidence/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.atlas_record_release_gate_evidence/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.atlas_record_release_gate_evidence/);
  assert.doesNotMatch(sql, /CREATE ROLE atlas_release_evidence_runtime/);
  assert.doesNotMatch(sql, /PASSWORD\s+'[^']+'/i);
});

test("release evidence function enforces identity, manifest type, immutable references and bounded expiry", () => {
  assert.match(sql, /session_user\s*<>\s*'atlas_release_evidence_runtime'/);
  assert.match(sql, /current_user\s*<>\s*'atlas_release_evidence_owner'/);
  assert.match(sql, /p_evidence_type\s*<>\s*gate\.evidence_type/);
  assert.match(sql, /p_commit_sha\s*!~\s*'\^\[0-9a-f\]\{40\}\
  assert.match(sql, /p_evidence_digest\s*!~\s*'\^\[0-9a-f\]\{64\}\
  assert.match(sql, /make_interval\(secs=>gate\.validity_seconds\)/);
  assert.match(sql, /p_details \?\| ARRAY\['password','secret','token','credential','database_url','api_key','authorization'\]/);
  assert.match(sql, /ON CONFLICT\(manifest_version,gate_id,commit_sha,run_ref\) DO NOTHING/);
});
/);
  assert.match(sql, /p_evidence_digest !~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.match(sql, /make_interval\(secs=>gate\.validity_seconds\)/);
  assert.match(sql, /p_details \?\| ARRAY\['password','secret','token','credential','database_url','api_key','authorization'\]/);
  assert.match(sql, /ON CONFLICT\(manifest_version,gate_id,commit_sha,run_ref\) DO NOTHING/);
});
/);
  assert.match(sql, /make_interval\(secs=>gate\.validity_seconds\)/);
  assert.match(sql, /p_details \?\| ARRAY\['password','secret','token','credential','database_url','api_key','authorization'\]/);
  assert.match(sql, /ON CONFLICT\(manifest_version,gate_id,commit_sha,run_ref\) DO NOTHING/);
});
/);
  assert.match(sql, /p_evidence_digest !~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.match(sql, /make_interval\(secs=>gate\.validity_seconds\)/);
  assert.match(sql, /p_details \?\| ARRAY\['password','secret','token','credential','database_url','api_key','authorization'\]/);
  assert.match(sql, /ON CONFLICT\(manifest_version,gate_id,commit_sha,run_ref\) DO NOTHING/);
});
