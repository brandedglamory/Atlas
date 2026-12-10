# ATLAS recovery validation — 2026-12-11

## Scope

This is a read-only review of the recovered production source in `src/index.ts` on branch `recovery/railway-production-source-2026-12-11`. It does not modify the live Railway service, database, or the `main` branch.

## Confirmed

- Recovered source file: 106,272 characters, 113 lines.
- Runtime entry point: Bun; the source imports `postgres`, `node:dns/promises`, and `node:net`.
- `package.json` declares `postgres ^3.4.7` and `bun src/index.ts` as the start command.
- The server reads `PORT` from the Railway environment, defaulting to 8080.
- The source contains an exact `POST /api/knowledge/archive-ingest` route, followed by a `GET /api/knowledge/archive` route.
- The ingest route requires an authenticated session and rejects viewer-role users; it validates the submitted items and writes archive nodes, provenance edges, and an audit event.
- No test script, lockfile, migration directory, or automated test suite was present in the recovered branch at the time of review.

## Production observations

- Railway reported the ATLAS production service online with one running replica and no current platform warning or crash.
- The latest observed production deployment remained successful.
- In the seven-day HTTP window, the archive-ingest path had five requests, all 4xx, and no 5xx responses.
- Two individually visible POST attempts to that path returned 404 in 9 ms and 6 ms. The requests reached the Railway service proxy with no upstream connection error.
- The deployed source contains the route, but the 404 response is inconsistent with that route's expected outcomes (401, 403, 400, or success). The precise cause is **not established**. Do not change the route or redeploy based only on this evidence.

## Known engineering risks

1. **External feed verification:** the monitoring worker's USGS and NASA EONET fetch paths must check HTTP status and validate the expected JSON arrays before reporting a successful source refresh. A successful worker run alone is not proof that those feeds were ingested.
2. **Database bootstrap:** the application runs table/index creation statements at process startup. Move schema changes into versioned migrations after the current schema is inventoried and a rollback plan exists.
3. **Write amplification:** repeated scheduled upserts should be made conditional on meaningful data changes and batched where safe; preserve observed-at semantics and provenance.
4. **Build reproducibility:** add a Bun lockfile and a build/test pipeline only after validating the recovered source with the pinned Bun runtime and dependency versions.
5. **Security and launch readiness:** verify auth, role enforcement, rate limits, CSRF protections, secret handling, legal/operator configuration, email delivery, and backup/restore procedures before any public launch.

## Required validation before deployment

- Install the declared dependency using the pinned Bun runtime and generate a lockfile.
- Run a syntax/build check and add tests for health, authentication, role permissions, archive ingestion validation, graph retrieval, and audit writes.
- Reproduce the archive-ingest 404 with request-path and handler-entry diagnostics in a controlled environment; test with no cookie, analyst/admin cookie, viewer cookie, invalid JSON, and a valid minimal payload.
- Validate USGS and EONET independently, recording HTTP status, schema validity, fetch timestamp, record count, and error detail.
- Verify database migrations and restore from a fresh backup in an isolated database.
- Deploy only from a reviewed branch after explicit approval; do not connect the recovery branch directly to the current production service.

## Current disposition

**Source recovered; independent build and integration tests not yet verified; production deployment not approved.**
