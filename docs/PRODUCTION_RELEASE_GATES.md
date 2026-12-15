# ATLAS production release gates

Status date: 2026-12-15
Current state: **not production-ready**. Live Railway production services remain untouched; a separate Cloudflare/Neon pre-production staging path is now deployed and verified.

## Current Cloudflare/Neon staging evidence (2026-12-15)

- Staging UI/API: https://atlas-api-staging.brandedglamory-atlas.workers.dev/
- API health: https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/health
- Ingestion status: https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/ingestion
- Ingestion Worker health: https://atlas-staging-ingest.brandedglamory-atlas.workers.dev/healthz
- Isolated Neon database: `atlas_staging`, schema version 6, accessed through staging Hyperdrive. Authenticated isolation evidence: [successful GitHub Actions run](https://github.com/brandedglamory/Atlas/actions/runs/49604769539).
- The staging ingestion gate verified both USGS and NASA source checks as successful and confirmed 527 graph nodes / 560 relationships in PostgreSQL.
- A completed live API smoke run verified USGS, NASA EONET, GDELT and Open-Meteo. GDELT rate limiting is treated as a provider-degraded state, not a fabricated empty feed.
- The ingestion audit JSONB writer/reader fix is deployed; the next scheduled run must verify new audit details are stored as JSONB objects.
- This staging deployment does not modify or replace the live Railway production services. No production release is approved.

## Engineering gates

| Gate | Current evidence | Required before release |
|---|---|---|
| App/worker compile | Bun 1.4.4 CI compile passed; committed `bun.lock` and frozen install pass | Reproduce Railway function-image start command and runtime startup |
| Feed ingestion | Live staging PostgreSQL integration passed; USGS and NASA source checks persisted; 527 nodes and 560 relationships verified; live USGS/NASA/GDELT/Open-Meteo smoke checks passed in a completed run | Repeated-run freshness/idempotency evidence, provider outage/recovery drills and alerting |
| Endpoint monitor SSRF | DNS-pinned request module and unit tests pass | Live staging HTTPS/TLS test, redirects, mixed DNS, timeout and body cap |
| Request bodies | Streaming 1 MiB parser and unit tests pass | Staging requests with chunked/oversized payloads and 400/413/415 verification |
| Email verification | One-time hashed token flow and mocked Resend tests pass | Configure verified sender, deliver real email, consume token, test expiry/resend/rate limits |
| Database migrations | Four ordered migrations and fake-DB tests pass | Apply to disposable staging DB, test clean install/upgrade/rollback/restore |
| Archive ingestion | Source handler exists; historical 404s remain unexplained | Controlled authenticated staging test for 401/403/400/success and audit writes |
| Backups | No current verified backup/restore evidence for the active Neon staging database | Configure encrypted automated backups, retention, integrity checks and an independent current restore drill; define RPO/RTO |
| Security | Static guardrails and staging API/ingestion tests pass; dashboard is still public/read-only | Add production authentication/access policy, MFA/admin authorization, independent security review and live penetration testing |
| Monitoring | Cloudflare Worker telemetry and scheduled ingestion verified; provider degradation is surfaced | Configure alerts, freshness thresholds, on-call ownership, backup alerts and recovery runbooks |

## Operator and compliance gates

- Register the operating entity and confirm its legal name and physical address.
- Appoint and configure the Information Officer and monitored privacy/support contact.
- Complete South African POPIA review, privacy notice, terms, retention schedule, cross-border processing review, and incident process.
- Configure and verify an email sender domain for Resend.
- Configure the public app URL and custom domain, DNS, TLS, and support contact.
- Verify ownership and authority for any user-submitted endpoint monitor targets.
- Confirm payment/financial capabilities are out of scope unless separately reviewed.

## Required environment variables

See `.env.example`. Keep secrets only in Railway variables or an approved secrets manager. Do not paste API keys into GitHub, logs, or chat.

## Release controls

1. Keep production on the current known-good Railway function image until the repository build and start command are reproducible.
2. Use an isolated staging environment and staging database; do not test migrations against production.
3. Do not merge or deploy the draft PR until every required gate above has evidence.
4. Obtain explicit approval before production migration, source switch, deployment, DNS change, or traffic cutover.
5. Verify rollback path and post-deployment health before enabling public registration.

A successful compile or unit test is not evidence that the application is production-ready.


## Live configuration inventory reviewed 2026-12-11

The Railway variable-name inventory was inspected without exposing variable values.

- ATLAS application has `DATABASE_URL`, bootstrap secret, restore-test flag, and Railway platform variables.
- It does **not** currently have `RESEND_API_KEY`, `ATLAS_FROM_EMAIL`, or `ATLAS_PUBLIC_URL`.
- Operator identity/address, privacy contact, Information Officer, legal-review flag, and custom-domain configuration are also absent from the application variable inventory.
- The monitoring worker has the expected S3-compatible backup variable names configured; values were withheld and were not inspected.

Consequently, the email verification flow cannot send real verification emails yet, and the legal/operator/domain release gates remain unmet. No variables were added or changed.
