# ATLAS operational hardening findings — 2026-12-11

## Scope

Read-only review of the deployed Railway application source, the deployed `atlas-monitor-worker` source, and available Railway logs. No production source, database, secrets, schedule, or routing changes were made.

## Finding 1 — monitoring can report a successful run without validating public feeds

The worker fetches the USGS GeoJSON and NASA EONET feeds and immediately calls `.json()`. It does not consistently check `response.ok`, validate the expected top-level schema, or record per-source freshness and status. Fetch/parse errors are swallowed in several paths.

The worker creates the USGS and NASA source metadata nodes before processing records. It initializes `knowledgeNodes=2` for those source nodes and then increments it for attempted record writes. Consequently, the final `knowledgeNodes` and `knowledgeEdges` fields are operation counters, not counts of newly inserted or independently validated records.

The worker log at `2026-12-10T22:55:20.153Z` reported:
- endpoint monitors checked: 0
- healthy endpoint monitors: 0
- failed endpoint monitors: 0
- watchlists: 0
- agent jobs completed: 0
- knowledge node write counter: 598
- knowledge edge write counter: 596
- backup: skipped because the daily backup was not due

These counters do not establish that 598 new records were created or that both external feeds were healthy.

### Required remediation

1. Use one shared fetch helper that checks HTTP status, timeout, content type where appropriate, and JSON parse errors.
2. Validate USGS responses as GeoJSON FeatureCollections with a `features` array and validate each accepted feature's stable ID, geometry and properties.
3. Validate NASA EONET responses as objects with an `events` array and validate stable event IDs.
4. Write one `source_checks` row per external source on every run, including status, latency, checked time, last successful time, accepted-record count, and a bounded/redacted error detail.
5. Keep source metadata nodes separate from intelligence-record counts.
6. Count inserted, updated, unchanged, rejected and failed records separately. Use database `RETURNING` or a controlled upsert result rather than treating loop iterations as successful inserts.
7. Mark the run degraded when any required source is unavailable or malformed; do not equate a successful scheduler exit with healthy ingestion.
8. Avoid swallowing errors without recording them. Keep the worker's final summary structured and source-specific.
9. Move DDL out of the five-minute worker path into versioned migrations. The current worker repeatedly issues `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`, generating avoidable PostgreSQL NOTICE logs.
10. Add tests for HTTP 500, timeout, invalid JSON, valid empty feeds, malformed records, duplicate records, partial-source failure and database failure.

## Finding 2 — archive-ingest 404 remains unexplained

The recovered ATLAS source contains an explicit `POST /api/knowledge/archive-ingest` route. The route logs `ATLAS_ARCHIVE_INGEST_MATCHED` after route selection and before session authentication.

Railway HTTP logs show requests to that exact path returning 404:
- `2026-12-10T21:11:50.692Z` — Bun user agent, 9 ms
- `2026-12-10T21:16:03.406Z` — undici user agent, 6 ms

The available application deployment log window contains the server-start message but no matching `ATLAS_HTTP_ROUTE` or `ATLAS_ARCHIVE_INGEST_MATCHED` log lines for those requests. This is an inconsistency requiring reproduction. It does not yet establish the root cause. The HTTP proxy records no upstream connection error.

### Required diagnostic sequence

1. Confirm the currently running deployment ID and that the running source hash matches the recovered source.
2. Reproduce with a no-cookie POST and a deliberately invalid JSON body; record status, response body, request ID and app-side route logs.
3. Reproduce with a valid session for each role: viewer, analyst and admin. Never copy session cookies into logs or reports.
4. Compare the public Railway hostname with the internal service hostname from a controlled worker invocation.
5. Inspect the exact response body and relevant app logs at the same timestamps.
6. Only after identifying the layer returning 404, prepare a narrowly scoped fix and regression tests.

Do not loosen authentication or authorization to make the 404 disappear.

## Safe rollout sequence

- Implement and test the source-validation helper in a non-production branch or isolated test harness.
- Add schema tests and a deterministic fixture suite; fixtures are test data only and must never be presented as live intelligence.
- Deploy to a separate staging service only after resource and cost approval.
- Compare staging counters against database deltas and source-check rows.
- Require explicit approval before changing the live Railway worker or ATLAS service.

## Integrity rule

ATLAS must label source unavailability, stale data, partial ingestion, duplicate records and failed writes explicitly. Never display a healthy/complete status based solely on a scheduled process exiting successfully.
