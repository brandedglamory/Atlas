export const backupStatusReadVerificationMigration = {
  version: 11,
  name: "backup_status_read_verification",
  statements: [
    "DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_backup_status_writer') THEN EXECUTE 'GRANT SELECT ON TABLE public.backup_runs TO atlas_backup_status_writer'; END IF; END $$"
  ]
};
