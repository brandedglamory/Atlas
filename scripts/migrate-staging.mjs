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

    // The application and staging gateways may read the ledger to report schema
    // state, but normal runtime credentials must never rewrite migration history.
    await tx.unsafe("REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.schema_migrations FROM atlas_worker");
  });

  const migration = await assertMigrationsCurrent(sql);
  const privileges = await sql.unsafe(`SELECT
    has_table_privilege('atlas_worker', 'public.schema_migrations', 'SELECT') AS can_read_migration_ledger,
    has_table_privilege('atlas_worker', 'public.schema_migrations', 'INSERT') AS can_insert_migration_ledger,
    has_table_privilege('atlas_worker', 'public.schema_migrations', 'UPDATE') AS can_update_migration_ledger,
    has_table_privilege('atlas_worker', 'public.schema_migrations', 'DELETE') AS can_delete_migration_ledger,
    has_sequence_privilege('atlas_worker', 'public.audit_events_id_seq', 'USAGE') AS can_use_audit_sequence`);
  if (
    privileges[0]?.can_read_migration_ledger !== true ||
    privileges[0]?.can_insert_migration_ledger !== false ||
    privileges[0]?.can_update_migration_ledger !== false ||
    privileges[0]?.can_delete_migration_ledger !== false ||
    privileges[0]?.can_use_audit_sequence !== true
  ) {
    throw new Error("Runtime role migration-ledger privilege verification failed");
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
