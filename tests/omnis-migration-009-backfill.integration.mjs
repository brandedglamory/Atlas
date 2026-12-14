import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import postgres from "postgres";

const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("DATABASE_URL is required for the disposable migration-009 test");
const parsedAdminUrl = new URL(adminUrl);
if (!["localhost", "127.0.0.1", "::1"].includes(parsedAdminUrl.hostname) || decodeURIComponent(parsedAdminUrl.pathname.slice(1)) !== "atlas_test") {
  throw new Error("Refusing migration-009 test: expected local disposable atlas_test admin database");
}

const targetDatabase = "atlas_omnis_migration_009_test";
let admin;
let db;
let databaseCreated = false;

after(async () => {
  if (db) await db.end({ timeout: 5 }).catch(() => {});
  if (admin) {
    if (databaseCreated) await admin.unsafe(`DROP DATABASE IF EXISTS ${targetDatabase} WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 5 }).catch(() => {});
  }
});

test("migration 009 fails closed on ambiguous legacy memberships and safely backfills after reconciliation", async () => {
  admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${targetDatabase}`);
  databaseCreated = true;
  const targetUrl = new URL(adminUrl);
  targetUrl.pathname = `/${targetDatabase}`;
  db = postgres(targetUrl.toString(), { max: 1, onnotice: () => {} });

  const migrationDir = new URL("../vendor/upstream/projects/omnis-platform/migrations/", import.meta.url);
  const names = (await readdir(migrationDir))
    .filter((name) => /^00[1-8]_.*\.sql$/.test(name))
    .sort();
  assert.equal(names.length, 8);
  for (const name of names) {
    const source = await readFile(new URL(name, migrationDir), "utf8");
    if (name.startsWith("004_")) {
      for (const statement of source.split(";").map((part) => part.trim()).filter(Boolean)) {
        await db.unsafe(statement);
      }
    } else {
      await db.unsafe(source);
    }
  }

  await db.unsafe("INSERT INTO omnis.tenant (tenant_id, slug, display_name) VALUES ('11111111-1111-4111-8111-111111111111', 't-one', 'Tenant One'), ('22222222-2222-4222-8222-222222222222', 't-two', 'Tenant Two')");
  await db.unsafe("INSERT INTO omnis.principal (principal_id, email, display_name) VALUES ('33333333-3333-4333-8333-333333333333', 'one@example.invalid', 'Principal One'), ('44444444-4444-4444-8444-444444444444', 'two@example.invalid', 'Principal Two')");
  await db.unsafe("INSERT INTO omnis.tenant_membership (tenant_id, principal_id, role) VALUES ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'owner'), ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'owner'), ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'admin')");
  await db.unsafe("INSERT INTO omnis.api_credential (credential_id, principal_id, token_prefix, token_digest, label) VALUES ('55555555-5555-4555-8555-555555555555', '33333333-3333-4333-8333-333333333333', 'omnis_t1', '" + "a".repeat(64) + "', 'single tenant legacy'), ('66666666-6666-4666-8666-666666666666', '44444444-4444-4444-8444-444444444444', 'omnis_t2', '" + "b".repeat(64) + "', 'ambiguous legacy')");

  const migration009 = await readFile(new URL("009_tenant_bound_credentials.sql", migrationDir), "utf8");
  await assert.rejects(db.unsafe(migration009), /ambiguous tenant memberships/i);
  await db.unsafe("ROLLBACK");

  const afterFailure = await db.unsafe("SELECT column_name FROM information_schema.columns WHERE table_schema = 'omnis' AND table_name = 'api_credential' AND column_name = 'tenant_id'");
  assert.equal(afterFailure.length, 0, "failed migration must roll back the tenant_id column");

  await db.unsafe("DELETE FROM omnis.tenant_membership WHERE tenant_id = '22222222-2222-4222-8222-222222222222' AND principal_id = '44444444-4444-4444-8444-444444444444'");
  await db.unsafe(migration009);

  const backfilled = await db.unsafe("SELECT credential_id, tenant_id FROM omnis.api_credential ORDER BY credential_id");
  assert.equal(backfilled.length, 2);
  assert.deepEqual(backfilled.map((row) => row.tenant_id), [
    "11111111-1111-4111-8111-111111111111",
    "11111111-1111-4111-8111-111111111111",
  ]);

  const columnState = await db.unsafe("SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'omnis' AND table_name = 'api_credential' AND column_name = 'tenant_id'");
  assert.equal(columnState[0]?.is_nullable, "NO");

  const rls = await db.unsafe("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'omnis.api_credential'::regclass");
  assert.equal(rls[0]?.relrowsecurity, true);
  assert.equal(rls[0]?.relforcerowsecurity, true);
});
