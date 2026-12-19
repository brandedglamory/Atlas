# ATLAS isolated staging knowledge ingestion

This is a separate Worker. It does not reuse the production monitor Worker or its DATABASE_URL. It binds only to the isolated staging Hyperdrive configuration and refuses to run unless the database identity is the expected staging identity, the database is atlas_staging, the schema is v7, and the role has the required INSERT grants.

## Behaviour

- Authenticated POST /run is available for deliberate manual runs; the deployed Worker also runs on a five-minute Cloudflare Cron Trigger.
- Scheduled runs do not require or expose the bearer token; public manual POST requests still require the ATLAS_INGEST_TOKEN secret.
- Fetches live USGS earthquakes, NASA EONET open natural events and the official GDACS 24-hour disaster RSS feed.
- GDACS provides independently attributed natural-disaster coverage when NASA EONET is rate-limited; NASA remains separately recorded and is never relabelled as GDACS.
- Validates provider response shapes and record identity before writes.
- Uses stable IDs and PostgreSQL upserts, so repeated runs update existing records rather than duplicate them.
- Preserves provider URLs, provider event timestamps, categories and coordinates.
- Does not delete old graph data.
- If a provider is unavailable, the other live providers may still be ingested and the response records each provider independently. If all providers fail, no database writes are attempted.
- HTTP 429 responses are recorded as provider-degraded without immediate retries; transient 5xx responses receive bounded retries. This avoids amplifying provider rate limits.
- A database transaction wraps each run; an identity or write failure rolls back the run.
- Successful or partial runs append one audit_events record and one source_checks record per provider (USGS, NASA EONET and GDACS) in the same transaction as graph upserts. Audit records include request ID, provider outcomes and accepted/rejected counts, but never the bearer token.
- No production connection, data, secret or binding is referenced.

## Staging database permissions

The current Hyperdrive binding uses the transitional shared atlas_worker login. A live catalog audit on 2026-12-16 confirmed:

- atlas_worker is LOGIN and NOINHERIT, with no SUPERUSER, CREATEROLE, CREATEDB or BYPASSRLS attributes. It has only the atlas_api_reader membership, with INHERIT FALSE and SET TRUE.
- atlas_api_reader is currently LOGIN-enabled (not yet the intended NOLOGIN capability role) and has SELECT-only grants on the five global intelligence, source-check, audit and migration tables. It has no table write grants.
- atlas_ingest_writer is currently LOGIN-enabled (not yet the intended NOLOGIN capability role) and has only the restricted ingestion grants. The running ingestion Worker continues to use atlas_worker directly.
- atlas_backup_reader is a separate LOGIN role with SELECT-only grants for the backup service.
- The isolated staging database is at schema version 6; tenant RLS migration 0007 is pending and no public application tables currently have RLS enabled.

The API Worker source executes SET ROLE atlas_api_reader before database query paths. The authenticated isolation probe is designed to verify the login and effective role, role attributes, privileges, memberships and connectable databases. Runtime verification remains a release gate.

The target NOLOGIN settings and default-privilege restrictions are in cloudflare/staging-worker-least-privilege.sql. That staging-only script has not yet been applied. Never run it against production. The shared atlas_worker login still has direct ingestion write privileges, so the shared Hyperdrive is transitional and is not equivalent to separate service credentials.

## Secret and deployment

Before deployment, configure a random token of at least 32 characters as the Worker secret ATLAS_INGEST_TOKEN. Do not place it in source control, plain-text vars, logs or chat. Deploy with:

```sh
bun install --frozen-lockfile
bun test cloudflare/atlas-staging-ingest.test.mjs cloudflare/gdacs-rss.test.mjs
bunx wrangler@4 deploy --config cloudflare/wrangler.atlas-staging-ingest.jsonc
bunx wrangler@4 secret put ATLAS_INGEST_TOKEN --config cloudflare/wrangler.atlas-staging-ingest.jsonc
```

The /run endpoint is not usable until the secret is configured. Keep the token in a secure password manager and call the endpoint with an HTTPS Bearer authorization header. Never expose the token to the mobile app.

## Trigger

POST https://atlas-staging-ingest.<account-subdomain>.workers.dev/run

The deployed schedule is */5 * * * * (every five minutes). The staging deployment gate requires fresh successful USGS and GDACS ingestion plus a recent NASA status; NASA unavailability is surfaced as a warning and the dashboard remains DEGRADED. Verify the latest audit_events row and provider-specific source_checks before treating provider coverage as healthy.

---

## Dedicated ingestion database identity — 2026-12-17

The staging ingestion Worker is moving from the shared `atlas_worker` Hyperdrive login to a dedicated `atlas_ingest_runtime` login and `atlas_ingest_writer` capability role.

- New Hyperdrive config: `atlas-staging-ingest-runtime-20261217` (ID `555bfbfafde04ba2a7d1d0b6407d86db`).
- Login: `atlas_ingest_runtime` (`NOINHERIT`, no superuser/role/database creation/bypass privileges, no direct table or sequence grants).
- Effective transaction role: `atlas_ingest_writer` (`NOLOGIN`, membership `INHERIT FALSE, SET TRUE`).
- The Worker executes `SET LOCAL ROLE atlas_ingest_writer` inside each transaction and checks the login role, effective role, membership flags, schema version and capability grants before ingestion.
- The API Worker continues to use the existing API Hyperdrive login `atlas_worker` and assumes `atlas_api_reader`; the API health check is being strengthened to require zero direct table privileges on the login.
- The generated ingestion password is stored only in the Neon role and Cloudflare Hyperdrive configuration; never place it in Wrangler JSONC, GitHub or logs.

Provisioning has been completed in the isolated `atlas_staging` Neon branch and the Hyperdrive config is created. Worker source, config, tests and deploy workflow are prepared on branch `atlas/staging-ingest-role-separation-2026-12-17`; they are not active until CI and the staging deployment succeed. After the new ingestion Worker is verified, apply `staging-worker-least-privilege.sql` to `atlas_staging` to revoke direct grants from the API login. Never apply this staging ACL change to production.
## Rollout completed — 2026-12-17

The dedicated ingestion runtime is active. Cloudflare deployed `atlas-staging-ingest` version `89390ff8-8489-46a3-8eb9-e9129e58174c` with the new Hyperdrive config `555bfbfafde04ba2a7d1d0b6407d86db` and retained the five-minute cron. The scheduled run at 04:20:30 UTC passed the login/effective-role checks and persisted USGS (201 accepted), GDACS (14 accepted) and NASA EONET (100 accepted) records, graph upserts and the completion audit event.

The `atlas_worker` API login now has no direct table or sequence privileges and assumes only `atlas_api_reader`. The `atlas_ingest_runtime` login has no direct table or sequence privileges and assumes only `atlas_ingest_writer`. The Render application and backup reader remain on their separate database identities.

The API Worker was updated to version `1f877432-6630-4681-af55-b7748da9eebc`; live health, graph, ingestion-status and intelligence endpoints returned HTTP 200 after all reader-identity projections were aligned. This rollout is staging-only; production remains untouched.
## Render runtime graph write boundary — 2026-12-17

The Render application login `atlas_api_runtime` is now `NOINHERIT`, can read the global graph, but cannot insert/update graph nodes or edges and cannot use the graph edge sequence. Its account/tenant CRUD, audit append and backup-run privileges remain intact. A live read-only check as this role confirmed the graph is readable (1,578 nodes / 1,703 edges) while graph insert/update are false. All global graph mutations are now reserved for `atlas_ingest_writer`.

## Live staging verification — 2026-12-19

This section supersedes earlier role and schema snapshots in the historical rollout notes above.

- The isolated Neon `atlas_staging` main branch is at schema version 9.
- `atlas_worker` and `atlas_ingest_runtime` are LOGIN/NOINHERIT identities with no direct table or sequence grants; each successfully activated its one SET-only capability role in a live staging probe.
- `atlas_api_reader` and `atlas_ingest_writer` are now NOLOGIN/NOINHERIT capability roles. Their NOINHERIT hardening was applied to the staging branch and both login handshakes were re-tested successfully.
- The deployed Cloudflare `atlas-staging-ingest` Worker is at version `858bbb16-7a2c-4825-9688-a65d3bee9e19` (100% traffic), with its Hyperdrive binding and five-minute cron configured. Configuration is verified; this does not by itself prove a recent scheduled invocation succeeded.
- Migration 10 and the release-evidence writer remain unapplied to the main staging database. The isolated disposable restore database has been advanced to schema 10, but its restore ACL is not yet corrected: `atlas_restore_runner` remains an overprivileged LOGIN, and the new `atlas_restore_runtime` login still needs its direct grants revoked and SET-only capability installed. Do not run a restore until that handshake and the Render target URL are verified.
- No production database, Worker, credentials or traffic were changed.
