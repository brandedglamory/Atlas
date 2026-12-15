# Isolated staging database migration runbook

This workflow is for the separate Neon project `ATLAS-staging-isolated` only. It must never be pointed at production.

## Credential separation

- `ATLAS_STAGING_MIGRATION_DATABASE_URL` is a GitHub Actions environment secret in environment `test`. It must connect directly to database `atlas_staging` as `atlas_owner`.
- The application uses the restricted `atlas_worker` login as `DATABASE_URL`.
- Never place the migration-owner URL in the application runtime environment.
- Never set `ATLAS_TEST_MODE=true` outside disposable CI integration tests.

## Run

1. Add the dedicated `atlas_owner` connection URL as the `ATLAS_STAGING_MIGRATION_DATABASE_URL` secret in the GitHub Actions `test` environment. Do not paste it into chat or source control.
2. Open the manual workflow: [ATLAS staging database migrations](../.github/workflows/atlas-staging-migrate.yml).
3. Run it manually and retain its successful run URL and redacted output.
4. Configure the staging application with the `atlas_worker` connection URL and `ATLAS_RUN_MIGRATIONS=false`.
5. The application verifies that `schema_migrations` is at the latest version before it starts; it fails closed if the schema is behind.

The script refuses to run unless the connected identity is exactly `atlas_owner` on `atlas_staging`. It applies the versioned migrations transactionally, grants the runtime role SELECT/INSERT/UPDATE/DELETE on application tables and USAGE/SELECT on sequences, and establishes matching default privileges for future objects. It then explicitly revokes INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER on `schema_migrations` and verifies that the runtime role can read—but cannot modify—the migration ledger. This is a targeted privilege reduction; it does not yet provide tenant-level RLS isolation. It does not create users, seed records, or copy production data.

## Scope and evidence

This is a manual staging-only database write. It does not deploy the application, modify Cloudflare, create R2 buckets, or touch production. The runtime role must continue to have no schema CREATE, superuser, role-creation, database-creation, or RLS-bypass privileges.
