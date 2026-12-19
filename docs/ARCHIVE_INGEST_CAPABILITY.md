# ATLAS archive-ingest database capability

Status: staging rollout design. This does not authorize production role changes or deployment.

## Why the split is required

The authenticated `POST /api/knowledge/archive-ingest` route persists user-submitted archive records into the shared knowledge graph and appends an audit event. The Render API login `atlas_api_runtime` is intentionally read-only for global graph tables. Granting graph mutation back to that broad API login would weaken the ingestion boundary.

The route now requires `ATLAS_ARCHIVE_DATABASE_URL` and passes the archive writes through a separate connection. If the capability is not configured, the route returns HTTP 503 rather than attempting writes with the general API identity.

## Staging identity contract

Create a dedicated LOGIN role named `atlas_archive_runtime` on the isolated Neon staging branch/database only, and let the ACL script create the separate NOLOGIN `atlas_archive_writer` capability role. The login must be:

- LOGIN, NOINHERIT, non-superuser, non-CREATEROLE, non-CREATEDB, non-REPLICATION and non-BYPASSRLS.
- A member of NOLOGIN capability role `atlas_archive_writer` with `INHERIT FALSE, SET TRUE`. The capability role can only read/upsert graph nodes and edges, append attributable audit events, and use the two required sequences.
- Granted no direct table or sequence privileges.
- Used only with the staging `atlas_staging` database.

Apply `cloudflare/staging-archive-runtime-least-privilege.sql` after creating the login. The script revokes direct grants, establishes SET-only membership, removes future default grants, and verifies the role contract. Do not apply it to production.

## Transaction behavior

For each archive batch, the API connection:

1. Begins one transaction.
2. Executes `SET LOCAL ROLE atlas_archive_writer` on that same connection.
3. Sets transaction-local `atlas.user_id` to the authenticated owner, solely for the audit-event RLS policy.
4. Upserts the source node, archive nodes and source edges, then appends the owner-attributed audit event.
5. Commits the batch atomically or rolls back every write.

Startup validation checks `session_user=atlas_archive_runtime`, `current_user=atlas_archive_writer`, the expected database name, non-elevated login/capability attributes and SET-only membership. The role is not accepted if any identity check fails.

## Provisioning sequence

1. Create `atlas_archive_runtime` in Neon on project `ATLAS-staging-isolated`, branch `br-fancy-lake-b6www71k`, database `atlas_staging`. Store its generated password in the staging secret manager; never commit it.
2. Apply the staging archive-role ACL script and independently query the login attributes, role membership, direct grants and database identity.
3. Add the resulting connection string as Render staging secret `ATLAS_ARCHIVE_DATABASE_URL`; do not place it in GitHub, Wrangler configuration, or client-side code.
4. Deploy the repository-backed Render staging app from a CI-passing commit.
5. Run a controlled authenticated archive-ingest test with a staging test account, verify the graph nodes/edges and matching audit event, and confirm the API login itself still cannot write graph rows.
6. Keep the archive endpoint unavailable until all role and runtime checks pass.

Production credentials, roles, services and data remain untouched.
