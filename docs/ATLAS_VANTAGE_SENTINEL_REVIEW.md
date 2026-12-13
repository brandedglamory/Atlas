# ATLAS additional-component review — Vantage Sentinel

Historical source snapshot: `Leonydis137/all-projects@a240464814c948ef19602cf78ea6f049b184e354`
Method: read-only inspection of Worker, collector, Wrangler configuration, D1 schema, README and GitHub Actions workflow. No secrets were accessed; no D1 query, deployment or workflow was run.

## Decision: BLOCKED from ATLAS and any shared/public deployment

Vantage Sentinel is a separate additional component from the historical repository, not one of the current 27 catalog entries. Its README describes it as an edge control plane for the live Vantage-ARS office.

### Confirmed high-risk conditions

1. **Public operational-data endpoints:** `GET /api/status`, `/api/briefing` and `/api/snapshots` are unauthenticated. They expose D1-derived operational facts including pending decisions, queued tasks, agent states, lead counts, activity timestamps, health details and repository workflow metadata. The code comments explicitly call read paths public. Whether this is acceptable for the intended product has not been established; it is not safe to expose these details by default.
2. **Production resource binding:** `wrangler.toml` binds the Worker to an existing D1 database named `vantage-data`, with a fixed database ID and account ID. The collector reads production Vantage-ARS health at `https://www.vantage-ars.co.za/api/health`. This is a production-coupled service, not an isolated ATLAS staging component.
3. **Automatic production schema/deploy workflow:** the historical `.github/workflows/deploy-sentinel.yml` triggers on pushes to `main` affecting the Sentinel directory, runs tests, applies `schema.sql` remotely to the configured `vantage-data` D1 database, deploys the Worker, and installs secrets. A push can therefore change production infrastructure and route traffic. ATLAS must not mirror this workflow into its own branch or run it.
4. **Public Worker endpoints and cron:** `workers_dev = true`, preview URLs are enabled, and a 15-minute cron invokes data collection. This may create a publicly addressable worker and recurring reads/writes against the bound database.
5. **Refresh endpoint:** bearer-token protection exists for `POST /api/refresh` using a constant-time comparison helper. That is a positive control for the write route, but it does not protect public read routes or prove token rotation/authorization.
6. **Source collection and AI briefing:** collector reads the live Vantage-ARS health URL, Cloudflare Worker metadata, D1 tables and GitHub API; it sends the collected facts to OpenAI for briefing. It includes a deterministic fact-digest fallback and validates briefing numerals against source facts. These are useful evidence-integrity patterns, but they do not justify public exposure or production binding.

### Required before reconsideration

- Fork a separate staging configuration with a new D1 database, new Worker name, staging-only account/project bindings and no production URLs or credentials.
- Require authentication and role-based authorization for all status, briefing, snapshots and refresh endpoints; scope returned facts by tenant/operator role and redact sensitive fields.
- Disable public workers.dev/preview URLs unless explicitly required and protected.
- Remove the production-triggering GitHub Actions workflow from the ATLAS integration path. Production deployments must remain manual, separately approved and outside this project.
- Use least-privilege Cloudflare/GitHub tokens, separate secret namespaces and rotation procedures.
- Add tests proving unauthenticated reads fail, unauthorized roles cannot view operational facts, no production DB/URL can be configured in staging, and secrets are never returned/logged.
- Confirm data classification, retention, privacy/legal basis and OpenAI processing policy for the collected operational facts.
- Only after isolated staging tests should a reviewed read-only adapter be considered for ATLAS.

## Safety boundary

This review did not run the workflow, contact the Vantage-ARS health URL, query D1, access Cloudflare resources, read secrets, deploy or modify either upstream repository. No production resource was changed.
