import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assertMigrationsCurrent, migrations, runMigrations } from "../src/migrations.mjs";
import { revokeAuthenticatedDefaultPrivilegesMigration } from "../src/migrations/014-revoke-authenticated-default-privileges.mjs";

function splitSqlStatements(source) {
  const statements = [];
  let current = "";
  let dollarTag = null;
  let singleQuoted = false;
  let doubleQuoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (dollarTag) {
      if (source.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length - 1;
        dollarTag = null;
      } else current += char;
      continue;
    }
    if (char === "$") {
      const match = source.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (match) {
        dollarTag = match[0];
        current += dollarTag;
        i += dollarTag.length - 1;
        continue;
      }
    }
    if (char === "'" && !doubleQuoted) {
      if (singleQuoted && source[i + 1] === "'") {
        current += "''";
        i++;
        continue;
      }
      singleQuoted = !singleQuoted;
      current += char;
      continue;
    }
    if (char === '"' && !singleQuoted) {
      doubleQuoted = !doubleQuoted;
      current += char;
      continue;
    }
    if (char === ";" && !singleQuoted && !doubleQuoted) {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

function fakeDatabase() {
  const applied = new Map();
  const executed = [];
  const tx = {
    async unsafe(query, params = []) {
      if (query.startsWith("SELECT version FROM schema_migrations")) {
        return applied.has(params[0]) ? [{ version: params[0] }] : [];
      }
      if (query.startsWith("INSERT INTO schema_migrations")) {
        applied.set(params[0], params[1]);
        return [];
      }
      executed.push(query);
      return [];
    }
  };
  return {
    applied, executed,
    async unsafe(query) { executed.push(query); return []; },
    async begin(callback) { return callback(tx); }
  };
}

test("versioned migrations apply once in order under a transaction lock", async () => {
  const db = fakeDatabase();
  await runMigrations(db);
  assert.deepEqual([...db.applied.entries()], [
    [1, "initial_atlas_schema"],
    [2, "monitoring_source_telemetry"],
    [3, "email_verification"],
    [4, "retention_query_indexes"],
    [5, "agent_job_leases"],
    [6, "governed_integration_registrations"],
    [7, "tenant_row_level_security"],
    [8, "fair_monitor_scheduling"],
    [9, "durable_agent_job_engine"],
    [10, "ci_backed_release_gate_evidence"],
    [11, "scoped_email_verification_delete_capabilities"],
    [12, "scoped_api_delete_capabilities"],
    [13, "revoke_authenticated_definer_execute"],
    [14, "revoke_authenticated_default_privileges"],
    [15, "recursive_intelligence_ledger"],
  ]);
  assert.ok(db.executed.includes("SELECT pg_advisory_xact_lock(7182242)"));
  assert.ok(db.executed.some(statement => statement.includes("GRANT USAGE,SELECT ON SEQUENCE public.intelligence_iterations_id_seq TO atlas_queue_writer")));
  const ddl = db.executed.filter(q => /^(CREATE TABLE|CREATE INDEX|ALTER TABLE)/.test(q));
  assert.equal(ddl.length, 89);
  const migrationDdl = () => db.executed.filter(q =>
    /^(CREATE TABLE IF NOT EXISTS (?!schema_migrations)|CREATE INDEX|ALTER TABLE)/.test(q)
  ).length;
  const before = migrationDdl();
  await runMigrations(db);
  assert.equal(migrationDdl(), before);
  assert.equal(db.applied.size, 15);
});

test("versioned SQL files document the executable migration statements", async () => {
  const module = await readFile(new URL("../src/migrations.mjs", import.meta.url), "utf8");
  const durableModule = await readFile(new URL("../src/migrations/009-durable-agent-jobs.mjs", import.meta.url), "utf8");
  const authDeleteModule = await readFile(new URL("../src/migrations/011-auth-delete-capabilities.mjs", import.meta.url), "utf8");
  const scopedDeleteModule = await readFile(new URL("../src/migrations/012-scoped-api-delete-capabilities.mjs", import.meta.url), "utf8");
  const revokeAuthenticatedModule = await readFile(new URL("../src/migrations/013-revoke-authenticated-definer-execute.mjs", import.meta.url), "utf8");
  const baseline = await readFile(new URL("../migrations/0001_initial_schema.sql", import.meta.url), "utf8");
  const monitoring = await readFile(new URL("../migrations/0002_monitoring_source_checks.sql", import.meta.url), "utf8");
  const email = await readFile(new URL("../migrations/0003_email_verification.sql", import.meta.url), "utf8");
  const retention = await readFile(new URL("../migrations/0004_retention_indexes.sql", import.meta.url), "utf8");
  const leases = await readFile(new URL("../migrations/0005_agent_job_leases.sql", import.meta.url), "utf8");
  const integrations = await readFile(new URL("../migrations/0006_governed_integration_registrations.sql", import.meta.url), "utf8");
  const tenantRls = await readFile(new URL("../migrations/0007_tenant_row_level_security.sql", import.meta.url), "utf8");
  const fairScheduling = await readFile(new URL("../migrations/0008_fair_monitor_scheduling.sql", import.meta.url), "utf8");
  const durableJobs = await readFile(new URL("../migrations/0009_durable_agent_jobs.sql", import.meta.url), "utf8");
  assert.match(module, /version: 1, name: "initial_atlas_schema"/);
  assert.match(module, /version: 2, name: "monitoring_source_telemetry"/);
  assert.match(module, /version: 3, name: "email_verification"/);
  assert.match(module, /version: 4, name: "retention_query_indexes"/);
  assert.match(module, /version: 5, name: "agent_job_leases"/);
  assert.match(module, /version: 6, name: "governed_integration_registrations"/);
  assert.match(module, /version: 7, name: "tenant_row_level_security"/);
  assert.match(module, /version: 8, name: "fair_monitor_scheduling"/);
  assert.match(durableModule, /version:\s*9,\s*name: "durable_agent_job_engine"/);
  assert.match(authDeleteModule, /version: 11,\s*name: "scoped_email_verification_delete_capabilities"/);
  assert.match(authDeleteModule, /SECURITY DEFINER/);
  assert.match(authDeleteModule, /atlas_consume_verification_token/);
  assert.match(scopedDeleteModule, /version: 12,\s*name: "scoped_api_delete_capabilities"/);
  assert.match(scopedDeleteModule, /SECURITY DEFINER/);
  assert.match(revokeAuthenticatedModule, /version:\s*13,\s*name: "revoke_authenticated_definer_execute"/);
  assert.match(revokeAuthenticatedModule, /FROM authenticated/);
  assert.match(revokeAuthenticatedDefaultPrivilegesMigration.statements.join("\\n"), /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM authenticated/);
  assert.match(revokeAuthenticatedDefaultPrivilegesMigration.statements.join("\\n"), /ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM authenticated/);
  for (const fn of ["atlas_delete_session_by_token_hash", "atlas_revoke_other_sessions", "atlas_revoke_user_sessions", "atlas_delete_own_account", "atlas_delete_own_watchlist", "atlas_delete_own_monitor"]) assert.ok(scopedDeleteModule.includes(fn));
  assert.match(baseline, /CREATE TABLE IF NOT EXISTS users/);
  assert.match(baseline, /CREATE TABLE IF NOT EXISTS knowledge_edges/);
  assert.match(monitoring, /CREATE TABLE IF NOT EXISTS backup_runs/);
  assert.match(monitoring, /source_checks_checked_at_idx/);
  assert.match(email, /ADD COLUMN IF NOT EXISTS email_verified/);
  assert.match(email, /CREATE TABLE IF NOT EXISTS email_verification_tokens/);
  assert.match(retention, /auth_rate_limits_window_idx/);
  assert.match(retention, /agent_jobs_created_idx/);
  assert.match(retention, /knowledge_nodes_observed_idx/);
  assert.match(retention, /knowledge_edges_observed_idx/);
  assert.match(leases, /ADD COLUMN IF NOT EXISTS started_at timestamptz/);
  assert.match(leases, /agent_jobs_running_started_idx/);
  assert.match(integrations, /CREATE TABLE IF NOT EXISTS integration_registrations/);
  assert.match(integrations, /integration_registrations_status_created_idx/);
  assert.match(integrations, /integration_registrations_service_idx/);
  assert.match(fairScheduling, /endpoint_monitors_due_idx/);
  assert.match(fairScheduling, /watchlists_due_idx/);
  assert.match(durableJobs, /agent_jobs_status_allowed/);
  assert.match(durableJobs, /agent_jobs_user_idempotency_idx/);
  assert.match(tenantRls, /ALTER TABLE watchlists ENABLE ROW LEVEL SECURITY/);
  assert.match(tenantRls, /CREATE POLICY audit_events_system_reader ON audit_events FOR SELECT/);
  assert.match(tenantRls, /user_id IS NULL AND current_user IN \(\x27atlas_api_reader\x27,\x27atlas_worker\x27\)/);
  assert.match(tenantRls, /user_id IS NULL AND current_user IN \(\x27atlas_worker\x27,\x27atlas_ingest_writer\x27\)/);
  assert.match(tenantRls, /CREATE POLICY endpoint_monitor_checks_tenant_isolation/);
  assert.match(tenantRls, /CREATE POLICY watchlist_alerts_tenant_isolation/);
});

test("embedded executable migrations match the reviewed SQL files", async () => {
  for (const migration of migrations) {
    const sql = await readFile(new URL(`../migrations/000${migration.version}_${[
      "initial_schema",
      "monitoring_source_checks",
      "email_verification",
      "retention_indexes",
      "agent_job_leases",
      "governed_integration_registrations",
      "tenant_row_level_security",
      "fair_monitor_scheduling",
      "durable_agent_jobs",
      "ci_backed_release_gate_evidence",
      "scoped_verification_token_deletes",
      "scoped_api_delete_capabilities",
      "revoke_authenticated_definer_execute",
      "revoke_authenticated_default_privileges",
      "recursive_intelligence"
    ][migration.version - 1]}.sql`, import.meta.url), "utf8");
    const statements = splitSqlStatements(sql.replace(/^\s*--.*$/gm, "")).map(value => value.replace(/\s+/g, " ").trim()).filter(Boolean);
    const normalize = value => value.replace(/\s+/g, " ").replace(/\s*([=,])\s*/g, "$1").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
    assert.deepEqual(migration.statements.map(normalize), statements.map(normalize), `Migration ${migration.version} SQL drift`);
  }
});


test("least-privilege runtime verifies the migration version without attempting DDL", async () => {
  const db = fakeDatabase();
  await runMigrations(db);
  const result = await assertMigrationsCurrent({
    async unsafe(query) {
      assert.match(query, /SELECT COALESCE\(MAX\(version\), 0\)::int AS version FROM schema_migrations/);
      return [{ version: 15 }];
    }
  });
  assert.deepEqual(result, { appliedVersion: 15, expectedVersion: 15 });
});

test("least-privilege runtime fails closed when migrations are behind", async () => {
  await assert.rejects(
    assertMigrationsCurrent({ async unsafe() { return [{ version: 5 }]; } }),
    /expected version 15, found 5/
  );
});


test("staging migration runner verifies least-privilege roles without broadening atlas_worker", async () => {
  const script = await readFile(new URL("../scripts/migrate-staging.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(script, /GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO atlas_worker/);
  assert.doesNotMatch(script, /ALTER DEFAULT PRIVILEGES[^\n]+TO atlas_worker/);
  assert.match(script, /atlas_api_runtime/);
  assert.match(script, /atlas_api_reader/);
  assert.match(script, /atlas_ingest_writer/);
  assert.match(script, /atlas_ingest_runtime/);
  assert.match(script, /atlas_backup_reader/);
  assert.match(script, /reader_no_login/);
  assert.match(script, /ingest_no_login/);
  assert.match(script, /worker_login_noinherit/);
  assert.match(script, /worker_can_set_reader_role/);
  assert.match(script, /ingest_runtime_login_noinherit/);
  assert.match(script, /ingest_runtime_can_set_writer_role/);
  assert.match(script, /ingest_runtime_direct_insert/);
  assert.match(script, /ingest_runtime_direct_user_read/);
  assert.match(script, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_worker/);
  assert.match(script, /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM atlas_worker/);
  assert.match(script, /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_ingest_runtime/);
  assert.match(script, /GRANT atlas_ingest_writer TO atlas_ingest_runtime WITH INHERIT FALSE, SET TRUE/);
  assert.match(script, /can_read_migration_ledger/);
  assert.match(script, /can_insert_migration_ledger/);
  assert.match(script, /can_update_migration_ledger/);
  assert.match(script, /can_delete_migration_ledger/);
  assert.match(script, /migration-ledger privilege verification failed/);
  assert.match(script, /Tenant RLS policy verification failed/);
});

test("staging migration RLS audit covers all seventeen protected tables", async () => {
  const script = await readFile(new URL("../scripts/migrate-staging.mjs", import.meta.url), "utf8");
  const match = script.match(/c\.relname IN\s*\(([^)]+)\)\s*AND c\.relrowsecurity/);
  assert.ok(match, "RLS protected-table audit query must be present");
  const actual = [...match[1].matchAll(/'([^']+)'/g)].map(entry => entry[1]).sort();
  assert.deepEqual(actual, [
    "agent_jobs",
    "audit_events",
    "endpoint_monitor_checks",
    "endpoint_monitors",
    "integration_registrations",
    "intelligence_benchmark_runs",
    "intelligence_certificates",
    "intelligence_cycles",
    "intelligence_iterations",
    "release_gate_definitions",
    "release_gate_evidence",
    "research_agent_tasks",
    "research_experiments",
    "scientific_publications",
    "scientific_replications",
    "watchlist_alerts",
    "watchlists"
  ]);
  assert.match(script, /Number\(rls\.protected_tables\) !== 17/);
  assert.match(script, /Number\(rls\.expected_policies\) !== 36/);
});

