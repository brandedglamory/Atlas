# ATLAS isolated staging knowledge ingestion

This is a separate Worker. It does not reuse the production monitor worker or its `DATABASE_URL`. It binds only to the existing isolated staging Hyperdrive configuration and refuses to run unless the database identity is `atlas_worker`, database is `atlas_staging`, schema is v6, and the role has the required INSERT grants.

## Behaviour

- Authenticated `POST /run` is available for deliberate manual runs; the deployed Worker also runs on a five-minute Cloudflare Cron Trigger.
- Scheduled runs do not require or expose the bearer token; public manual POST requests still require the `ATLAS_INGEST_TOKEN` secret.
- Fetches live USGS earthquakes, NASA EONET open natural events and the official GDACS 24-hour disaster RSS feed.
- GDACS provides independently attributed natural-disaster coverage when NASA EONET is rate-limited; NASA remains separately recorded and is never relabelled as GDACS.
- Validates provider response shapes and record identity before writes.
- Uses stable IDs and PostgreSQL upserts, so repeated runs update existing records rather than duplicate them.
- Preserves provider URLs, provider event timestamps, categories and coordinates.
- Does not delete old graph data.
- If a provider is unavailable, the other live providers may still be ingested and the response records each provider independently. If all providers fail, no database writes are attempted.
- HTTP 429 responses are recorded as provider-degraded without immediate retries; transient 5xx responses receive bounded retries. This avoids amplifying provider rate limits.
- A database transaction wraps each run; an identity or write failure rolls back the run.
- Successful or partial runs append one `audit_events` record and one `source_checks` record per provider (USGS, NASA EONET and GDACS) in the same transaction as graph upserts. The audit records include request ID, provider outcomes and accepted/rejected counts, but never the bearer token.
- No production connection, data, secret or binding is referenced.

## Staging database permissions

The current Hyperdrive binding uses a transitional shared `atlas_worker` login. Its staging grants are restricted to the union of the two prepared least-privilege roles:

- Read-only access to `knowledge_nodes`, `knowledge_edges`, `source_checks`, `audit_events` and `schema_migrations`.
- INSERT/UPDATE only on graph nodes and edges.
- INSERT only on provider checks and audit events.
- USAGE only on the three sequences required by those inserts.
- No DELETE privileges and no access to `users` or `sessions`.

The `atlas_api_reader` role is `NOLOGIN`, SELECT-only, and is the only role membership granted to `atlas_worker` with `INHERIT FALSE, SET TRUE`. The API Worker executes `SET ROLE atlas_api_reader` before each database query; the authenticated isolation probe does the same while verifying the login and effective role. The scheduled ingestion Worker continues to use the `atlas_worker` login directly for its narrow write operations. The `atlas_ingest_writer` role is `NOLOGIN` and reserved for a future separate Hyperdrive login. This improves the API's database boundary but does not replace distinct service credentials; the shared login still has direct ingestion write privileges. The staging-only ACL script is `cloudflare/staging-worker-least-privilege.sql`. Never run it against production.

## Secret and deployment

Before deployment, configure a random token of at least 32 characters as the Worker secret `ATLAS_INGEST_TOKEN`. Do not place it in source control, plain-text vars, logs or chat. Deploy with:

```sh
bun install --frozen-lockfile
bun test cloudflare/atlas-staging-ingest.test.mjs cloudflare/gdacs-rss.test.mjs
bunx wrangler@4 deploy --config cloudflare/wrangler.atlas-staging-ingest.jsonc
bunx wrangler@4 secret put ATLAS_INGEST_TOKEN --config cloudflare/wrangler.atlas-staging-ingest.jsonc
```

The `/run` endpoint is not usable until the secret is configured. Keep the token in a secure password manager and call the endpoint with an HTTPS Bearer authorization header. Never expose the token to the mobile app.

## Trigger

`POST https://atlas-staging-ingest.<account-subdomain>.workers.dev/run`

The deployed schedule is `*/5 * * * *` (every five minutes). The staging deployment gate requires fresh successful USGS and GDACS ingestion plus a recent NASA status; NASA unavailability is surfaced as a warning and the dashboard remains DEGRADED. Verify the latest `audit_events` row and provider-specific `source_checks` before treating provider coverage as healthy.
