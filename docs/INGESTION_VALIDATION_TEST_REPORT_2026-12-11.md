# ATLAS ingestion validation — test report

Date: 2026-12-11
Branch: `atlas/monitoring-feed-validation-recovery-2026-12-11`

## Result

A deterministic Node.js test run was performed in an isolated temporary working directory using a local harness mirroring the branch validator and test cases.

- Tests passed: 8
- Tests failed: 0
- Tests skipped: 0
- External network requests: none
- Production services or databases touched: none
- GitHub Actions / hosted CI: not run or not reported

## Covered cases

1. USGS GeoJSON valid Point feature acceptance, duplicate ID rejection, missing geometry rejection, invalid longitude rejection and malformed record rejection.
2. USGS invalid top-level schema.
3. NASA EONET valid event acceptance, duplicate ID rejection and malformed record rejection.
4. Valid empty EONET feed.
5. HTTP 503 is classified as unavailable, not as an empty feed.
6. Invalid JSON and invalid EONET schema.
7. Unexpected or missing response content type.
8. Accepted and rejected record counters for a valid USGS payload.

## Limitations

The local harness exercised the validator logic and deterministic fixtures; it was not a build of the deployed Bun worker or a GitHub Actions run. These tests do not prove that USGS or NASA services are currently reachable, that the deployed Railway worker imports this module, or that production database writes and telemetry are correct. The helper remains isolated from the deployed worker. A staging integration and database telemetry test are required before deployment.


## Hosted CI and worker compilation

A GitHub Actions run on commit `f3aa99b7d979cac21c4a9af699f1cbbdd43ac1eb` completed successfully (run ID `48670472100`):
- Node.js 22 deterministic ingestion tests: 8 passed, 0 failed.
- Bun 1.4.4 compilation of `workers/atlas-monitor-worker.ts`: passed.
- No PostgreSQL connection, external feed request, or deployment was part of this workflow.

The compilation verifies syntax/bundling with the Bun runtime and external dependencies excluded from bundling. It does not verify runtime database compatibility, provider reachability, backup behavior, or scheduler operation.


## Expanded application and worker CI verification

GitHub Actions run `48670972553` completed successfully on the branch:
- Node.js 22 tests: 12 passed, 0 failed. This includes 8 feed-validation tests and 4 static application guardrail tests.
- Bun 1.4.4 application compile: passed; generated a 113.40 KB Bun-targeted bundle with the PostgreSQL driver left external.
- Bun 1.4.4 monitoring-worker compile: passed; generated a 24.92 KB Bun-targeted bundle with PostgreSQL and AWS SDK dependencies left external.

This verifies syntax and bundling. The workflow does not install or lock production dependencies, start either service, connect to a database, make external feed requests, or test the Railway function-image start command. It is not a reproducible deployment build yet.


## Current CI after SSRF and request-body hardening

GitHub Actions pull-request run `48671882445` completed successfully:
- Node.js 22 deterministic tests: 32 passed, 0 failed.
- Bun 1.4.4 app compile: passed, bundling the application and shared security/request-body modules (118.84 KB output).
- Bun 1.4.4 worker compile: passed, bundling the worker and shared DNS-pinning module (28.24 KB output).

The tests cover source validation, DNS address restrictions and pinned lookup behavior, bounded JSON body parsing (including chunked over-limit bodies), application release guardrails, and static source integration. The compile steps do not start the services or exercise live HTTPS/TLS, PostgreSQL, backup restore, or Railway deployment.


## Email verification and migration runner CI

GitHub Actions pull-request run `48672834741` completed successfully:
- Node.js 22 deterministic tests: 43 passed, 0 failed.
- Bun 1.4.4 app compile: passed (131.66 KB bundle).
- Bun 1.4.4 monitoring-worker compile: passed (29.75 KB bundle).

The added tests cover the email-provider request contract, one-time verification and resend route guardrails, versioned migration ordering/idempotency, and migration SQL artifacts. Email delivery was mocked; no real message was sent. The migration runner was exercised against a fake database adapter; no live PostgreSQL migration was run.


## Latest review-branch verification

GitHub Actions run `48673429633` completed successfully on the current review branch:
- Node.js 22 deterministic tests: 43 passed, 0 failed.
- Bun 1.4.4 application compile: passed (133.73 KB bundled output).
- Bun 1.4.4 monitoring-worker compile: passed (30.78 KB bundled output).

Coverage now includes bounded cleanup/retention policies and indexes, email-verification and resend guardrails, transactional migration ordering/idempotency, DNS-pinned endpoint requests, streamed request-body limits, and source-feed validation.

These remain deterministic unit/static tests and compilation. No Resend email was sent, no live PostgreSQL instance was migrated, no external feed or endpoint was called by CI, no live TLS request was exercised, and no Railway deployment was performed.
