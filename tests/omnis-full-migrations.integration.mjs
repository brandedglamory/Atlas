import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import postgres from "postgres";

const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("DATABASE_URL is required for the disposable OMNIS migration suite");
const parsedAdminUrl = new URL(adminUrl);
const adminDatabase = decodeURIComponent(parsedAdminUrl.pathname.slice(1));
if (!["localhost", "127.0.0.1", "::1"].includes(parsedAdminUrl.hostname) || adminDatabase !== "atlas_test") {
  throw new Error("Refusing full OMNIS migration suite: expected local disposable atlas_test admin database");
}

const targetDatabase = "atlas_omnis_migration_test";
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

test("all OMNIS migrations 001–042 and ATLAS overlay 043 apply on a fresh disposable PostgreSQL database", async () => {
  admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${targetDatabase}`);
  databaseCreated = true;

  const targetUrl = new URL(adminUrl);
  targetUrl.pathname = `/${targetDatabase}`;
  db = postgres(targetUrl.toString(), { max: 1, onnotice: () => {} });

  // OMNIS intentionally expects these capability groups to be provisioned
  // separately before migrations 030–040. These are disposable, non-login,
  // non-owner roles with no passwords or elevated attributes.
  for (const role of [
    "omnis_app",
    "omnis_validation_scheduler",
    "omnis_validation_queue_consumer",
    "omnis_validation_collector",
    "omnis_validation_artifact_service",
  ]) {
    await db.unsafe(`CREATE ROLE ${role} NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
  }

  const migrationDir = new URL("../vendor/upstream/projects/omnis-platform/migrations/", import.meta.url);
  const names = (await readdir(migrationDir))
    .filter((name) => /^\d{3}_.*\.sql$/.test(name))
    .sort();
  assert.deepEqual(names.map((name) => name.slice(0, 3)), Array.from({ length: 42 }, (_, i) => String(i + 1).padStart(3, "0")));

  for (const name of names) {
    const source = await readFile(new URL(name, migrationDir), "utf8");
    if (name.startsWith("004_")) {
      // CREATE INDEX CONCURRENTLY must be executed outside a transaction.
      for (const statement of source.split(";").map((part) => part.trim()).filter(Boolean)) {
        await db.unsafe(statement);
      }
    } else {
      await db.unsafe(source);
    }
  }

  const overlay = await readFile(new URL("../integrations/overlays/omnis-platform/migrations/043_circleci_dispatch_transition_guard.sql", import.meta.url), "utf8");
  await db.unsafe(overlay);

  const requiredTables = [
    "tenant", "tenant_membership", "api_credential", "tenant_evidence",
    "tenant_validation_dispatch", "tenant_validation_dispatch_queue",
    "tenant_circleci_pipeline_dispatch",
  ];
  const tableState = await db`
    SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'omnis' AND c.relname = ANY(${requiredTables})
  `;
  assert.equal(tableState.length, requiredTables.length);
  for (const table of tableState) {
    assert.equal(table.relrowsecurity, true, `${table.relname} must have RLS enabled`);
    assert.equal(table.relforcerowsecurity, true, `${table.relname} must force RLS`);
  }

  const roles = await db`
    SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
      FROM pg_roles
     WHERE rolname = ANY(${[
       "omnis_app",
       "omnis_validation_scheduler_login",
       "omnis_validation_queue_consumer_login",
       "omnis_validation_collector_login",
       "omnis_validation_artifact_service_login",
       "omnis_validation_worker_claim_login",
       "omnis_validation_dispatch_claim_login",
       "omnis_validation_circleci_exchange_login",
     ]})
  `;
  assert.equal(roles.length, 8);
  for (const role of roles) {
    assert.equal(role.rolsuper, false, `${role.rolname} must not be superuser`);
    assert.equal(role.rolcreatedb, false, `${role.rolname} must not create databases`);
    assert.equal(role.rolcreaterole, false, `${role.rolname} must not create roles`);
    assert.equal(role.rolbypassrls, false, `${role.rolname} must not bypass RLS`);
  }
  assert.equal(roles.find((role) => role.rolname === "omnis_app").rolcanlogin, false);

  const credentialColumn = await db`
    SELECT is_nullable
      FROM information_schema.columns
     WHERE table_schema = 'omnis' AND table_name = 'api_credential' AND column_name = 'tenant_id'
  `;
  assert.equal(credentialColumn[0]?.is_nullable, "NO");

  const replayFunction = await db`
    SELECT to_regprocedure('omnis.consume_validation_worker_credential(uuid,timestamp with time zone)') IS NOT NULL AS present
  `;
  assert.equal(replayFunction[0].present, true);

  const trigger = await db`
    SELECT count(*)::int AS count
      FROM pg_trigger
     WHERE tgrelid = 'omnis.tenant_circleci_pipeline_dispatch'::regclass
       AND tgname = 'tenant_circleci_pipeline_dispatch_transition_guard'
       AND NOT tgisinternal
  `;
  assert.equal(trigger[0].count, 1);

  const memberships = await db`
    SELECT
      pg_has_role('omnis_validation_scheduler_login', 'omnis_validation_scheduler', 'MEMBER') AS scheduler,
      pg_has_role('omnis_validation_queue_consumer_login', 'omnis_validation_queue_consumer', 'MEMBER') AS queue_consumer,
      pg_has_role('omnis_validation_collector_login', 'omnis_validation_collector', 'MEMBER') AS collector,
      pg_has_role('omnis_validation_artifact_service_login', 'omnis_validation_artifact_service', 'MEMBER') AS artifact_service
  `;
  assert.deepEqual(memberships[0], { scheduler: true, queue_consumer: true, collector: true, artifact_service: true });
});
