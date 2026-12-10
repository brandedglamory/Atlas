# ATLAS application security and production-release gap review

Date: 2026-12-11
Target: recovered `src/index.ts` on GitHub main, byte-for-byte matched to the deployed Railway ATLAS source in the earlier recovery review.
Method: static source review. No authenticated production requests, database writes, deployment changes, or secrets were used.

## Positive controls observed

- Session tokens are generated from 32 random bytes; only SHA-256 token hashes are stored.
- Passwords are hashed with Argon2id using Bun's password API.
- Session cookies are Secure, HttpOnly, SameSite=Lax, path-wide, and expire after seven days.
- Disabled users are excluded from session lookup.
- Login and registration routes implement database-backed rate-limit counters.
- First administrator bootstrap requires a configured secret; subsequent public registrations receive the viewer role.
- User-owned watchlists, monitors, and agent jobs are queried with the authenticated user ID.
- Admin routes check the administrator role.
- Archive ingestion requires a session and rejects viewer-role accounts.
- Public API responses generally use no-store; HTML routes include a Content Security Policy and anti-framing headers.
- There is no permissive CORS policy in the reviewed source.

These controls are source-level observations, not penetration-test results.

## Release-blocking findings

### P0 — no reproducible production build or automated application test suite

The repository package manifest declares only a Bun start command and the `postgres` dependency. No build, lint, unit-test, integration-test, or CI test script was found in the reviewed root manifest. The application has not yet been rebuilt from the recovered GitHub source using the exact production Bun runtime and dependency resolution. Do not switch Railway from the known-good function image to GitHub source until reproducible build and rollback verification are complete.

### P1 — registration grants a session without email verification

The registration route creates the user, creates a seven-day session, and returns an authenticated response immediately. The admin launch-readiness endpoint itself records email verification as not implemented and required for production. Public registration should remain disabled or restricted until verified email ownership, one-time expiring verification tokens, resend limits, and recovery behavior are implemented and tested.

### P1 — SSRF DNS-rebinding exposure in endpoint monitors

The monitor URL validator resolves the hostname and rejects private/restricted IP answers, but the later `fetch(url)` resolves the hostname again. The code does not pin the validated IP to the outbound connection. A hostname whose DNS answer changes between validation and connection could potentially bypass the first DNS check. Redirects are manual, which is a useful control, but does not close the DNS-rebinding gap. Production monitor creation should remain restricted until DNS resolution is pinned to the validated public address or an equivalent connection-time enforcement is added and tested.

### P1 — unbounded request-body parsing

Several JSON endpoints call `req.json()` before applying field and item-count limits. A maximum number of records or maximum field length after parsing does not limit the bytes read or allocated during parsing. Add a global streaming body-size limit and content-type validation before JSON parsing, with explicit 413 and 415 responses.

### P1 — exception detail may be returned to clients

The central request catch returns `e.message` in a 502 JSON response. Database and upstream exceptions may contain internal implementation details. Return a generic public error with a correlation ID; log a bounded, sanitized diagnostic server-side.

### P2 — login throttling is keyed by email only

Login attempts are counted by normalized email, while registration attempts are counted by IP. This can let distributed attempts avoid a single per-email limit and can also allow an attacker to exhaust the login window for a victim's email. Add a combined IP + account throttle, progressive backoff, and a safe recovery path. Avoid storing raw IPs in long-term audit records.

### P2 — rate-limit row lifecycle

Successful authentication removes the corresponding rate-limit row, but failed/abandoned keys can remain indefinitely. Add bounded retention and periodic cleanup, plus a maximum number of active keys.

### P2 — readiness and liveness are different

`/healthz` returns an application status without checking PostgreSQL. `/api/system/health` does query PostgreSQL. Railway health checks should use a deliberate liveness/readiness design so a process-alive result is not confused with database readiness.

### P2 — runtime schema DDL

The application performs table creation and ALTER TABLE operations at startup. The monitoring worker also performs repeated table/index DDL during scheduled runs. Move schema changes to versioned, reviewed migrations and keep application startup/readiness free of routine schema mutation.

### P2 — source-check semantics and stale status

The current launch-readiness calculation uses the maximum backup timestamp and maximum status independently, which can report a status value that does not belong to the newest backup row. Query the latest backup row as one ordered record. Add freshness checks for required providers and distinguish stale, unavailable, degraded, and healthy.

## Additional correctness issues to verify

- Archive-ingest route returns 401 before parsing the request body when no session exists; 403 for viewers; and 400 for malformed JSON or invalid item sets. Historical Railway HTTP telemetry nevertheless records five 404s. The source contains the exact route and is byte-for-byte matched to the retrieved deployed source, but no controlled reproduction has been run. Investigate deployment/replica/path routing before changing the handler.
- The first-admin bootstrap secret is an environment secret and must never be logged or returned. Verify it is rotated after first-admin creation and that public registration cannot claim admin.
- Public knowledge graph and public data routes should be reviewed against the intended data-classification policy. Confirm no user-private data can be written into public graph tables.
- Add explicit authorization tests for every route and role, including viewer, analyst, admin, disabled account, expired session, and missing session.
- Add CSRF review and tests for cookie-authenticated state-changing requests. SameSite=Lax is a useful mitigation, but verify all relevant request origins and content types.
- Add account recovery, email-change verification, session inventory/revocation, and operational account-owner procedures before public launch.

## Required remediation order

1. Keep the current Railway production image and all live database state unchanged.
2. Establish exact Bun 1.4.4 build reproducibility from GitHub source; add lint, tests, dependency lockfile, and CI.
3. Implement streaming body-size and content-type enforcement, sanitized errors, and correlation IDs.
4. Fix SSRF connection-time DNS validation.
5. Implement email verification and combined login/register throttling.
6. Move DDL into reviewed migrations; add source-check telemetry and correct freshness/status semantics.
7. Add route/role/CSRF integration tests and staging deployment tests.
8. Complete South African POPIA/legal review, operator identity/contact configuration, restore drill, backup verification, and domain/TLS.
9. Conduct an independent security review and only then request an explicit production rollout approval.

## Status

- Static source review: complete for this pass.
- Penetration test: not performed.
- Bun 1.4.4 reproducible build: not verified.
- Automated application integration suite: not present/verified.
- Production code/database/deployment changes: none.
- Production release: blocked.


## Remediation completed in this review branch

- The central API exception handler now returns a generic client-facing 502 message and a correlation ID rather than returning the exception message to the caller. Server logs record the request ID, method, path, and error type without logging the exception message.
- The admin launch-readiness endpoint now reads status and timestamp from the same latest backup row, avoiding the previous independent `MAX(created_at)` / `MAX(status)` mismatch.
- The launch-readiness endpoint now explicitly blocks production readiness for missing email verification, endpoint-monitor DNS pinning, request-body limits, versioned migrations, and a reproducible app build.
- Four static application guardrail tests were added. They protect these known readiness gates and the generic error response.
- GitHub Actions run `48670972553` passed 12 tests and compiled both the ATLAS app and worker with Bun 1.4.4.

## Remaining blockers after this pass

DNS-pinned monitor requests and streaming request-body size enforcement are now implemented in the review branch and pass deterministic tests plus Bun 1.4.4 compilation. Runtime HTTPS/TLS and real chunked-request verification remain pending. Email verification and a versioned application migration runner are still not implemented. The application has been compiled but not started against a disposable database. The package dependency graph is not yet pinned by a committed lockfile, and the current Railway function image/start-command deployment path has not been reproduced from the repository.

The new launch-readiness flags remain hard-coded false for those incomplete controls. Do not override them or mark the service production-ready until the implementations and tests exist.


## Further remediation now implemented in the review branch

### Endpoint monitor SSRF protection

A shared `workers/ssrf-safe-fetch.mjs` module now:
- rejects loopback, private, link-local, carrier-grade NAT, multicast, documentation, benchmarking, reserved, and other non-global address ranges;
- rejects DNS responses containing any unsafe address;
- captures the validated DNS answer and pins the selected address into the HTTPS request's custom DNS lookup callback;
- retains the original hostname for TLS SNI and certificate verification;
- does not follow redirects;
- applies a timeout and a 1 MiB response-body cap.

Both the application monitor checks and the worker candidate now use this helper. Six deterministic tests cover public/private address classification, URL restrictions, mixed DNS answers, and the pinned lookup callback. Runtime HTTPS tests against a disposable endpoint are still required.

### Request-body limits

All ten application `req.json()` call sites were replaced with a streaming JSON reader. It checks JSON content type, rejects declared or streamed bodies above 1 MiB, and returns explicit 400/413/415 input statuses. This change has not yet been exercised against a running Bun server with chunked and oversized requests; the launch-readiness gate remains false pending staging verification.

### Other application hardening

- The central exception handler returns a generic error and correlation ID.
- The launch-readiness endpoint reads the latest backup status from the same row as its timestamp.
- Static guardrail tests cover the new behavior and keep incomplete launch controls explicitly blocked.


Latest hosted CI run `48671882445` passed 32 tests and compiled the application and monitoring worker using Bun 1.4.4. The current application readiness flags remain false for SSRF and request-body hardening until runtime staging verification is complete.


## Additional remediation in the current review branch

- Added a transactional, advisory-lock-protected migration runner with ordered versions. It replaces the application's repeated startup DDL.
- Added a baseline schema migration and a monitoring/backup telemetry migration, plus matching reviewed SQL artifacts.
- Added migration-runner tests for ordering, one-time application, transaction locking, and SQL artifact presence.
- Added bounded JSON request parsing (1 MiB streamed cap and JSON media-type enforcement) with 413/415 behavior and tests.
- Manual endpoint-monitor failures now return a generic public error while retaining bounded diagnostic detail internally.

These changes are in the review branch only. No migration has been applied to production or staging; the runtime behavior must still be exercised against an isolated PostgreSQL database before release.


## Email verification and versioned migrations now implemented in the review branch

- New accounts are created with `email_verified=false`; registration does not create a session.
- A random 256-bit token is SHA-256 hashed before storage, expires after 30 minutes, and is single-use under a row lock.
- Verification sends through the Resend API adapter. Only after successful token consumption is the email marked verified and a seven-day session issued.
- Resend requests are rate-limited and return a generic response to avoid disclosing whether an address is registered.
- The verification landing page requires an explicit user click, uses the page CSP nonce, and sets `Referrer-Policy: no-referrer`.
- Existing accounts are marked verified by migration 0003; newly created accounts remain unverified.
- The app now uses an advisory-lock-protected transactional migration runner with baseline, monitoring, and email-verification versions. SQL artifacts mirror the embedded migration statements.
- The launch-readiness gate remains false until the migration is verified against staging, a verified Resend sender is configured, and a real delivery/verification flow is exercised.

GitHub Actions run `48672834741` passed 43 tests and compiled both app and worker with Bun 1.4.4. Email delivery used a mocked provider; no live message was sent. No database migration was applied.


## Retention controls added

The monitoring worker now prunes expired verification tokens and sessions, stale authentication rate-limit rows, old endpoint-monitor checks and watchlist alerts, completed/failed agent jobs, and source-check history. Each cleanup batch is capped at 500 rows per scheduled run. Migration 0004 adds indexes for the retention predicates. The policy is covered by deterministic source tests; database performance and actual deletion behavior still require staging measurements.


## Frontend injection review and remediation

A follow-up review found several dynamic HTML renderers that relied on incomplete character stripping or HTML escaping alone. User-controlled watchlist/job content and external source titles/links were changed to use the shared HTML escaper; dynamic source links now pass through an HTTP(S)-only URL sanitizer that rejects embedded credentials. Weather values and endpoint monitor display fields are also escaped. Regression tests guard the principal render paths. This is source-level remediation, not a browser penetration test.

API responses now include HSTS, frame denial, MIME sniffing protection, a strict referrer policy, and a restrictive permissions policy. The verification and main HTML pages retain their Content Security Policy.

Remaining frontend verification: exercise the built page in a real browser with hostile strings and malformed provider fixtures before release.


## End-to-end disposable database verification

CI run `48675275843` now starts the actual Bun app and monitoring-worker candidate against a clean PostgreSQL 16 service. It successfully exercised migrations 1–4, account registration and one-time email verification through a local Resend stub, session issuance, admin/viewer permissions, archive ingestion, JSON content-type and body-size errors, and worker ingestion of local USGS/NASA fixtures.

The worker accepted one fixture record from each provider, persisted source-check outcomes, passed its local ATLAS self-check, and exited with a healthy run summary. The archive-ingest route succeeded for an authenticated admin in this environment and correctly rejected unauthenticated and viewer requests.

This is repeatable integration evidence, not Railway staging. The historical production 404 is not considered resolved until the production request path is reproduced safely or the issue is otherwise explained. No production data or configuration was touched.


## Dependency reproducibility update

The branch now contains a committed `bun.lock`. CI runs `bun install --frozen-lockfile` with Bun 1.4.4 before the disposable PostgreSQL integration test. This pins the application dependency graph (currently including the PostgreSQL driver). The Railway Function image/start command and external worker backup SDK availability still need a staging-equivalent runtime verification.


## Isolated integration evidence

The review branch now has a successful PostgreSQL 16 integration run (GitHub Actions run `48675950522`). It verified the actual application startup and migrations 1–4, the email verification/session flow, archive-ingest authorization and body limits, and actual worker writes from valid USGS/NASA fixtures. A second worker run with USGS HTTP 503 and a valid empty NASA feed was confirmed degraded, with the provider failure persisted and no invalid earthquake node written. This confirms those code paths against disposable infrastructure only; production deployment, real email delivery, live external sources, endpoint TLS, and backup restoration remain unverified.


## Latest branch verification — 2026-12-11

GitHub Actions run [48677017752](https://github.com/brandedglamory/Atlas/actions/runs/48677017752) completed successfully on branch commit `8f7ada45436141a23d7b152122f0baf854932b76`:

- 48 deterministic Node tests passed; 0 failed.
- ATLAS application and monitor worker compiled with Bun 1.4.4.
- Cloudflare edge gateway tests and build passed.
- 2 disposable integration tests passed against PostgreSQL 16, including app/auth/archive and pinned HTTPS behavior.
- The dependency install used the committed Bun lockfile with `--frozen-lockfile`.

The integration test uses local provider fixtures and a local email stub. It does not verify live email delivery, live public feeds, Railway staging, the Railway Function image/start command, production database migrations, or Cloudflare deployment. Production has not been changed.
