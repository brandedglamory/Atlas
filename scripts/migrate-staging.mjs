import postgres from "postgres";
import { assertMigrationsCurrent, runMigrations } from "../src/migrations.mjs";

const connectionString = Bun.env.ATLAS_STAGING_MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("ATLAS_STAGING_MIGRATION_DATABASE_URL is required");

const sql = postgres(connectionString, {
  max: 1,
  connect_timeout: 10,
  idle_timeout: 5,
  ssl: "require"
});

try {
  const identity = await sql.unsafe("SELECT current_user AS role, current_database() AS database");
  if (identity[0]?.role !== "atlas_owner" || identity[0]?.database !== "atlas_staging") {
    throw new Error("Refusing migration: expected atlas_owner on atlas_staging");
  }

  await runMigrations(sql);
  const migration = await assertMigrationsCurrent(sql);

  const roleRows = await sql.unsafe(`SELECT
    (SELECT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles WHERE rolname='atlas_api_runtime') AS api_runtime_safe,
    (SELECT rolcanlogin FROM pg_roles WHERE rolname='atlas_api_reader') AS reader_login,
    (SELECT rolcanlogin FROM pg_roles WHERE rolname='atlas_ingest_writer') AS ingest_login,
    (SELECT rolcanlogin FROM pg_roles WHERE rolname='atlas_backup_reader') AS backup_login,
    has_table_privilege('atlas_api_runtime','public.users','SELECT') AS api_runtime_read_users,
    has_table_privilege('atlas_api_runtime','public.sessions','SELECT') AS api_runtime_read_sessions,
    has_table_privilege('atlas_worker','public.users','SELECT') AS worker_read_users,
    has_table_privilege('atlas_worker','public.sessions','SELECT') AS worker_read_sessions,
    has_table_privilege('atlas_worker','public.knowledge_nodes','SELECT') AS worker_read_graph,
    has_table_privilege('atlas_worker','public.audit_events','INSERT') AS worker_insert_audit,
    has_table_privilege('atlas_api_reader','public.users','SELECT') AS reader_read_users,
    has_table_privilege('atlas_api_reader','public.sessions','SELECT') AS reader_read_sessions,
    has_table_privilege('atlas_api_reader','public.audit_events','SELECT') AS reader_read_audit,
    has_table_privilege('atlas_api_reader','public.knowledge_nodes','INSERT') AS reader_write_graph,
    has_table_privilege('atlas_ingest_writer','public.users','SELECT') AS ingest_read_users,
    has_table_privilege('atlas_ingest_writer','public.sessions','SELECT') AS ingest_read_sessions,
    has_table_privilege('atlas_ingest_writer','public.knowledge_nodes','INSERT') AS ingest_insert_graph,
    has_table_privilege('atlas_ingest_writer','public.knowledge_nodes','UPDATE') AS ingest_update_graph,
    has_table_privilege('atlas_ingest_writer','public.knowledge_nodes','DELETE') AS ingest_delete_graph,
    has_table_privilege('atlas_ingest_writer','public.audit_events','INSERT') AS ingest_insert_audit,
    has_table_privilege('atlas_ingest_writer','public.audit_events','SELECT') AS ingest_read_audit,
    has_table_privilege('atlas_backup_reader','public.users','SELECT') AS backup_read_users,
    has_table_privilege('atlas_backup_reader','public.sessions','SELECT') AS backup_read_sessions,
    has_table_privilege('atlas_backup_reader','public.users','INSERT') AS backup_write_users,
    has_table_privilege('atlas_backup_reader','public.users','UPDATE') AS backup_update_users,
    has_table_privilege('atlas_backup_reader','public.users','DELETE') AS backup_delete_users`);
  const roles = roleRows[0] || {};
  const mustBeTrue = [
    "api_runtime_safe", "reader_login", "ingest_login", "backup_login", "api_runtime_read_users", "api_runtime_read_sessions",
    "worker_read_graph", "worker_insert_audit", "reader_read_audit",
    "ingest_insert_graph", "ingest_update_graph", "ingest_insert_audit",
    "backup_read_users", "backup_read_sessions"
  ];
  const mustBeFalse = [
    "worker_read_users", "worker_read_sessions",
    "reader_read_users", "reader_read_sessions", "reader_write_graph",
    "ingest_read_users", "ingest_read_sessions", "ingest_delete_graph", "ingest_read_audit",
    "backup_write_users", "backup_update_users", "backup_delete_users"
  ];
  if (mustBeTrue.some(key => roles[key] !== true) || mustBeFalse.some(key => roles[key] !== false)) {
    throw new Error("Least-privilege role verification failed");
  }

  const rlsRows = await sql.unsafe(`SELECT
    (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN
      ('watchlists','agent_jobs','endpoint_monitors','integration_registrations','audit_events','endpoint_monitor_checks','watchlist_alerts')
      AND c.relrowsecurity) AS protected_tables,
    (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND policyname IN
      ('watchlists_tenant_isolation','agent_jobs_tenant_isolation','endpoint_monitors_tenant_isolation',
       'integration_registrations_tenant_isolation','audit_events_tenant_isolation','audit_events_system_reader',
       'audit_events_worker_insert','endpoint_monitor_checks_tenant_isolation','watchlist_alerts_tenant_isolation')) AS expected_policies`);
  const rls = rlsRows[0] || {};
  if (Number(rls.protected_tables) !== 7 || Number(rls.expected_policies) !== 9) {
    throw new Error("Tenant RLS policy verification failed");
  }

  console.log(JSON.stringify({
    status: "PASS",
    database: identity[0].database,
    migrationRole: identity[0].role,
    migrationVersion: migration.appliedVersion,
    runtimeRole: "atlas_api_runtime",
    ingestionRole: "atlas_ingest_writer",
    readerRole: "atlas_api_reader",
    backupRole: "atlas_backup_reader",
    roleChecks: roles,
    rlsChecks: rls
  }, null, 2));
  console.log("ATLAS staging migrations and least-privilege checks: PASS");
} finally {
  await sql.end({ timeout: 5 });
}
