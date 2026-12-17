import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("staging migration revokes login grants and keeps migration-ledger access on the reader role", async () => {
  const script = await readFile(new URL("../scripts/migrate-staging.mjs", import.meta.url), "utf8");
  assert.match(script, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker/);\n  assert.match(script, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker/);\n  assert.match(script, /GRANT SELECT ON TABLE public\.schema_migrations TO atlas_api_reader/);
  assert.match(script, /can_read_migration_ledger/);
  assert.match(script, /can_insert_migration_ledger/);
  assert.match(script, /can_update_migration_ledger/);
  assert.match(script, /can_delete_migration_ledger/);
  assert.match(script, /migration-ledger privilege verification failed/);
  assert.doesNotMatch(script, /can_(?:insert|update|delete)_users/);
});
