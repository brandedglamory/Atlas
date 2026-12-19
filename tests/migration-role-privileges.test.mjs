import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("staging migration revokes login grants and keeps migration-ledger access on the reader role", async () => {
  const script = await readFile(new URL("../scripts/migrate-staging.mjs", import.meta.url), "utf8");
  assert.match(script, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker/);
  assert.match(script, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker/);
  assert.match(script, /ALTER ROLE atlas_api_reader NOLOGIN NOINHERIT/);
  assert.match(script, /ALTER ROLE atlas_ingest_writer NOLOGIN NOINHERIT/);
  assert.match(script, /GRANT SELECT ON TABLE public\.schema_migrations TO atlas_api_reader/);
  assert.match(script, /can_read_migration_ledger/);
  assert.match(script, /can_insert_migration_ledger/);
  assert.match(script, /can_update_migration_ledger/);
  assert.match(script, /can_delete_migration_ledger/);
  assert.match(script, /migration-ledger privilege verification failed/);
  assert.doesNotMatch(script, /can_(?:insert|update|delete)_users/);
});

test("staging ACL SQL keeps privileges on capability roles, not login roles", async () => {
  const acl = await readFile(new URL("../cloudflare/staging-worker-least-privilege.sql", import.meta.url), "utf8");
  assert.match(acl, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker/);
  assert.match(acl, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker/);
  assert.match(acl, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_runtime/);
  assert.match(acl, /ALTER ROLE atlas_api_reader NOLOGIN NOINHERIT/);
  assert.match(acl, /ALTER ROLE atlas_ingest_writer NOLOGIN NOINHERIT/);
  assert.match(acl, /GRANT SELECT ON TABLE[\s\S]*TO atlas_api_reader/);
  assert.match(acl, /GRANT INSERT, UPDATE ON TABLE knowledge_nodes, knowledge_edges TO atlas_ingest_writer/);
  assert.match(acl, /GRANT atlas_ingest_writer TO atlas_ingest_runtime WITH INHERIT FALSE, SET TRUE/);
  assert.match(acl, /ALTER ROLE atlas_api_runtime NOINHERIT/);
  assert.match(acl, /REVOKE INSERT, UPDATE ON TABLE knowledge_nodes, knowledge_edges FROM atlas_api_runtime/);
  assert.match(acl, /REVOKE USAGE, SELECT ON SEQUENCE knowledge_edges_id_seq FROM atlas_api_runtime/);
  assert.doesNotMatch(acl, /GRANT (?:SELECT|INSERT|UPDATE|DELETE|ALL)[^;]* TO atlas_worker/);
  assert.doesNotMatch(acl, /GRANT (?:SELECT|INSERT|UPDATE|DELETE|ALL)[^;]* TO atlas_ingest_runtime/);
});

test("Render app runtime remains a read-only global-graph consumer", async () => {
  const acl = await readFile(new URL("../cloudflare/staging-worker-least-privilege.sql", import.meta.url), "utf8");
  const runner = await readFile(new URL("../scripts/migrate-staging.mjs", import.meta.url), "utf8");
  assert.match(acl, /ALTER ROLE atlas_api_runtime NOINHERIT/);
  assert.match(acl, /REVOKE INSERT, UPDATE ON TABLE knowledge_nodes, knowledge_edges FROM atlas_api_runtime/);
  assert.match(acl, /REVOKE USAGE, SELECT ON SEQUENCE knowledge_edges_id_seq FROM atlas_api_runtime/);
  assert.match(runner, /REVOKE INSERT, UPDATE ON TABLE public\.knowledge_nodes, public\.knowledge_edges FROM atlas_api_runtime/);
  assert.match(runner, /REVOKE USAGE, SELECT ON SEQUENCE public\.knowledge_edges_id_seq FROM atlas_api_runtime/);
  assert.match(runner, /has_sequence_privilege\('atlas_api_runtime','public\.knowledge_edges_id_seq','USAGE'\) AS api_runtime_graph_sequence/);
  assert.match(runner, /api_runtime_read_graph/);
  assert.match(runner, /api_runtime_insert_graph/);
  assert.match(runner, /api_runtime_graph_sequence/);
});
