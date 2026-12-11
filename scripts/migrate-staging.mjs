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

  await sql.begin(async tx => {
    await tx.unsafe("GRANT USAGE ON SCHEMA public TO atlas_worker");
    await tx.unsafe("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO atlas_worker");
    await tx.unsafe("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO atlas_worker");
    await tx.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO atlas_worker");
    await tx.unsafe("ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO atlas_worker");
  });

  const migration = await assertMigrationsCurrent(sql);
  const privileges = await sql.unsafe(`SELECT
    has_table_privilege('atlas_worker', 'public.users', 'SELECT') AS can_select_users,
    has_table_privilege('atlas_worker', 'public.users', 'INSERT') AS can_insert_users,
    has_table_privilege('atlas_worker', 'public.users', 'UPDATE') AS can_update_users,
    has_table_privilege('atlas_worker', 'public.users', 'DELETE') AS can_delete_users,
    has_sequence_privilege('atlas_worker', 'public.audit_events_id_seq', 'USAGE') AS can_use_audit_sequence`);
  if (!Object.values(privileges[0] || {}).every(Boolean)) {
    throw new Error("Runtime role privilege verification failed");
  }

  console.log(JSON.stringify({
    status: "PASS",
    database: identity[0].database,
    migrationRole: identity[0].role,
    migrationVersion: migration.appliedVersion,
    runtimeRole: "atlas_worker",
    runtimePrivileges: privileges[0]
  }, null, 2));
  console.log("ATLAS staging migrations: PASS");
} finally {
  await sql.end({ timeout: 5 });
}
