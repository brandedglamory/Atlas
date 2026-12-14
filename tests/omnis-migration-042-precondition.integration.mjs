import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import postgres from "postgres";

const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("DATABASE_URL is required for the disposable migration-042 test");
const parsedAdminUrl = new URL(adminUrl);
if (!["localhost", "127.0.0.1", "::1"].includes(parsedAdminUrl.hostname) || decodeURIComponent(parsedAdminUrl.pathname.slice(1)) !== "atlas_test") {
  throw new Error("Refusing migration-042 test: expected local disposable atlas_test admin database");
}

const targetDatabase = "atlas_omnis_migration_042_test";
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

test("migration 042 refuses unresolved legacy dispatches and applies after reconciliation", async () => {
  admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${targetDatabase}`);
  databaseCreated = true;
  const targetUrl = new URL(adminUrl);
  targetUrl.pathname = `/${targetDatabase}`;
  db = postgres(targetUrl.toString(), { max: 1, onnotice: () => {} });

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
    .filter((name) => /^\d{3}_.*\.sql$/.test(name) && Number(name.slice(0, 3)) <= 41)
    .sort();
  assert.equal(names.length, 41);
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

  await db.unsafe("INSERT INTO omnis.tenant (tenant_id, slug, display_name) VALUES ('11111111-1111-4111-8111-111111111111', 't-one', 'Tenant One')");
  await db.unsafe("INSERT INTO omnis.principal (principal_id, email, display_name) VALUES ('33333333-3333-4333-8333-333333333333', 'one@example.invalid', 'Principal One')");
  await db.unsafe("INSERT INTO omnis.tenant_membership (tenant_id, principal_id, role) VALUES ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'owner')");
  await db.unsafe("INSERT INTO omnis.tenant_engineering_job (job_id, tenant_id, proposal, proposal_sha256, created_by) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', '{}'::jsonb, '" + "a".repeat(64) + "', '33333333-3333-4333-8333-333333333333')");
  await db.unsafe("INSERT INTO omnis.tenant_validation_dispatch (tenant_id, job_id, attempt_id, worker_id, manifest_sha256, signed_manifest) VALUES ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'worker-one', '" + "b".repeat(64) + "', '{}'::jsonb)");
  await db.unsafe("INSERT INTO omnis.tenant_circleci_pipeline_dispatch (tenant_id, attempt_id, circleci_project_id, circleci_project_slug, pipeline_definition_id, checkout_source, checkout_ref, config_source, config_ref, snapshot_sha256, patch_sha256, request_fingerprint) VALUES ('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'gh/example/project', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'example/repo', 'refs/heads/main', 'example/repo', 'refs/heads/main', '" + "c".repeat(64) + "', '" + "d".repeat(64) + "', '" + "e".repeat(64) + "')");

  const migration042 = await readFile(new URL("042_circleci_dispatch_principal_scope.sql", migrationDir), "utf8");
  await assert.rejects(db.unsafe(migration042), /every existing CircleCI dispatch/i);
  await db.unsafe("ROLLBACK");

  const afterFailure = await db.unsafe("SELECT column_name FROM information_schema.columns WHERE table_schema = 'omnis' AND table_name = 'tenant_circleci_pipeline_dispatch' AND column_name = 'principal_id'");
  assert.equal(afterFailure.length, 0, "failed migration must roll back the principal_id column");

  const exchangeRoleAfterFailure = await db.unsafe("SELECT 1 FROM pg_roles WHERE rolname = 'omnis_validation_circleci_exchange'");
  assert.equal(exchangeRoleAfterFailure.length, 0, "failed migration must roll back the exchange capability role");

  await db.unsafe("DELETE FROM omnis.tenant_circleci_pipeline_dispatch WHERE attempt_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'");
  await db.unsafe(migration042);

  const principalColumn = await db.unsafe("SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'omnis' AND table_name = 'tenant_circleci_pipeline_dispatch' AND column_name = 'principal_id'");
  assert.equal(principalColumn[0]?.is_nullable, "NO");

  const exchangeRole = await db.unsafe("SELECT rolcanlogin, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'omnis_validation_circleci_exchange_login'");
  assert.equal(exchangeRole.length, 1);
  assert.equal(exchangeRole[0].rolcanlogin, true);
  assert.equal(exchangeRole[0].rolsuper, false);
  assert.equal(exchangeRole[0].rolbypassrls, false);

  const overlay = await readFile(new URL("../integrations/overlays/omnis-platform/migrations/043_circleci_dispatch_transition_guard.sql", import.meta.url), "utf8");
  await db.unsafe(overlay);
  const trigger = await db.unsafe("SELECT count(*)::int AS count FROM pg_trigger WHERE tgrelid = 'omnis.tenant_circleci_pipeline_dispatch'::regclass AND tgname = 'tenant_circleci_pipeline_dispatch_transition_guard' AND NOT tgisinternal");
  assert.equal(trigger[0].count, 1);
});
