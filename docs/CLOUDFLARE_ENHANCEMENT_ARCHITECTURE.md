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

This means there is no existing Cloudflare deployment to enhance in-place, no custom domain to attach, and no Cloudflare Worker currently serving ATLAS. The existing Railway application and PostgreSQL remain the production system of record.

## Recommended architecture

### Phase 1 — Edge entry point, without moving the database
Create an isolated ATLAS edge Worker on a workers.dev hostname, initially in staging only:
- Reverse proxy only the explicitly approved ATLAS public routes to the current Railway origin.
- Preserve cookies and authorization headers; never cache authenticated or personalized responses.
- Add strict security headers, request-size limits, method/path allowlists, origin validation where applicable, and structured error responses.
- Add request IDs and structured logs/traces; redact cookies, authorization headers, query secrets, and personal data.
- Keep Railway origin reachable during validation; do not switch production DNS or remove the existing Railway domain.
- Do not proxy administrative or write endpoints until auth and CSRF behavior are integration-tested.

### Phase 2 — Database connection optimization
Keep Railway PostgreSQL as the source of truth. Evaluate Cloudflare Hyperdrive only after a Worker is established and the Railway PostgreSQL endpoint is reachable securely from Cloudflare:
- Use Hyperdrive pooling with the existing PostgreSQL driver.
- Preserve the existing schema and transaction semantics.
- Measure p50/p95 latency, connection count, pool saturation, and query performance before and after.
- Do not migrate data to D1; ATLAS has relational graph data and an existing PostgreSQL deployment.

### Phase 3 — Reliable intelligence ingestion
Use Cloudflare Queues for durable ingestion work only after feed validation and idempotency are implemented:
- Separate source fetch from normalization and database persistence.
- Validate HTTP status, content type, schema, timestamps, and source identity.
- Track per-source last-success time, freshness, record counts, and errors.
- Use bounded batches, retry/backoff, deduplication keys, and a dead-letter queue.
- Preserve original source URLs, retrieval timestamps, attribution, and confidence/provenance.
- Never present a successful queue invocation as proof of successful source ingestion.

### Phase 4 — Object storage and recovery
Enable R2 in the Cloudflare Dashboard before creating a bucket. Once enabled:
- Store encrypted/exported backup objects and large archive payloads in a private bucket.
- Keep metadata and indexes in PostgreSQL; do not treat object storage as the graph database.
- Use lifecycle/retention rules and periodic restore drills.
- Do not make backups public; use short-lived authorized access or Worker bindings.
- Verify backup integrity and isolated restore before declaring recovery coverage.

### Phase 5 — AI gateway and agent controls
Evaluate AI Gateway for J.A.R.V.I.S./ATLAS model traffic:
- Route supported provider calls through a gateway only after confirming endpoint compatibility with the existing OpenRouter integration.
- Enable request logging with sensitive prompt/response redaction, spend limits, and rate limits.
- Keep provider keys as Worker secrets, never in Git.
- Add model/provider fallback only with explicit policy and observable outcomes.
- Do not enable caching for private prompts or user-specific responses unless privacy and cache-key isolation are proven.

### Phase 6 — Application security and delivery
After a domain is registered and added to Cloudflare:
- Configure DNS, TLS, WAF managed protections, and rate limiting.
- Add Turnstile to public signup or high-risk forms with server-side Siteverify.
- Use Cloudflare Access for private operator/admin surfaces only; preserve application-level roles and audit logs.
- Consider Workers Static Assets for the frontend after the app is separated from its current embedded Bun source and has reproducible builds.
- Enable Workers Logs and Traces; use low trace sampling in production and higher sampling in staging.

## Required deployment gates

1. Recover and validate source in GitHub; keep the recovery branch separate from main until reviewed.
2. Reproduce and resolve the archive-ingest 404 in a staging environment.
3. Add automated tests for authentication, authorization, CSRF, ingestion, graph reads, audit events, and error paths.
4. Prove Worker origin proxy behavior with session cookies and non-cacheable authenticated requests.
5. Verify Hyperdrive connection support and placement against the actual Railway PostgreSQL region.
6. Prove queue retry, duplicate delivery, dead-letter, and replay behavior.
7. Verify backup object integrity and restore.
8. Obtain explicit approval before production DNS cutover, database migration, or any destructive change.

## Cost and access notes

- No Cloudflare Worker, database, namespace, or zone was created by this assessment.
- R2 is not enabled in the account; dashboard activation is required before R2 APIs can be used.
- The account currently has no zone, so custom hostname/DNS/WAF configuration cannot be applied yet.
- Check current plan limits and pricing before enabling paid services or high-volume features.
- This architecture is designed to augment the existing Railway production system first, not replace it prematurely.
