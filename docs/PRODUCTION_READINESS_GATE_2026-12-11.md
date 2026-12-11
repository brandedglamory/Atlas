# ATLAS production-readiness gate

Assessment date: 2026-12-11  
Scope: GitHub review candidate and currently observed Railway/Cloudflare deployment state.  
Decision: **NOT APPROVED FOR PRODUCTION RELEASE**

This document is an evidence-based release gate. A green CI run is necessary but is not equivalent to a production-equivalent staging deployment, operational acceptance, or legal approval.

## 1. Verified source and CI

- Recovered ATLAS source was previously retrieved from the live Railway service and compared byte-for-byte with the GitHub recovery source.
- GitHub `main` now contains the hardening candidate merged through PR #3. The current Railway deployment has not been redeployed from this source.
- GitHub Actions run [48678547355](https://github.com/brandedglamory/Atlas/actions/runs/48678547355) passed on the review branch:
  - deterministic ingestion suite and Bun 1.4.4 compilation of app and monitoring worker;
  - 9 Cloudflare gateway tests and Worker compilation;
  - 2 application integration tests against disposable PostgreSQL 16, including auth, email verification through a local stub, session behavior, archive-ingest permissions, request-body limits, and pinned HTTPS monitor behavior.
- These tests use local fixtures and disposable infrastructure. They do not prove live provider availability, real email delivery, Railway runtime compatibility, production migration safety, or external penetration-test results.

## 2. Current Railway and Cloudflare state

- ATLAS, J.A.R.V.I.S., PostgreSQL, monitoring worker, and restore-drill services were reported online/cron-succeeded with zero Railway service issues in the latest observed environment status.
- ATLAS's latest deployed release remains `4664b873-8a03-4295-bede-7814831060fd` (2026-12-10 21:15:39 UTC). The service is marked `live-with-staged-changes`.
- A staged source change points the ATLAS service at GitHub `brandedglamory/Atlas` branch `main` and replaces the inline Railway Function image/start command. It has **not** been committed or deployed. Do not commit this patch until the repository build and start behavior have been verified in an isolated Railway-equivalent staging environment and rollback is rehearsed.
- Railway PostgreSQL point-in-time recovery is disabled and its native backup schedule list is empty.
- A custom compressed database snapshot exists in object storage and an isolated-schema restore drill succeeded: 13 tables and 4,068 rows validated. This is useful evidence but is not a substitute for tested automated backup freshness, off-site retention policy, and point-in-time recovery.
- Cloudflare account inventory showed no Workers, KV namespaces, D1 databases, or zones/domains. R2 inventory could not be verified because its API returned 403. The proposed edge gateway is code-only, tested and compiled in CI, but undeployed. No traffic is routed through Cloudflare.

## 3. Release blockers

| Area | Current evidence | Required before release |
|---|---|---|
| Railway build/runtime | Bun 1.4.4 compile and disposable DB integration pass; live Railway Function packaging not reproduced | Create/authorize isolated staging; verify exact source build, startup command, health checks, environment variables, cron jobs, logs and rollback |
| Database migrations | Versions 1–4 pass against clean disposable PostgreSQL 16 | Restore a current production backup into staging; compare schema/data; rehearse forward migration and rollback/restore; inspect locks, duration and data compatibility |
| Email verification | Local email stub passes | Configure verified Resend sender, public HTTPS URL and production API credential securely; send and verify real messages; test resend, expiry, replay and deliverability |
| Archive ingestion | Isolated route tests pass; historical production 404 remains unexplained | Reproduce the path safely in staging and verify route-selection logs, authentication, persistence and readback; do not loosen authorization |
| Monitoring ingestion | Candidate validates USGS/EONET and reports degraded state in fixtures | Run staged live source checks; verify HTTP status, schema, freshness, accepted/rejected counts, duplicate behavior, source-check persistence and recovery after outage |
| Endpoint monitor SSRF | DNS-pinned HTTPS behavior has deterministic integration coverage | Independent review of resolver/connector behavior, IPv4/IPv6 and rebinding edge cases; controlled staging tests |
| Backups/restore | One compressed snapshot and one isolated-schema restore drill validated | Define RPO/RTO, schedule and alerting; prove latest backup freshness, integrity, encryption, retention, independent restore and disaster-recovery ownership; enable PITR if supported/approved |
| J.A.R.V.I.S. | Service is online; successful OpenRouter completion is not independently verified | Test provider authentication, model availability, timeouts, rate limits, cost ceilings, logging redaction and degraded behavior |
| Cloudflare/domain | No domain/zone/Worker deployed | Decide whether Cloudflare is required; register/verify domain, configure TLS and restricted staging route, test edge gateway and origin protection before any traffic switch |
| Security | Static review and automated tests only | Independent security review, browser testing, CSRF/authorization review, secrets rotation, rate-limit review and incident-response procedure |
| POPIA/legal | Terms/privacy pages remain drafts; operator/contact details incomplete | South African legal review; confirm responsible operator, registered name/address, Information Officer where applicable, privacy contact, lawful basis, retention, cross-border transfer safeguards and user-rights workflow |
| Operations | Monitoring/backup workers run, but telemetry semantics and backup automation need operator sign-off | Define on-call owner, alert thresholds, runbooks, audit review, restore cadence, provider outage procedure and service-level expectations |

## 4. Non-negotiable release controls

1. Keep the current Railway production deployment and production database unchanged until staging acceptance and explicit owner approval.
2. Do not apply migrations to production from a GitHub merge or a CI job.
3. Do not commit the staged Railway source change or switch the live service to GitHub until the exact repository build/start/rollback path has passed in staging.
4. Do not expose the Cloudflare Worker publicly until the domain, TLS, access restriction and origin policy are verified.
5. Do not set launch-readiness flags manually to make a dashboard green.
6. Do not use fabricated feed records, simulated status, mock email, or test fixtures as production evidence.
7. Never log or disclose API keys, session cookies, authorization headers, database URLs or backup credentials.

## 5. Owner inputs still required

The following cannot be truthfully supplied by automation:
- Legal operator identity and registered business details.
- Public support and privacy contact details; Information Officer details where applicable.
- Verified production email sender and authorized Resend credential.
- Production domain choice and DNS authority.
- Agreed RPO/RTO, backup retention and who owns recovery decisions.
- Explicit approval for a separate staging environment if it creates additional resource use.
- Final approval to schedule a production rollout after all gates pass.

## 6. Current decision

**Release blocked.** The source candidate has meaningful automated verification, but the live service still runs the earlier Railway deployment. Production-equivalent staging, real provider/email tests, archive-ingest 404 diagnosis, backup/PITR acceptance, legal/POPIA review, domain/TLS, and an explicitly approved rollout remain outstanding.
