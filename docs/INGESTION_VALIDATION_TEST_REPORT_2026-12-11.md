# ATLAS engineering verification report

Date: 2026-12-11
Branch: `atlas/monitoring-feed-validation-recovery-2026-12-11`
Latest CI run: `48675817561` (successful)

## Automated results

- Node.js 22 deterministic tests: **48 passed, 0 failed**.
- Bun 1.4.4 ATLAS application compile: passed; 135.1 KB bundle.
- Bun 1.4.4 monitoring-worker compile: passed; 31.11 KB bundle.
- Disposable application/worker integration test: **1 passed, 0 failed**.

## Disposable PostgreSQL integration coverage

The integration job starts the actual Bun application and monitoring-worker candidate against a fresh PostgreSQL 16 service container. It uses a local Resend-compatible email stub and local USGS/NASA fixture endpoints; no real provider or public feed is called.

Verified flows:
1. Four ordered migrations apply to a clean database at app startup; the test confirms migration versions and resulting schema.
2. Registration creates an unverified account and does not issue a session.
3. Login is denied before email verification.
4. A one-time email token verifies the account and creates a session.
5. Token replay is rejected.
6. Verification resend returns a generic response for an unknown address.
7. Admin and viewer roles are issued and enforced.
8. Archive ingestion returns 401 without a session, 403 for a viewer, 400 for malformed JSON, and succeeds for an admin; the stored record is readable through the archive endpoint.
9. Unsupported JSON content type returns 415 and an oversized body returns 413.
10. The monitoring worker fetches local USGS and NASA fixtures, validates one record from each, persists source checks, performs the local ATLAS health check, and exits with a healthy summary.

This confirms that the archive-ingest route works in a clean Bun/PostgreSQL integration environment. It does **not** explain the historical Railway production 404s; those remain a separate live-runtime investigation.

## What was not tested

- No real Resend email was sent; provider delivery was stubbed.
- No public USGS/NASA requests were made.
- No live external HTTPS endpoint or DNS-rebinding test was performed; SSRF protection has deterministic unit coverage only.
- No Railway staging environment, production database, production worker, or production deployment was used.
- No production migration, DNS, Cloudflare, or traffic change was made.
- The Railway Function image/start command and external worker backup SDK availability still need staging-equivalent runtime verification.

## Release interpretation

ATLAS now has deterministic tests, Bun compile checks, and a real disposable-PostgreSQL app/worker integration test. It is **not yet production-ready**. Real sender configuration, live HTTPS testing, staging migration/restore tests, the historical production archive-ingest 404, Railway Function runtime verification, independent security review, and legal/operator/domain configuration remain release gates.
