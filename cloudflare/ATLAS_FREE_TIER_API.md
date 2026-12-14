# ATLAS free-tier Cloudflare API Worker

This is a separate, staging-only Worker. It does not replace the existing `atlas-staging` database connectivity probe or the `atlas-edge-staging` gateway.

## Scope of this first slice

- Read-only public-source endpoints for USGS earthquakes, NASA EONET natural events, Open-Meteo weather and GDELT news.
- Database readiness check through the existing staging Hyperdrive binding.
- The database check fails closed unless the connected identity is `atlas_worker`, database is `atlas_staging`, and schema migration version is 6.
- No database writes, schema migrations, authentication changes, production bindings, production data or production credentials.
- Upstream errors return an explicit unavailable response; no fake or seeded records are generated. Upstream redirects are rejected, JSON content types are enforced, and streamed responses are capped at 5 MiB using the shared bounded-response reader.

## Endpoints

- `GET /healthz` — Worker process readiness only; does not claim database readiness.
- `GET /api/system/health` — checks staging database identity and schema.
- `GET /api/intelligence/earthquakes` — USGS GeoJSON.
- `GET /api/intelligence/natural-events` — NASA EONET.
- `GET /api/intelligence/weather?lat=<latitude>&lon=<longitude>` — Open-Meteo.
- `GET /api/intelligence/news?q=<query>` — GDELT.

All responses use `Cache-Control: no-store`. Only GET and HEAD are accepted. This is a public read-only staging API; it does not expose analyst accounts, private records or write operations.

## Local validation

```sh
bun install --frozen-lockfile
bun test cloudflare/atlas-api-staging.test.mjs
bunx wrangler@4 deploy --config cloudflare/wrangler.atlas-api-staging.jsonc --dry-run --outdir /tmp/atlas-api-staging-build
```

## Deployment

Deployment is manual-only through `.github/workflows/atlas-free-staging-api.yml`. It requires the explicit boolean confirmation and the existing GitHub Actions `test` environment Cloudflare credentials. It creates a separate Worker named `atlas-api-staging`; it does not modify `atlas-staging`, `atlas-edge-staging`, Railway or production services.

The first slice is not the complete ATLAS application. Browser UI, account/session workflows, privileged analyst routes, agent execution, email verification and persistent ingestion require separate compatibility and security work before migration.
