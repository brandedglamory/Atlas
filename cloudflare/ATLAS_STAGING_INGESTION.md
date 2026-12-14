# ATLAS isolated staging knowledge ingestion

This is a separate Worker. It does not reuse the production monitor worker or its `DATABASE_URL`. It binds only to the existing isolated staging Hyperdrive configuration and refuses to run unless the database identity is `atlas_worker`, database is `atlas_staging`, schema is v6, and the role has the required INSERT grants.

## Behaviour

- Manual authenticated `POST /run` only; no cron, queue, public GET trigger or automatic schedule.
- Fetches live USGS earthquakes and NASA EONET open natural events.
- Validates provider response shapes and record identity before writes. Provider redirects are rejected, JSON content types are enforced, and response bodies are capped at 5 MiB before parsing.
- Uses stable IDs and PostgreSQL upserts, so repeated runs update existing records rather than duplicate them.
- Preserves provider URLs, provider event timestamps, categories and coordinates.
- Does not delete old graph data.
- If one source is unavailable, the other may still be ingested and the response reports partial status. If both fail, no database writes are attempted.
- A database transaction wraps each run; an identity or write failure rolls back the run.
- Successful or partial runs append one `audit_events` record and one `source_checks` record per provider in the same transaction as graph upserts. The audit records include request ID, provider outcomes and accepted/rejected counts, but never the bearer token.
- No production connection, data, secret or binding is referenced.

## Secret and deployment

Before deployment, configure a random token of at least 32 characters as the Worker secret `ATLAS_INGEST_TOKEN`. Do not place it in source control, plain-text vars, logs or chat. Deploy with:

```sh
bun install --frozen-lockfile
bun test cloudflare/atlas-staging-ingest.test.mjs
bunx wrangler@4 deploy --config cloudflare/wrangler.atlas-staging-ingest.jsonc
bunx wrangler@4 secret put ATLAS_INGEST_TOKEN --config cloudflare/wrangler.atlas-staging-ingest.jsonc
```

The `/run` endpoint is not usable until the secret is configured. Keep the token in a secure password manager and call the endpoint with an HTTPS Bearer authorization header. Never expose the token to the mobile app.

## Trigger

`POST https://atlas-staging-ingest.<account-subdomain>.workers.dev/run`

The first run must be deliberately triggered by an operator. No scheduled ingestion is enabled by this change.
