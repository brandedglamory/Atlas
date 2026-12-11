# ATLAS Cloudflare Enhancement Architecture
Date: 2026-12-11
Status: proposed architecture; no Cloudflare resources provisioned or production traffic changed.

## Account inventory (read-only)

The authenticated Cloudflare account currently has:
- 0 Workers scripts
- 0 Workers KV namespaces
- 0 D1 databases
- 0 zones/domains
- R2 API reports that R2 must first be enabled in the Cloudflare Dashboard (HTTP 403, API error 10042).

There is no existing Cloudflare deployment to enhance in-place, no custom domain to attach, and no Cloudflare Worker currently serving ATLAS. Railway PostgreSQL remains the production system of record.

## Deployment safety decision

The previous gateway configuration pointed to the production Railway hostname despite being named staging. That is not acceptable for an isolated staging deployment. The gateway now requires all of the following before proxying:
- `ATLAS_ENV=staging`;
- a separately configured `ATLAS_ORIGIN`;
- an exact `ATLAS_STAGING_ORIGIN_HOST` match;
- a hostname different from the hard-denied production Railway hostname.

Missing, production, or mismatched settings fail closed with HTTP 503. The committed Wrangler configuration contains no upstream hostname or credentials. It keeps `workers_dev=false` and has no routes or custom domains.

## Recommended architecture

### Phase 1 — Isolated staging edge entry point

Create an isolated ATLAS edge Worker only after a separate Railway staging service and PostgreSQL database exist:
- Reverse proxy only explicitly approved staging routes.
- Preserve session cookies only after same-origin cookie behavior is validated.
- Never cache authenticated or personalized responses.
- Keep the Worker private until a reviewed access path is available.
- Do not change production DNS, Railway services, credentials, or database.

### Phase 2 — Database connection optimization

Keep Railway PostgreSQL as the source of truth. Evaluate Cloudflare Hyperdrive only after the staging Worker can securely reach the staging PostgreSQL endpoint:
- Preserve schema and transaction semantics.
- Measure p50/p95 latency, connection count, pool saturation, and query performance.
- Do not migrate data to D1 merely to use another Cloudflare product.

### Phase 3 — Reliable intelligence ingestion

Use Cloudflare Queues only after feed validation and idempotency are implemented:
- Separate source fetch from normalization and database persistence.
- Validate HTTP status, content type, schema, timestamps, and source identity.
- Track per-source last-success time, freshness, record counts, and errors.
- Use bounded batches, retry/backoff, deduplication keys, a dead-letter queue, and controlled replay.
- Preserve original source URLs, retrieval timestamps, attribution, and confidence/provenance.
- A successful queue enqueue is not proof of successful source ingestion.

### Phase 4 — Object storage and recovery

Enable R2 in the Cloudflare Dashboard before creating a bucket. Once enabled:
- Store encrypted backup exports and large archive payloads in a private bucket.
- Keep metadata and indexes in PostgreSQL.
- Use lifecycle/retention rules and periodic restore drills.
- Never make backups public.
- Verify backup integrity and isolated restore before declaring recovery coverage.

### Phase 5 — AI gateway and agent controls

Evaluate AI Gateway for J.A.R.V.I.S./ATLAS model traffic only after checking compatibility with the existing OpenRouter integration:
- Enable spend limits and rate limits.
- Redact sensitive prompts and responses.
- Keep provider keys as secrets, never in Git.
- Do not cache private prompts or user-specific responses without proven isolation.

### Phase 6 — Application security and delivery

After a domain is registered and added to Cloudflare:
- Configure DNS, TLS, WAF managed protections, and rate limiting.
- Add Turnstile with server-side Siteverify to public signup or high-risk forms.
- Use Cloudflare Access for private operator/admin surfaces while preserving application roles and audit logs.
- Consider Workers Static Assets only after reproducible frontend builds are separated from the embedded Bun source.
- Enable Workers Logs and Traces.

## Required deployment gates

1. Reproduce and resolve the archive-ingest 404 in isolated staging.
2. Provision a separate staging Railway service and PostgreSQL database with no production data or credentials.
3. Prove Worker origin proxy behavior, session cookies, CSRF, authorization and non-cacheable responses.
4. Prove queue retry, duplicate delivery, dead-letter and replay behavior.
5. Verify backup object integrity and restore.
6. Obtain explicit approval before production DNS cutover, database migration, or destructive changes.

## Cost and access notes

- No Cloudflare Worker, database, namespace, or zone was created by this assessment.
- R2 is not enabled in the account; dashboard activation is required before R2 APIs can be used.
- The account currently has no zone, so custom hostname/DNS/WAF configuration cannot be applied yet.
- Check plan limits and pricing before enabling paid services or high-volume features.
- This architecture augments Railway first; it does not replace production prematurely.
