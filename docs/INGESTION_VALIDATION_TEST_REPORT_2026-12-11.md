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
