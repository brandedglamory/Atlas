# ATLAS production release gates

Status date: 2026-12-14  
Current state: **not production-ready**. Production Railway services, databases, DNS and traffic have not been changed by this review branch.

## Engineering gates

| Gate | Current evidence | Still required before release |
|---|---|---|
| App/worker build | Bun 1.4.4 frozen-lockfile install and worker compile pass in CI. Synapse Android unit tests and debug APK assembly passed in run [49374236127](https://github.com/brandedglamory/Atlas/actions/runs/49374236127), after removing an unused Foojay resolver plugin. | Latest full CI for the current backup, restore, origin-isolation and tenant-test changes must finish green; reproduce Railway function-image startup and health checks. |
| Feed ingestion | Deterministic ingestion validation passes; latest run [49377789679](https://github.com/brandedglamory/Atlas/actions/runs/49377789679) ingestion job passed. | Live staging provider failures, freshness, idempotency, quota and scheduler verification. |
| Endpoint monitor SSRF | DNS-pinned request module and negative tests cover redirects, address pinning, TLS and response bounds. | Live staging HTTPS/TLS, redirect, mixed-DNS, timeout and body-cap drills. |
| Request bodies and API boundaries | Streaming body limits and integration coverage for 400/413/415, authentication, role restrictions and cross-origin writes. | Complete latest PostgreSQL integration run and independent security review. |
| Tenant isolation | Integration tests now exercise analyst-owned watchlists and agent jobs, including administrator cross-tenant read/delete/run attempts. | Latest integration test must pass; independently review every route and object identifier. |
| Email verification | One-time hashed token flow and mocked email tests pass. | Configure verified sender, deliver real email, consume token, and test expiry/resend/rate limits. |
| Database migrations | Six ordered migrations; schema version 6. Disposable PostgreSQL integration tests run in CI. | Apply schema 6 to an isolated live staging database; verify clean install, upgrade, rollback and restore. |
| Archive ingestion | Authenticated archive-ingest route has integration coverage for unauthenticated, viewer, cross-origin, malformed, successful and oversized requests. | Live staging verification and audit-log review. |
| Backups and retention | B2-compatible worker code now declares/locks the AWS S3 SDK, uses consistent read-only `REPEATABLE READ` snapshots, client-side AES-256-GCM encryption, B2 SSE-B2, upload read-back/decrypt validation and version-aware retention by exact version ID. | Configure `ATLAS_BACKUP_ENCRYPTION_KEY` in the staging secret manager; verify B2 bucket privacy and key scope; run live upload/read-back, SSE-B2 response, retention and disposable restore drills. None of those live B2 operations has yet been performed. |
| Restore tooling | `bun run restore:staging` requires staging mode, explicit confirmation, exact PostgreSQL host allowlist, staging/disposable DB name, current schema, empty target, transaction, row-count checks and bigserial sequence resets. | Provision a separate disposable Neon branch/database and complete a real encrypted restore. Tooling is not restore evidence. |
| Backup launch gate | Production readiness now requires a successful backup record whose detail proves client-side AES-256-GCM upload read-back, plus a separately recorded restore drill. | Complete and document both operational tests; do not set the restore-tested flag before a real restore. |
| Environment isolation | OpenAPI uses a same-origin URL; monitor self-check has no hard-coded production fallback and pins staging to an exact approved HTTPS host; J.A.R.V.I.S. requires explicit `ATLAS_ORIGIN` and exact staging-host validation. Regression tests cover these rules. | Configure the environment-specific host variables on a real staging service and verify no staging request can reach production. |
| Cloudflare Workers | Live inventory confirms `atlas-api-staging` version 5, `atlas-staging-ingest` version 2 and `atlas-staging` connectivity probe version 4, all deployed 2026-12-11 and bound to the staging Hyperdrive configuration. | Deploy and verify current schema-6 API/ingest bundles through the guarded staging workflows; run health, auth and database-isolation checks. The current deployed versions predate the latest source changes. |
| Monitoring runtime | Worker source, backup/retention code and observability configuration exist. | Provision a staging service, run the scheduler, verify degraded-state alerts, freshness and log redaction. |
| Staging application runtime | Railway inventory confirms the separate `ATLAS-staging` / `staging` environment has `ATLAS_ENV=staging` and the five expected B2 variable names. | There are currently zero Railway staging services because service creation is blocked by the workspace resource limit. This prevents live B2 and application-runtime verification. |

## Operator and compliance gates

- Register the operating entity and confirm its legal name and physical address.
- Appoint and configure the Information Officer and monitored privacy/support contact.
- Complete South African POPIA review, privacy notice, terms, retention schedule, cross-border processing review and incident process.
- Configure and verify an email sender domain for Resend.
- Configure the public app URL and custom domain, DNS, TLS and support contact.
- Verify ownership and authority for any user-submitted endpoint monitor targets.
- Confirm payment/financial capabilities are out of scope unless separately reviewed.

These are operator/legal tasks and cannot be certified by CI or by source-code changes.

## Required staging secrets and variables

Keep secrets only in Railway variables or an approved secrets manager. Do not paste API keys or encryption keys into GitHub, logs or chat.

- Existing B2 shared variable names in Railway staging: `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. Values have not been read or independently validated.
- New required secret: `ATLAS_BACKUP_ENCRYPTION_KEY`, canonical base64 encoding of exactly 32 random bytes. Store a recovery copy separately from B2. Losing it makes encrypted backups unrecoverable; the current implementation uses one active key and does not support multi-key rotation.
- For J.A.R.V.I.S. and monitor self-check in staging: explicitly configure `ATLAS_ORIGIN` and `ATLAS_STAGING_ORIGIN_HOST` to the approved HTTPS staging host. Do not point either to production.
- For restore drills: configure `ATLAS_RESTORE_DATABASE_URL`, `ATLAS_RESTORE_ALLOWED_HOST`, `ATLAS_RESTORE_OBJECT_KEY`, and the explicit one-shot confirmation only in a disposable staging context.

## Live configuration inventory

- The existing production app inventory previously lacked `RESEND_API_KEY`, `ATLAS_FROM_EMAIL` and `ATLAS_PUBLIC_URL`; real email verification is not certified.
- Operator identity/address, privacy contact, Information Officer, legal-review flag and custom-domain configuration were absent from the prior inventory.
- B2 values and resource scope remain unverified; the private bucket and restricted application key are operator-reported. The previously exposed Master Application Key was rotated, per operator confirmation.
- `ATLAS_BACKUP_ENCRYPTION_KEY` has not been generated or configured in the running staging service.
- The Cloudflare edge gateway source is compiled and tested but is not deployed as a live gateway. The three deployed Workers listed above are the staging API, ingest and connectivity probe.

## Pull requests and release controls

- [PR #55 — R2 blocker and staging verification](https://github.com/brandedglamory/Atlas/pull/55) remains a draft.
- [PR #56 — Backblaze B2, encrypted backups, restore tooling and staging validation](https://github.com/brandedglamory/Atlas/pull/56) remains a draft stacked on PR #55.
- Latest full CI run for the current source head: [49377789679](https://github.com/brandedglamory/Atlas/actions/runs/49377789679). Ingestion and mobile validation passed; PostgreSQL app integration and Synapse Android jobs were still running when this document was updated.
- A pre-existing Railway production staged patch was observed on `atlas-command-centre`; it has not been accepted or applied.

1. Keep production on its current known-good Railway function image until repository build and start command are reproducible.
2. Use an isolated staging environment and staging database; never test migrations against production.
3. Do not merge or deploy draft PRs until every required gate has evidence.
4. Obtain explicit approval before production migration, source switch, deployment, DNS change or traffic cutover.
5. Verify rollback and post-deployment health before enabling public registration.

A successful compile or unit test is not evidence that the application is production-ready. Live object storage, restore, schema-6 Worker deployment, a running staging application, independent security review and legal/operator gates remain outstanding.
