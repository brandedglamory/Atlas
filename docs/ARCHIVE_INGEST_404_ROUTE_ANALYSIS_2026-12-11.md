# ATLAS archive-ingest 404 — route-level analysis

Date: 2026-12-11

## Source facts

The recovered `src/index.ts` contains the following route dispatch sequence inside `Bun.serve({ fetch })`:

1. Parse the request URL with `new URL(req.url)`.
2. Log `ATLAS_HTTP_ROUTE` with the method and pathname.
3. Match exact path `/api/knowledge/archive-ingest` with method `POST`.
4. Log `ATLAS_ARCHIVE_INGEST_MATCHED`.
5. Call `getUser(req)`.
6. Return 401 if no authenticated user is found.
7. Return 403 for the viewer role.
8. Parse and validate the submitted records, then write to the knowledge graph.

The handler's surrounding catch returns 502 for thrown errors. The final unmatched-route fallback returns 404.

## Diagnostic implication

For the recovered source, an unauthenticated request to the exact matching method and path should enter the route and return 401; a viewer should return 403. A request that reaches this same dispatch function but fails later due to an exception should return 502. Therefore the observed 404 is not explained by an invalid session or ordinary database exception.

The available Railway HTTP records show POST requests to the exact path returning 404. A fresh comparison of the full Railway-deployed source and GitHub `main` source found both are 106,272 characters and byte-for-byte identical. The deployed artifact contains the exact route match and both expected console log statements. The available application log sample still did not show route-selection logs for the 404 requests. This narrows the remaining possibilities to a runtime/request dispatch discrepancy, request being served by a different active replica/revision than the retrieved artifact, or a platform/path handling issue. These remain hypotheses; the root cause is not confirmed.

## Source comparison

- Railway service: `atlas-command-centre`.
- Source retrieval: deployed code.
- Railway deployed source length: 106,272 characters.
- GitHub `main` source length: 106,272 characters.
- Comparison: byte-for-byte identical.
- Both route-match and route-log statements are present in the deployed artifact.

This proves source parity between the retrieved deployed artifact and GitHub `main`; it does not by itself prove which replica handled a historical HTTP request.

## Safe next test

Before changing code or auth policy:

- identify the exact deployed image/revision and compare its source to the recovered handler;
- issue a no-cookie POST with invalid JSON to the same public host and capture status, response body and request ID;
- check whether the app emits the route-selection log;
- compare the same request through an internal service address only if an approved staging/test invocation exists;
- never log session cookies or authorization headers.

Expected outcomes if the recovered route is running:
- no cookie: 401;
- viewer session: 403;
- analyst/admin with invalid JSON: 400;
- analyst/admin with valid input: success or a specific validation/database error, not a generic 404.

Do not loosen authentication or role checks to work around the 404.


## Additional Railway telemetry review

A read-only HTTP-log query over 2026-12-10 returned five POST requests to the exact route, all HTTP 404. They were recorded under four historical deployment IDs: `bc600842-27d7-44ba-818d-05cad8c9c03c`, `45a7448f-73c9-4038-a595-f052a5af9cb9`, `ef460fe8-dc44-4d04-b62d-9cedcff38f34`, and `4664b873-8a03-4295-bede-7814831060fd`. The latest request was recorded at 2026-12-10 21:16:03.406 UTC and had a 6 ms total duration, 2 ms upstream duration, and an upstream address pointing to the ATLAS service replica. These timings are consistent with a fast application-level 404 rather than a slow database operation, but do not alone identify the handler that returned it.

The available application log query from 22:00 UTC onward returned no rows, and the route-selection marker query over the 2026-12-10 window returned no rows. The absence of those records in the query output is not conclusive proof that no process-level logging occurred.

The latest deployed source still matches the recovered GitHub `main` source byte-for-byte (106,272 characters, as compared in the earlier source-parity review). The root cause therefore remains unresolved. No request was sent to the production endpoint during this review; no authentication controls were changed.


## Isolated route integration result

The review branch's PostgreSQL 16 integration test now performs a real authenticated `POST /api/knowledge/archive-ingest` against the running Bun application. It verifies the route accepts a valid analyst/admin payload, persists one record, returns it from `GET /api/knowledge/archive`, rejects unauthenticated access, rejects viewer access, and enforces JSON content type and the 1 MiB body limit. This passed in GitHub Actions run `48675950522`.

This demonstrates that the handler and database write path work in an isolated Bun/PostgreSQL environment. It does **not** prove the production 404 is fixed. Production source parity remains established, but the historical request was not observed reaching the handler; the live runtime dispatch/revision discrepancy remains open. No request was sent to the production archive-ingest endpoint and no production data was changed.
