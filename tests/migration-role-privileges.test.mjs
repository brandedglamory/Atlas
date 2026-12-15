import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("staging migration grants runtime read-only access to the migration ledger", async () => {
  const script = await readFile(new URL("../scripts/migrate-staging.mjs", import.meta.url), "utf8");
  assert.match(script, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public\.schema_migrations FROM atlas_worker/);
  assert.match(script, /can_read_migration_ledger/);
  assert.match(script, /can_insert_migration_ledger/);
  assert.match(script, /can_update_migration_ledger/);
  assert.match(script, /can_delete_migration_ledger/);
  assert.match(script, /migration-ledger privilege verification failed/);
  assert.doesNotMatch(script, /can_(?:insert|update|delete)_users/);
});
