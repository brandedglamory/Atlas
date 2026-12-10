# ATLAS ingestion validation module

This module is a staging-ready, dependency-free validation layer for USGS GeoJSON and NASA EONET ingestion.

## Run tests

```sh
node --test workers/ingestion-validation.test.mjs
```

The fetch function is injected so tests use deterministic responses and do not make external requests.

## Integration contract

For each source, call `fetchValidatedJson(fetch, url, validator)` and persist its result to source-health telemetry. A source is healthy only when `ok === true`. Persist `statusCode`, `latencyMs`, `acceptedCount`, `rejectedCount`, and a bounded/redacted `error`.

Do not create source metadata nodes as evidence of feed health. Do not label a scheduler run healthy merely because the process exited. A valid empty feed is healthy with zero accepted records; an HTTP error, timeout, parse error or schema failure is unhealthy.

This module is not yet wired into the deployed Railway worker. It must pass tests and a staging integration review before any deployment.
