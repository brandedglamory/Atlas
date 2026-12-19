import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
const helper = await readFile(new URL("../src/archive-ingest.mjs", import.meta.url), "utf8");
const roleAcl = await readFile(new URL("../cloudflare/staging-archive-runtime-least-privilege.sql", import.meta.url), "utf8");

test("archive ingest delegates persistence to a separate database capability", () => {
  assert.match(app, /ATLAS_ARCHIVE_DATABASE_URL/);
  assert.match(app, /capabilities:\{archiveIngest:archiveSql\?"configured":"unavailable"\}/);
  assert.match(app, /persistArchiveBatch\(archiveSql,me\.id,items,b\.items\.length\)/);
  assert.match(app, /if\(!archiveSql\)return Response\.json\(\{error:"Archive ingestion capability is not configured"\},\{status:503,headers\}\)/);
  assert.match(app, /session_user AS login,current_user AS active_role,current_database\(\) AS database/);
  assert.match(app, /active_role!=="atlas_archive_writer"/);
  assert.match(app, /rolreplication,rolbypassrls FROM pg_roles/);
  assert.match(app, /login\.rolreplication/);
  assert.match(app, /writer\?\.rolinherit/);
  assert.doesNotMatch(app, /persistArchiveBatch\(sql,me\.id/);
});

test("archive writes assume the dedicated writer role and set tenant audit context transaction-locally", () => {
  assert.match(helper, /return sql\.begin\(async tx =>/);
  assert.match(helper, /SET LOCAL ROLE atlas_archive_writer/);
  assert.match(helper, /set_config\('atlas\.user_id',\$1,true\)/);
  assert.match(helper, /INSERT INTO audit_events/);
});

test("archive runtime login is non-inheriting and has no direct data grants", () => {
  assert.match(roleAcl, /ALTER ROLE atlas_archive_runtime NOINHERIT/);
  assert.match(roleAcl, /REVOKE ALL PRIVILEGES ON SCHEMA public FROM atlas_archive_runtime/);
  assert.match(roleAcl, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_archive_runtime/);
  assert.match(roleAcl, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_archive_runtime/);
  assert.match(roleAcl, /GRANT atlas_archive_writer TO atlas_archive_runtime WITH INHERIT FALSE, SET TRUE/);
  assert.match(roleAcl, /CREATE ROLE atlas_archive_writer NOLOGIN NOINHERIT NOSUPERUSER/);
  assert.match(roleAcl, /ALTER ROLE atlas_archive_writer NOLOGIN NOINHERIT;/);
  assert.match(roleAcl, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.knowledge_nodes, public\.knowledge_edges TO atlas_archive_writer/);
  assert.match(roleAcl, /GRANT INSERT ON TABLE public\.audit_events TO atlas_archive_writer/);
  assert.match(roleAcl, /GRANT USAGE ON SEQUENCE public\.knowledge_edges_id_seq, public\.audit_events_id_seq TO atlas_archive_writer/);
  assert.match(roleAcl, /has_table_privilege\('atlas_archive_writer','public\.users','SELECT'\)/);
  assert.match(roleAcl, /has_table_privilege\('atlas_archive_writer','public\.source_checks','INSERT'\)/);
  assert.match(roleAcl, /direct_table_privileges <> 0 OR direct_sequence_privileges <> 0/);
  assert.match(roleAcl, /membership_count <> 1/);
  assert.match(roleAcl, /writer_member_count <> 0 OR writer_parent_count NOT IN \(1,2\) OR unexpected_writer_members <> 0/);
});
