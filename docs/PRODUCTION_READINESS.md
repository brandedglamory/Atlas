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
- Cloudflare gateway resources and a verified staging hostname are not yet evidenced as deployed.
- Mobile is read-only; native authentication, device builds, accessibility and security review remain open.
- External provider credentials/sender verification, backup restore evidence, South African legal and POPIA review remain release gates.

## Gate 1 — isolated infrastructure

- [ ] Dedicated staging compute provisioned.
- [ ] Dedicated staging PostgreSQL provisioned, with no production peering or credentials.
- [ ] Staging object storage provisioned with least-privilege access.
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
