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
