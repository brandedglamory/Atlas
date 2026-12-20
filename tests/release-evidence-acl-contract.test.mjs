import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../cloudflare/staging-release-evidence-runtime-least-privilege.sql", import.meta.url), "utf8");

test("release evidence writer is a single-purpose SET-only capability", () => {
  assert.match(sql, /Provision release evidence writer and owner as NOLOGIN Neon roles/);
  assert.match(sql, /ALTER ROLE atlas_release_evidence_runtime LOGIN NOINHERIT;/);
  assert.doesNotMatch(sql, /ALTER ROLE atlas_release_evidence_runtime[^;]*NOSUPERUSER/);
  assert.match(sql, /ALTER ROLE atlas_release_evidence_owner NOLOGIN NOINHERIT/);
  assert.match(sql, /GRANT atlas_release_evidence_owner TO atlas_owner WITH ADMIN OPTION, INHERIT FALSE, SET TRUE/);
  assert.match(sql, /member[.]rolname='atlas_owner'/);
  assert.match(sql, /owner_total_members<>1/);
  assert.match(sql, /owner_admin_members<>1/);
  assert.match(sql, /owner_set_members<>1/);
  assert.match(sql, /GRANT SELECT ON TABLE public[.]release_gate_definitions TO atlas_release_evidence_owner/);
  assert.match(sql, /GRANT SELECT, INSERT ON TABLE public[.]release_gate_evidence TO atlas_release_evidence_owner/);
  assert.match(sql, /CREATE POLICY release_gate_evidence_writer_insert ON public[.]release_gate_evidence/);
  assert.doesNotMatch(sql, /ALTER TABLE public[.]release_gate_(?:definitions|evidence) OWNER TO/);
  assert.match(sql, /GRANT atlas_release_evidence_writer TO atlas_release_evidence_runtime WITH INHERIT FALSE, SET TRUE/);
  assert.match(sql, /writer_total_members<>2/);
  assert.match(sql, /writer_admin_members<>1/);
  assert.match(sql, /writer_runtime_members<>1/);
  assert.match(sql, /REVOKE ALL ON ALL TABLES IN SCHEMA public/);
  assert.match(sql, /REVOKE ALL ON ALL SEQUENCES IN SCHEMA public/);
  assert.match(sql, /unexpected_owner_table_grants <> 0/);
  assert.equal((sql.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 1);
  assert.equal((sql.match(/COMMIT;/g) || []).length, 1);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.atlas_record_release_gate_evidence/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.atlas_record_release_gate_evidence/);
  assert.doesNotMatch(sql, /CREATE ROLE atlas_release_evidence_runtime/);
  assert.doesNotMatch(sql, /PASSWORD\s+'[^']+'/i);
});

test("release evidence function enforces identity, manifest type, immutable references and bounded expiry", () => {
  assert.ok(sql.includes("session_user <> 'atlas_release_evidence_runtime'"));
  assert.ok(sql.includes("current_user <> 'atlas_release_evidence_owner'"));
  assert.ok(sql.includes("p_evidence_type <> gate.evidence_type"));
  assert.ok(sql.includes("p_commit_sha !~ '^[0-9a-f]{40}$'"));
  assert.ok(sql.includes("p_evidence_digest !~ '^[0-9a-f]{64}$'"));
  assert.ok(sql.includes("char_length(p_run_ref)>490"));
  assert.match(sql, /make_interval\(secs=>gate\.validity_seconds\)/);
  assert.match(sql, /p_details \?\| ARRAY\['password','secret','token','credential','database_url','api_key','authorization'\]/);
  assert.match(sql, /ON CONFLICT\(manifest_version,gate_id,commit_sha,run_ref\) DO NOTHING/);
  assert.match(sql, /existing[.]result IS DISTINCT FROM p_result/);
  assert.match(sql, /conflicting release evidence payload for immutable run reference/);
});
