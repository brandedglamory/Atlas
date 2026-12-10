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

The available Railway HTTP records show POST requests to the exact path returning 404. The application log sample reviewed did not show the expected route-selection log for those requests. This points the investigation toward a mismatch between the running handler and recovered source, a request being routed to a different revision/service, or a platform/path-rewrite issue. These are hypotheses, not a confirmed root cause.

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
