# ATLAS engineering verification report

Date: 2026-12-11
Branch: `atlas/monitoring-feed-validation-recovery-2026-12-11`
Latest CI run: `48673432812` (successful)

## Latest automated results

- Node.js 22 tests: **49 passed, 0 failed**.
- Bun 1.4.4 ATLAS application compile: passed; 133.73 KB bundled output.
- Bun 1.4.4 monitoring-worker compile: passed; 30.78 KB bundled output.

## Coverage

- USGS GeoJSON and NASA EONET schema, record, duplicate, empty-feed and HTTP failure handling.
- DNS public/private/special-purpose address classification, mixed DNS rejection, and pinned HTTPS lookup behavior.
- Streaming JSON request parsing, content-type checks, malformed JSON, declared and chunked body-size limits.
- Resend provider payload, sender configuration, one-time email verification route guardrails, and resend anti-enumeration.
- Versioned migration order, advisory-lock use, idempotency, and SQL artifact presence.
- Retention policies and indexes.
- Application readiness gates, correlation IDs, sanitized errors, latest-backup-row semantics, and source integration guardrails.

## What CI did not do

- It did not send real email. Resend calls were mocked.
- It did not connect to PostgreSQL or apply migrations. Migration tests used a fake database adapter.
- It did not call USGS, NASA, or any user-configured endpoint.
- It did not exercise a real TLS connection, DNS rebinding attempt, or live HTTPS response-size limit.
- It did not start the app or worker as a Railway Function, reproduce the Railway function-image start command, or deploy either service.
- It did not run a restore drill or validate production backup freshness.

## Release interpretation

The branch has strong deterministic unit/static and compile evidence, but it is **not yet staging-verified or production-ready**. Real sender configuration, an isolated staging database/runtime, archive-ingest 404 reproduction, independent security review, and legal/operator/domain configuration remain release gates.
