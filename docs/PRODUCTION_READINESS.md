# ATLAS production-readiness gates

This document is an evidence checklist, not a declaration that ATLAS is production-ready. A gate is complete only when its evidence is attached to the release record and independently verified.

## Release policy

- Keep production isolated from staging and development.
- Never use production credentials, customer data, or the production database in staging.
- Never mark a control complete because a dashboard flag was changed.
- No production deploy, schema migration, DNS switch, credential rotation, or traffic cutover without a reviewed release plan, restorable backup, and explicit operator approval.
- Preserve source provenance, provider timestamps, retrieval timestamps, validation outcomes, and confidence for all intelligence records.
- A valid empty provider feed is not an outage; an unavailable or malformed provider must be reported as degraded, never as zero activity.

## Current known blockers (verified 2026-12-11)

- The Railway project `ATLAS-staging` has an empty staging environment: no services, database, volumes, or buckets.
- The Railway production project has five live services and one 500 MB PostgreSQL volume. Its command-centre service has four staged changes; do not accept or deploy that patch as part of staging work.
- The repository README identifies the candidate branch as review-hardened source, not the source currently running in production.
- The J.A.R.V.I.S. and monitoring Railway Functions still use inline Bun Function images rather than repository-managed deployments.
- The `atlas-staging` Cloudflare Worker placeholder and workers.dev hostname have been reported deployed by the operator; the ATLAS application and Hyperdrive binding are not deployed or verified. Hyperdrive config listing currently succeeds but returns no configurations. Creating a configuration requires the `Hyperdrive Write` permission. R2 bucket listing returns HTTP 403 with Cloudflare error 10042 requesting dashboard activation.
- Cloudflare R2 bucket listing is blocked by the connected API token's missing Workers R2 Storage permissions (HTTP 403). R2 activation is therefore unconfirmed, not assumed disabled.
- The Cloudflare account currently has no active zones/domains. Do not create or expose an `atlas-public` bucket in phase one; public custom-domain delivery cannot be configured until a domain is active in this account.
- Mobile is read-only; native authentication, device builds, accessibility and security review remain open.
- External provider credentials/sender verification, backup restore evidence, South African legal and POPIA review remain release gates.

## R2 storage design (phase one)

- Create only private buckets: `atlas-archives`, `atlas-ingestion`, and `atlas-backups`.
- Keep raw archives, ingestion payloads, backups, and internal intelligence objects private by default. No public bucket or public object access in phase one.
- Serve approved private reports through short-lived presigned URLs using the R2 S3 API endpoint. Presigned URLs are not interchangeable with custom-domain URLs.
- Require service-specific, least-privilege credentials scoped to the required bucket and operations. Do not place S3 secrets in source control, client applications, logs, or chat.
- Verify object upload, retrieval, checksum/integrity, access denial across bucket boundaries, deletion policy, and restore procedures before marking storage ready.
- Enable R2 Data Access Logs where available and use them as supplementary telemetry only: delivery is asynchronous and best-effort, so these logs are not a complete audit record.
- Maintain ATLAS's own durable application audit trail for sensitive reads, writes, deletes, retention changes, and administrative actions.
- Evaluate bucket locks/object retention for backup and archive immutability. Define retention periods and legal holds before enabling irreversible retention settings.
- Revisit a public delivery bucket only after a domain is active in this Cloudflare account, a publication approval workflow exists, and public exposure has passed security review.

## Neon staging PostgreSQL isolation design

- Provision a separate Neon project for staging. Do not create a staging branch from the production project: Neon documents that child branches clone the parent branch's roles and databases.
- Create the application login role using SQL in the staging project, not the Neon Console/API role-creation flow or default CLI role creation. Neon documents that those managed creation paths grant `neon_superuser` membership by default; SQL-created roles are not automatically granted that membership.
- Grant the staging login only the required privileges on the staging database and required schema objects. Revoke broad `CONNECT` access from `PUBLIC` on any additional non-system application database in the staging project, then grant `CONNECT` only on the staging database.
- Neon owns the `postgres` and `template1` system databases with its internal `cloud_admin` role. Neon documents that `PUBLIC CONNECT` cannot be revoked on these databases; every login role can open a session on `postgres`, but `CONNECT` to one database grants no access to another database's data. The probe therefore excludes `postgres` and template databases from its application-database count, while still failing if any additional application database is connectable.
- Latest ACL audit: `atlas_worker` can connect to `atlas_staging` and Neon system database `postgres`. `PUBLIC CONNECT` is still present on `atlas_staging` itself. The current project has only the owner and worker roles, but exclusive database-connect permission has not been established; revoke `PUBLIC CONNECT` on `atlas_staging` and explicitly grant the intended login only after operator approval.
- Keep the staging project hostname, database, role and password independent from production. Do not import production role definitions or credentials.
- The authenticated read-only Worker probe at `/_internal/staging/db-isolation` checks server identity, current role/database, elevated PostgreSQL role attributes, inherited role memberships and all connectable application databases. It returns `PASS` only when there are no inherited roles and the current database is the only connectable application database. Neon system databases (`postgres`, `template1`, and PostgreSQL templates) are excluded from that application-database assertion.
- Before deploying the probe, set a high-entropy `ATLAS_STAGING_CHECK_TOKEN` using `npx wrangler secret put ATLAS_STAGING_CHECK_TOKEN --config cloudflare/wrangler.staging-connectivity.jsonc`; never commit or share its value. The probe never returns the database connection string and performs no writes.
- Replace the Wrangler Hyperdrive ID placeholder only with the config ID for the separately provisioned staging project. Do not deploy while the placeholder remains.

## Gate 1 — isolated infrastructure

- [ ] Dedicated staging compute provisioned.
- [ ] Dedicated staging PostgreSQL project provisioned, with an independently created least-privilege SQL login role and no production peering or credentials.
- [ ] Authenticated read-only Hyperdrive isolation probe returns PASS for role membership and connectable application database assertions.
- [ ] Dedicated private staging object storage provisioned with least-privilege access.
- [ ] Staging secrets stored in platform secret manager; no secrets in Git.
- [ ] Staging origin and hostname verified over HTTPS.
- [ ] Production and staging resource IDs, origins, databases and credentials documented as distinct.
- [ ] Resource limits, billing and backup retention reviewed.

Evidence: resource inventory, redacted configuration, TLS checks, and isolation test results.

## Gate 2 — reproducible build and database

- [ ] Bun 1.4.4 and frozen lockfile install succeed from a clean checkout.
- [ ] Application, monitoring worker, Cloudflare gateway and mobile typecheck/build succeed.
- [ ] CI tests pass, including disposable PostgreSQL 16 integration tests.
- [ ] All migrations apply to an empty staging database and are recorded in `schema_migrations`.
- [ ] Migration retry, lock contention, rollback/forward-recovery and connection-loss behavior tested.
- [ ] Staging backup and restore drill succeeds with measured RPO/RTO.
- [ ] No production database URL or data appears in staging logs, environment or artifacts.

## Gate 3 — application and API security

- [ ] Authentication, email verification, session expiry, revocation and administrator bootstrap tested.
- [ ] Authorization and tenant/operator boundaries tested for every privileged route.
- [ ] CSRF, CORS, origin validation, SSRF, DNS rebinding, redirects and outbound allowlists tested.
- [ ] Request/body size limits, rate limits, timeouts and concurrency limits tested.
- [ ] Security headers, cookie flags, TLS and secret redaction verified.
- [ ] Dependency, static analysis, secret scanning and vulnerability review completed.
- [ ] Audit records capture actor, action, target, timestamp and outcome without leaking secrets.

## Gate 4 — intelligence integrity

- [ ] USGS and NASA EONET ingestion tested against live providers and deterministic test fixtures.
- [ ] Every record preserves source URL/provider, source ID, event time, retrieval time and validation status.
- [ ] Deduplication, pagination, provider quotas, retries, exponential backoff and dead-letter handling tested.
- [ ] Provider 429, 5xx, timeout, malformed JSON, schema drift and empty-feed behavior tested.
- [ ] No fixture, sample, synthetic, or demo record can enter production ingestion.
- [ ] Cross-source entity linking retains evidence and confidence; uncertain links remain explicitly uncertain.
- [ ] Knowledge graph updates are idempotent and auditable.
- [ ] J.A.R.V.I.S. responses distinguish verified facts, inference, uncertainty and unavailable sources.

## Gate 5 — operations and resilience

- [ ] Health/readiness checks distinguish process health from dependency/provider health.
- [ ] Logs, metrics and traces are available with secrets and personal data redacted.
- [ ] Alerts cover failed deploys, worker failures, queue backlog, database saturation and provider degradation.
- [ ] Worker crash/restart, duplicate delivery, retry exhaustion and recovery tested.
- [ ] Backup retention, restore access and disaster-recovery ownership documented.
- [ ] Capacity, rate limits, cost ceilings and abuse controls reviewed.
- [ ] Rollback procedure rehearsed and compatible with database migration strategy.

## Gate 6 — user experience and mobile

- [ ] Desktop, tablet and mobile layouts checked on real devices.
- [ ] Keyboard navigation, screen-reader labels, contrast and reduced-motion behavior reviewed.
- [ ] Maps and visualizations identify source and observation time; unavailable data is explicit.
- [ ] Native Android and iOS builds pass device tests.
- [ ] Native authentication is implemented only after short-lived revocable token exchange, rotation, secure storage and device/session audit are reviewed.
- [ ] No unauthorized location collection, background tracking or push notification behavior.

## Gate 7 — legal and launch operations

- [ ] South African legal review of terms, privacy notices, data processing, retention and cross-border transfers.
- [ ] POPIA assessment and responsible-person/operator roles documented.
- [ ] Provider terms, licensing, attribution and redistribution rights reviewed.
- [ ] Support contact, incident response, abuse reporting and security disclosure process published.
- [ ] Admin access reviewed and least-privilege MFA enforced.
- [ ] Release owner signs off on evidence and residual risks.

## Gate 8 — controlled production release

- [ ] Exact source commit and immutable build artifact identified.
- [ ] Staging release matches the production deployment configuration.
- [ ] Production backup completed and restore point verified.
- [ ] Migration and rollback plan reviewed.
- [ ] Change window, monitoring owner and rollback authority assigned.
- [ ] Explicit approval recorded before production deployment.
- [ ] Post-deploy smoke tests, provider checks and alerting verified.
- [ ] Release can be rolled back without data loss or silent integrity failure.

## Release decision

Production-ready means every critical gate above has evidence, no unresolved critical/high security or data-integrity defect remains, and the release owner has signed the final decision. Until then, ATLAS must be labelled pre-production and must not accept operational reliance.
