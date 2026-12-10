# ATLAS ingestion validation — test report

Date: 2026-12-11

Branch: `atlas/monitoring-feed-validation-2026-12-11`

## Result

The validation module and its deterministic test suite were executed with Node.js `node --test` in an isolated local working directory.

- Tests passed: 8
- Tests failed: 0
- Tests skipped: 0
- External network requests: none
- Production services touched: none

## Covered cases

1. USGS GeoJSON valid record acceptance, duplicate ID rejection, missing geometry rejection, invalid coordinate-range rejection and malformed record rejection.
2. USGS invalid top-level schema.
3. NASA EONET valid event acceptance, duplicate ID rejection and malformed record rejection.
4. Valid empty EONET feed.
5. HTTP 503 is classified as unavailable, not as an empty feed.
6. Invalid JSON and invalid EONET schema.
7. Unexpected response content type.
8. Accepted and rejected record counters for a valid EONET payload.

## Limitations

These tests validate the helper and deterministic fixtures only. They do not prove that the live USGS or NASA services are currently reachable, that the deployed Railway worker imports this module, or that production database writes are correct. The helper remains isolated from the deployed worker. A staging integration and database telemetry test are still required before deployment.
