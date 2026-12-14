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

  // Model the documented migration owner: table owner, BYPASSRLS and
  // CREATEROLE, but deliberately NOT superuser, login-enabled or CREATEDB.
  await admin.unsafe("CREATE ROLE omnis_migration_owner NOLOGIN BYPASSRLS CREATEROLE NOSUPERUSER NOCREATEDB NOREPLICATION");
  await admin.unsafe("GRANT CREATE ON DATABASE atlas_omnis_migration_test TO omnis_migration_owner");
  await db.unsafe("GRANT USAGE, CREATE ON SCHEMA public TO omnis_migration_owner");

  // Capability groups are provisioned separately as required by the upstream
  // README. The migration owner receives admin option to grant them to logins.
  const capabilityGroups = [
    "omnis_app",
    "omnis_validation_scheduler",
    "omnis_validation_queue_consumer",
    "omnis_validation_collector",
    "omnis_validation_artifact_service",
    "omnis_validation_worker_claim",
    "omnis_validation_dispatch_claim",
    "omnis_validation_circleci_exchange",
  ];
  for (const role of capabilityGroups) {
    await db.unsafe("CREATE ROLE " + role + " NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  }
  await db.unsafe("GRANT omnis_app, omnis_validation_scheduler, omnis_validation_queue_consumer, omnis_validation_collector, omnis_validation_artifact_service, omnis_validation_worker_claim, omnis_validation_dispatch_claim, omnis_validation_circleci_exchange TO omnis_migration_owner WITH ADMIN OPTION");
  await db.unsafe("SET ROLE omnis_migration_owner");

  const migrationDir = new URL("../vendor/upstream/projects/omnis-platform/migrations/", import.meta.url);
  const names = (await readdir(migrationDir))
    .filter((name) => /^\d{3}_.*\.sql$/.test(name))
    .sort();
  assert.deepEqual(names.map((name) => name.slice(0, 3)), Array.from({ length: 42 }, (_, i) => String(i + 1).padStart(3, "0")));

  for (const name of names.slice(0, 41)) {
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

  // Exercise migration 042's explicit legacy-data gate. Seed a real dispatch
  // without its new principal binding, prove the migration rolls back, then
  // simulate the operator's reviewed principal reconciliation and retry.
  await db.unsafe("INSERT INTO omnis.tenant (tenant_id, slug, display_name) VALUES ('77777777-7777-4777-8777-777777777777', 'legacy-test', 'Legacy Dispatch Test')");
  await db.unsafe("INSERT INTO omnis.principal (principal_id, email, display_name) VALUES ('88888888-8888-4888-8888-888888888888', 'migration042@example.invalid', 'Migration 042 Principal')");
  await db.unsafe("INSERT INTO omnis.tenant_membership (tenant_id, principal_id, role) VALUES ('77777777-7777-4777-8777-777777777777', '88888888-8888-4888-8888-888888888888', 'owner')");
  await db.unsafe("INSERT INTO omnis.tenant_engineering_job (job_id, tenant_id, proposal, proposal_sha256, created_by) VALUES ('99999999-9999-4999-8999-999999999999', '77777777-7777-4777-8777-777777777777', '{\"patch\":\"test\"}'::jsonb, '" + "e".repeat(64) + "', '88888888-8888-4888-8888-888888888888')");
  await db.unsafe("INSERT INTO omnis.tenant_validation_dispatch (tenant_id, job_id, attempt_id, worker_id, manifest_sha256, signed_manifest) VALUES ('77777777-7777-4777-8777-777777777777', '99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'worker-precondition', '" + "f".repeat(64) + "', jsonb_build_object('payload', jsonb_build_object('schema', 'omnis-validation-manifest-v1', 'tenant_id', '77777777-7777-4777-8777-777777777777', 'job_id', '99999999-9999-4999-8999-999999999999', 'attempt_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'audience', 'worker-precondition', 'proposal_sha256', '" + "e".repeat(64) + "', 'patch_sha256', '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08')))");
  await db.unsafe("INSERT INTO omnis.tenant_circleci_pipeline_dispatch (tenant_id, attempt_id, circleci_project_id, circleci_project_slug, pipeline_definition_id, checkout_source, checkout_ref, config_source, config_ref, snapshot_sha256, patch_sha256, request_fingerprint) VALUES ('77777777-7777-4777-8777-777777777777', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'gh/example/project', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'example/repo', 'refs/heads/main', 'example/repo', 'refs/heads/main', '" + "a".repeat(64) + "', '" + "b".repeat(64) + "', '" + "c".repeat(64) + "')");

  const migration042 = await readFile(new URL("042_circleci_dispatch_principal_scope.sql", migrationDir), "utf8");
  await assert.rejects(db.unsafe(migration042), /every existing CircleCI dispatch/i);
  await db.unsafe("ROLLBACK");

  const rolledBackColumn = await db.unsafe("SELECT 1 FROM information_schema.columns WHERE table_schema = 'omnis' AND table_name = 'tenant_circleci_pipeline_dispatch' AND column_name = 'principal_id'");
  assert.equal(rolledBackColumn.length, 0);
  const rolledBackRole = await db.unsafe("SELECT 1 FROM pg_roles WHERE rolname = 'omnis_validation_circleci_exchange'");
  assert.equal(rolledBackRole.length, 0);

  await db.unsafe("CREATE TEMP TABLE omnis_circleci_principal_backfill (tenant_id UUID NOT NULL, attempt_id UUID NOT NULL, principal_id UUID NOT NULL, checkout_source TEXT NOT NULL, config_source TEXT NOT NULL, PRIMARY KEY (tenant_id, attempt_id))");
  await db.unsafe("INSERT INTO pg_temp.omnis_circleci_principal_backfill (tenant_id, attempt_id, principal_id, checkout_source, config_source) VALUES ('77777777-7777-4777-8777-777777777777', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '88888888-8888-4888-8888-888888888888', 'github.com/example/repo', 'github.com/example/repo')");
  const reconciliationRunbook = await readFile(new URL("../scripts/omnis-migration-042-reconcile.sql", import.meta.url), "utf8");
  await db.unsafe(reconciliationRunbook);
  await db.unsafe(migration042);

  const reconciled = await db.unsafe("SELECT principal_id, checkout_source, config_source FROM omnis.tenant_circleci_pipeline_dispatch WHERE attempt_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'");
  assert.equal(reconciled.length, 1);
  assert.equal(reconciled[0].principal_id, "88888888-8888-4888-8888-888888888888");
  assert.equal(reconciled[0].checkout_source, "github.com/example/repo");
  assert.equal(reconciled[0].config_source, "github.com/example/repo");

  const overlay = await readFile(new URL("../integrations/overlays/omnis-platform/migrations/043_circleci_dispatch_transition_guard.sql", import.meta.url), "utf8");
  await db.unsafe(overlay);
  await db.unsafe("RESET ROLE");

  const migrationOwner = await db.unsafe("SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = 'omnis_migration_owner'");
  assert.equal(migrationOwner.length, 1);
  assert.equal(migrationOwner[0].rolcanlogin, false);
  assert.equal(migrationOwner[0].rolsuper, false);
  assert.equal(migrationOwner[0].rolcreatedb, false);
  assert.equal(migrationOwner[0].rolcreaterole, true);
  assert.equal(migrationOwner[0].rolbypassrls, true);
  const schemaOwner = await db.unsafe("SELECT pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname = 'omnis'");
  assert.equal(schemaOwner[0]?.owner, "omnis_migration_owner");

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

  // Exercise real tenant isolation with two tenants and two principals.
  // These are disposable fixtures and are inserted only into atlas_omnis_migration_test.
  await db.unsafe("INSERT INTO omnis.tenant (tenant_id, slug, display_name) VALUES ('11111111-1111-4111-8111-111111111111', 't-one', 'Tenant One'), ('22222222-2222-4222-8222-222222222222', 't-two', 'Tenant Two')");
  await db.unsafe("INSERT INTO omnis.principal (principal_id, email, display_name) VALUES ('33333333-3333-4333-8333-333333333333', 'one@example.invalid', 'Principal One'), ('44444444-4444-4444-8444-444444444444', 'two@example.invalid', 'Principal Two')");
  await db.unsafe("INSERT INTO omnis.tenant_membership (tenant_id, principal_id, role) VALUES ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'owner'), ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'owner')");
  await db.unsafe("INSERT INTO omnis.api_credential (credential_id, principal_id, tenant_id, token_prefix, token_digest, label) VALUES ('55555555-5555-4555-8555-555555555555', '33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'omnis_t1', '" + "a".repeat(64) + "', 'tenant one test')");

  await db.unsafe("GRANT USAGE ON SCHEMA omnis TO omnis_app");
  await db.unsafe("GRANT SELECT ON omnis.tenant TO omnis_app");
  await db.unsafe("GRANT SELECT ON omnis.principal TO omnis_app");
  await db.unsafe("GRANT SELECT, INSERT, UPDATE ON omnis.tenant_membership TO omnis_app");
  await db.unsafe("GRANT SELECT, INSERT ON omnis.api_credential TO omnis_app");
  await db.unsafe("GRANT UPDATE (revoked_at) ON omnis.api_credential TO omnis_app");

  await db.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE omnis_app");
    await tx.unsafe("SELECT set_config('omnis.tenant_id', '11111111-1111-4111-8111-111111111111', true)");
    await tx.unsafe("SELECT set_config('omnis.principal_id', '33333333-3333-4333-8333-333333333333', true)");

    const tenants = await tx.unsafe("SELECT tenant_id FROM omnis.tenant ORDER BY tenant_id");
    assert.deepEqual(tenants.map((row) => row.tenant_id), ["11111111-1111-4111-8111-111111111111"]);

    const membershipsForTenant = await tx.unsafe("SELECT principal_id FROM omnis.tenant_membership");
    assert.deepEqual(membershipsForTenant.map((row) => row.principal_id), ["33333333-3333-4333-8333-333333333333"]);

    const credentialsForTenant = await tx.unsafe("SELECT credential_id FROM omnis.api_credential");
    assert.deepEqual(credentialsForTenant.map((row) => row.credential_id), ["55555555-5555-4555-8555-555555555555"]);

    const authenticated = await tx.unsafe("SELECT principal_id FROM omnis.authenticate_api_credential('" + "a".repeat(64) + "', '11111111-1111-4111-8111-111111111111'::uuid, 'omnis_t1')");
    assert.equal(authenticated.length, 1);
    assert.equal(authenticated[0].principal_id, "33333333-3333-4333-8333-333333333333");

    const crossTenantAuth = await tx.unsafe("SELECT principal_id FROM omnis.authenticate_api_credential('" + "a".repeat(64) + "', '22222222-2222-4222-8222-222222222222'::uuid, 'omnis_t1')");
    assert.equal(crossTenantAuth.length, 0);

  });

  // A rejected statement aborts its transaction in PostgreSQL, so assert the
  // cross-tenant write in its own transaction and verify the whole transaction rolls back.
  await assert.rejects(
    db.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE omnis_app");
      await tx.unsafe("SELECT set_config('omnis.tenant_id', '11111111-1111-4111-8111-111111111111', true)");
      await tx.unsafe("SELECT set_config('omnis.principal_id', '33333333-3333-4333-8333-333333333333', true)");
      await tx.unsafe("INSERT INTO omnis.api_credential (credential_id, principal_id, tenant_id, token_prefix, token_digest, label) VALUES ('66666666-6666-4666-8666-666666666666', '44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', 'omnis_t2', '" + "b".repeat(64) + "', 'cross tenant attempt')");
    }),
    /row-level security/i,
  );

  const privilegeChecks = await db.unsafe("SELECT " +
    "has_table_privilege('omnis_app', 'omnis.tenant_validation_dispatch_queue', 'SELECT') AS app_queue_read, " +
    "has_table_privilege('omnis_validation_worker_claim_login', 'omnis.tenant_validation_dispatch', 'SELECT') AS worker_dispatch_read, " +
    "has_table_privilege('omnis_validation_circleci_exchange_login', 'omnis.tenant_circleci_pipeline_dispatch', 'SELECT') AS circleci_dispatch_read, " +
    "has_table_privilege('omnis_validation_artifact_service_login', 'omnis.tenant_validation_dispatch', 'SELECT') AS artifact_dispatch_read, " +
    "has_table_privilege('omnis_validation_queue_consumer_login', 'omnis.tenant_validation_dispatch_queue', 'SELECT') AS consumer_queue_read, " +
    "has_table_privilege('omnis_validation_queue_consumer_login', 'omnis.tenant_validation_dispatch_queue', 'INSERT') AS consumer_queue_insert, " +
    "has_table_privilege('omnis_validation_scheduler_login', 'omnis.tenant_validation_dispatch_queue', 'INSERT') AS scheduler_queue_insert, " +
    "has_column_privilege('omnis_validation_collector_login', 'omnis.tenant_validation_dispatch', 'state', 'UPDATE') AS collector_state_update, " +
    "has_column_privilege('omnis_validation_collector_login', 'omnis.tenant_validation_dispatch', 'tenant_id', 'UPDATE') AS collector_tenant_update");
  const p = privilegeChecks[0];
  assert.equal(p.app_queue_read, false);
  assert.equal(p.worker_dispatch_read, false);
  assert.equal(p.circleci_dispatch_read, false);
  assert.equal(p.artifact_dispatch_read, false);
  assert.equal(p.consumer_queue_read, true);
  assert.equal(p.consumer_queue_insert, false);
  assert.equal(p.scheduler_queue_insert, true);
  assert.equal(p.collector_state_update, true);
  assert.equal(p.collector_tenant_update, false);
});
