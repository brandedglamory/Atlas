# ATLAS worker engineering

## Existing production worker

Railway currently runs `atlas-monitor-worker` as a single-file Bun Function in the production environment. Its deployed source was retrieved read-only from Railway on 2026-12-11.

## Staging candidate

- `atlas-monitor-worker.ts` is a candidate derived from the retrieved production function.
- USGS GeoJSON and NASA EONET payloads are checked for HTTP status, JSON content type, JSON parsing, top-level schema, record shape, duplicate identifiers, and coordinate bounds where applicable.
- User-configured endpoint monitors resolve hostnames once, reject private/special-use/mixed DNS answers, and pin the selected public address into the HTTPS connection lookup while retaining hostname TLS verification. Redirects are not followed and response bodies are capped at 1 MiB.
- Each provider outcome is recorded in the existing `source_checks` table with status, latency, accepted/rejected counts, or bounded error details.
- A valid empty feed is healthy and distinct from a failed or malformed feed.
- Agent jobs and earthquake watchlists reuse the same validated fetch results rather than issuing duplicate unchecked requests.
- If a source is unavailable, agent analysis represents its metrics as `null` and labels the source unavailable rather than presenting a false zero.
- Summary output distinguishes accepted provider records, attempted intelligence-node/edge UPSERTs, and source-metadata UPSERTs.
- The run is marked `degraded` when required feeds, watchlists, endpoint monitors, self-checks, or configured backups fail.
- Routine DDL has been removed from the scheduled worker path.

## Schema prerequisites

The main ATLAS migration runner creates `knowledge_nodes`, `knowledge_edges`, `watchlist_alerts`, `source_checks`, `backup_runs`, and email-verification tables. The SQL artifacts are in `migrations/0001` through `0003`.

The shared `ssrf-safe-fetch.mjs` module is used by both the app and worker for DNS-pinned HTTPS monitor checks.

The migrations are committed and are applied by the app's versioned, advisory-locked migration runner at startup. They have **not been applied to any database by this review**. Verify them first against an isolated staging database with a restorable backup; do not roll the branch into production during this review.

## CI verification

GitHub Actions workflow `ATLAS validation checks`:
- Runs the deterministic Node 22 ingestion tests.
- Compiles the candidate with Bun 1.4.4 using the same runtime version as the current Railway function.
- Does not connect to PostgreSQL, call external feeds, or deploy the worker.

Latest verified run `48677017752` passed: 48 deterministic tests, both Bun application/worker builds, Cloudflare edge tests/build, and 2 disposable PostgreSQL integration tests. The integration job used PostgreSQL 16 and a local email stub. This is isolated CI evidence, not Railway staging or production runtime evidence.

## Required staging tests

1. Apply the migration to an isolated staging database.
2. Inject USGS valid data, valid empty data, invalid schema, malformed JSON, HTTP 503, timeout, and redirect fixtures.
3. Inject equivalent NASA EONET cases.
4. Confirm source-check rows are recorded on both success and failure.
5. Confirm invalid/unavailable data creates no intelligence nodes or edges.
6. Confirm agent jobs and watchlists reuse validated results and mark unavailable sources accurately.
7. Confirm duplicate polls are idempotent and counters are labelled as UPSERT attempts.
8. Confirm scheduler output is degraded when a required source fails.
9. Confirm logs contain no credentials, session data, response bodies, or sensitive query strings.
10. Exercise backup snapshot, round-trip verification, restore, and retention in staging.

## Release gate

This candidate is not wired into Railway and is not deployed. Production source, database, scheduler, DNS, and traffic remain unchanged. No production rollout has been performed.


## Disposable integration test

The CI app-integration job starts the actual Bun app and worker against a clean PostgreSQL 16 service container. With `ATLAS_TEST_MODE=true`, the worker accepts local fixture URLs for USGS and NASA only in the test process, disables TLS only for the disposable database, and skips object-storage backups. The integration test verifies that the worker validates one fixture record from each source, persists source checks, performs the local app health check, reports a healthy run, and exits cleanly.

The test does not change the production URLs or behavior. No live feed or external endpoint is called.
