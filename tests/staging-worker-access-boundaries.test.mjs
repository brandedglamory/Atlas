import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const apiPath = new URL("../cloudflare/atlas-api-staging.ts", import.meta.url);
const ingestPath = new URL("../cloudflare/atlas-staging-ingest.ts", import.meta.url);

test("staging API Worker SQL surface is read-only and limited to global intelligence tables", async () => {
  const source = await readFile(apiPath, "utf8");
  assert.doesNotMatch(source, /\b(?:INSERT\s+INTO|UPDATE\s+[a-z_]+\s+SET|DELETE\s+FROM|TRUNCATE\s+TABLE)\b/i);

  const referenced = new Set(
    [...source.matchAll(/\b(?:FROM|JOIN)\s+(?:public\.)?([a-z_]+)/gi)].map(match => match[1])
  );
  assert.deepEqual([...referenced].sort(), [
    "audit_events",
    "knowledge_edges",
    "knowledge_nodes",
    "pg_auth_members",
    "pg_roles",
    "schema_migrations",
    "source_checks"
  ]);
});

test("staging ingestion Worker writes only its global graph and provider/audit tables", async () => {
  const source = await readFile(ingestPath, "utf8");
  const inserted = new Set(
    [...source.matchAll(/\bINSERT\s+INTO\s+(?:public\.)?([a-z_]+)/gi)].map(match => match[1])
  );
  assert.deepEqual([...inserted].sort(), [
    "audit_events",
    "knowledge_edges",
    "knowledge_nodes",
    "source_checks"
  ]);

  assert.match(source, /FROM\s+schema_migrations/i);
  assert.match(source, /ON\s+CONFLICT\s*\(id\)\s+DO\s+UPDATE/i);
  assert.match(source, /ON\s+CONFLICT\s*\(from_id,\s*to_id,\s*relation\)\s+DO\s+UPDATE/i);
  assert.doesNotMatch(source, /\b(?:INSERT\s+INTO|UPDATE\s+[a-z_]+\s+SET|DELETE\s+FROM)\s+(?:public\.)?(?:users|sessions|email_verification_tokens|watchlists|agent_jobs|endpoint_monitors)\b/i);
  assert.match(source, /env\.ATLAS_ENV !== "staging"/);
});

test("staging API runtime ACL keeps shared evidence append-only and metadata read-only", async () => {
  const source = await readFile(
    new URL("../cloudflare/staging-api-runtime-least-privilege.sql", import.meta.url),
    "utf8"
  );

  assert.match(source, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_api_runtime/);
  assert.match(source, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_api_runtime/);
  assert.match(source, /GRANT SELECT ON TABLE/);
  assert.match(source, /public\.source_checks,/);
  assert.match(source, /public\.schema_migrations/);
  assert.match(source, /TO atlas_api_runtime;/);
  assert.match(source, /GRANT INSERT \(monitor_id, status_code, ok, latency_ms, detail\) ON TABLE public\.endpoint_monitor_checks TO atlas_api_runtime/);
  assert.match(source, /GRANT INSERT \(user_id, action, entity_type, entity_id, details\) ON TABLE public\.audit_events TO atlas_api_runtime/);
  assert.match(source, /GRANT INSERT \(object_key, bytes, status, detail\) ON TABLE public\.backup_runs TO atlas_api_runtime/);
  assert.match(source, /GRANT INSERT \(user_id, agent, prompt, status, priority, max_attempts, parent_job_id, idempotency_key, next_run_at\) ON TABLE public\.agent_jobs TO atlas_api_runtime/);
  assert.doesNotMatch(source, /GRANT INSERT ON TABLE public\.(?:agent_jobs|endpoint_monitor_checks|audit_events|backup_runs) TO atlas_api_runtime/);
  assert.match(source, /GRANT USAGE ON SEQUENCE/);
  assert.match(source, /public\.endpoint_monitor_checks_id_seq/);
  assert.match(source, /ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public/);
  assert.match(source, /REVOKE ALL ON TABLES FROM atlas_api_runtime/);
  assert.doesNotMatch(source, /public\.knowledge_edges_id_seq/);
  assert.doesNotMatch(source, /public\.watchlist_alerts_id_seq/);
  assert.doesNotMatch(source, /GRANT ALL PRIVILEGES ON ALL TABLES/);
});
