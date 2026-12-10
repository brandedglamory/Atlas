# ATLAS monitoring worker — source audit

Date: 2026-12-11
Target: Railway `atlas-monitor-worker`, production environment
Review type: read-only source inspection; no runtime invocation or production mutation

## Executive finding

The deployed worker currently treats public-feed retrieval as best-effort JSON parsing rather than validated ingestion. The main USGS and NASA fetch paths call `response.json()` without first checking `response.ok`, response content type, or payload schema. Their exceptions are swallowed. The worker can consequently complete a scheduled run with no valid source records while its summary still includes source metadata writes and write-operation counters.

This is an observability and data-integrity defect. It does not establish that the external providers are currently failing or that the stored intelligence is false; it means the current success signal is not sufficient evidence that ingestion succeeded.

## Confirmed source findings

1. **HTTP status is not checked on primary feeds.** The USGS and NASA EONET fetches parse JSON directly. A non-2xx response may produce an error body or parse exception; there is no explicit HTTP status result.
2. **Payload shape is not validated.** The worker iterates `kgQuakes?.features || []` and `kgEonet?.events || []`. A wrong schema can silently become an empty collection.
3. **Errors are swallowed.** Primary feed fetch catches have empty bodies. No source-level status, latency, last-success timestamp, accepted count, rejected count, or bounded error is recorded for USGS/EONET.
4. **Source metadata is counted as intelligence.** The worker unconditionally upserts `source:usgs` and `source:nasa-eonet`, then initializes `knowledgeNodes=2`. Those two writes do not prove either feed returned usable records.
5. **Counters describe attempted writes, not newly ingested records.** `knowledgeNodes` and `knowledgeEdges` are incremented after UPSERT calls. Existing rows may have been updated; counters are not insert counts, distinct current records, or provider totals.
6. **Agent jobs repeat the unchecked retrieval pattern.** When queued jobs exist, USGS/EONET data is fetched again without status/schema checks; fallback arrays then feed descriptive outputs. The generated monitoring result labels sources from object truthiness rather than validated provider checks.
7. **Watchlists have a separate unchecked USGS path.** The earthquake watchlist fetch does not validate status or GeoJSON structure before reading `features`. Exceptions are caught per watchlist and logged, but there is no durable source-health row for that failure.
8. **DDL is performed in the scheduled path.** `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` execute during worker runs. Schema setup belongs in versioned migrations, not every five-minute ingestion cycle.
9. **Existing source_checks are not provider checks.** The reviewed worker writes ATLAS/J.A.R.V.I.S. self-health rows, but the primary public-feed outcomes are not independently represented there.

## Recommended target behavior

- Fetch each provider once per scheduled cycle through the shared validator.
- Treat HTTP errors, timeouts, invalid JSON, wrong content type, and invalid top-level schemas as explicit source failures.
- Distinguish a valid empty feed from an unavailable or malformed feed.
- Persist one source-check record per provider attempt with provider key, checked time, HTTP status, latency, success/degraded state, accepted count, rejected count, and a bounded error. Do not persist secrets or response bodies.
- Only ingest validated records. Do not add source metadata writes to intelligence-record counters.
- Report separate counts: fetched/accepted/rejected, inserted, updated, unchanged, and failed writes. If exact insert/update counts are not available, label them as attempted UPSERTs rather than records created.
- Make scheduler status degraded when a required provider fails; preserve successful results from other providers and expose each provider's last successful timestamp.
- Move DDL into versioned migrations. Add change detection so unchanged records do not churn `observed_at` on every poll.
- Use the same validated fetch result in agent jobs and watchlists rather than making separate unchecked requests.

## Validation module status

The branch includes `workers/ingestion-validation.mjs` and deterministic tests. The helper is deliberately pure: it does not write to PostgreSQL or schedule jobs. It validates USGS GeoJSON Point records (including coordinate bounds) and NASA EONET event structure, checks HTTP status and JSON content type, records latency and accepted/rejected counts, and reports explicit failure states.

The deterministic Node test run passed 8 tests and failed 0. No live public feeds were called during the test run.

## Safe integration sequence

1. Add a versioned migration for provider source-check telemetry and indexes.
2. Integrate the helper into a staging-only worker revision.
3. Add tests for database writes, idempotency, provider failure, valid empty feeds, partial provider failure, scheduler degraded state, and agent/watchlist reuse.
4. Verify last-success freshness and counter semantics using controlled fixtures.
5. Review logs to ensure no credentials, cookies, full response bodies, or sensitive query data are emitted.
6. Obtain explicit approval before any production deployment or database migration.

## Release status

- Helper committed to a non-production Git branch.
- Deterministic tests: 8 passed, 0 failed.
- Live feed requests: none.
- Railway worker source changed: no.
- Database changed: no.
- Production deployment: no.
- Production rollout: blocked pending staging integration and explicit approval.


## Additional live Railway evidence (read-only)

A Railway environment health read reported ATLAS, J.A.R.V.I.S., and PostgreSQL online with no active warning or critical notifications. The monitoring worker's last execution was marked succeeded at 2026-12-10 23:05:35 UTC. That scheduler result is not proof of source-feed validity because the reviewed worker does not persist USGS/EONET validation outcomes.

The worker's runtime logs around 23:05 UTC include PostgreSQL NOTICE messages stating that `knowledge_nodes`, `knowledge_edges`, `backup_runs`, `watchlist_alerts`, and `watchlist_alerts_date_idx` already exist and are being skipped. This directly confirms repeated DDL during scheduled runs.

The ATLAS application log query for the same current window returned no rows, and a search for the route-selection marker returned no rows. This does not prove that the application emitted no logs at the process level; it means the available Railway log query did not surface the expected markers for the inspected window.

## Pending Railway source patch — release warning

The ATLAS production environment has an uncommitted staged patch `adfa2183-6332-4e52-a3bb-6c9da37b3e09`. Its exact three changes are:
- add GitHub repository `brandedglamory/Atlas`;
- add source branch `main`;
- remove the current image source `ghcr.io/railwayapp/function-bun:1.4.4`.

The patch is not marked destructive by Railway and is not deployed. However, committing it would change the service's source/deployment model. Do not accept this patch until the repository build, runtime command, dependency installation, and deployment artifact are independently verified against the live function. No action was taken on this patch during the audit.
