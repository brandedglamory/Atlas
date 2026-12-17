# ATLAS production release gates

Status date: 2026-12-15  
Current state: **not production-ready**. Production Railway services, databases, DNS and traffic have not been changed by this review branch.

## Latest CI evidence

The latest completed full validation for source head `7a15d2013b98258e3713c59b1bceda98cefe23a5` is [run 49378044860](https://github.com/brandedglamory/Atlas/actions/runs/49378044860). All four jobs passed: ingestion-validation, Synapse Android validation, mobile validation and app-integration. The app integration ran against disposable PostgreSQL and a local email stub. The run also completed application/worker/J.A.R.V.I.S. builds, Cloudflare staging bundle dry-runs and staging API/ingestion tests. This is CI evidence only, not live deployment or provider verification. Earlier run [49374716107](https://github.com/brandedglamory/Atlas/actions/runs/49374716107) failed ingestion validation; the later run is the successful completed attempt.

## Engineering gates

| Gate | Current evidence | Still required before release |
|---|---|---|
| App/worker build | Frozen-lockfile install, application/monitor/J.A.R.V.I.S. builds, Cloudflare staging bundle dry-runs, Synapse Android tests and mobile type checks passed in run 49378044860. | Reproduce Railway function-image startup and health checks in a real isolated staging runtime. |
| Feed ingestion | Deterministic ingestion validation and staging API/ingestion tests passed in run 49378044860. | Live provider failures, freshness, idempotency, quota and scheduler verification. |
| Endpoint monitor SSRF | DNS-pinned request module and negative tests cover redirects, address pinning, TLS and response bounds. | Live staging HTTPS/TLS, redirect, mixed-DNS, timeout and body-cap drills. |
| API boundaries and tenant isolation | PR #89 adds two-user integration coverage for watchlists and agent jobs (not yet merged). Live Neon inspection found all 16 public application tables have RLS disabled; `atlas_worker` has full DML grants on all 16 tables including `schema_migrations`. | Refactor to transaction-scoped identity before enabling RLS; split app, read-only API and ingestion DB roles; remove unnecessary grants; independently review every route/object identifier and run live tenant-isolation tests. |
| Email verification | Hashed one-time token flow and mocked tests pass. | Verified sender, real email delivery, token consumption, expiry/resend/rate-limit tests. |
| Database migrations | Six ordered migrations; isolated Neon staging database has schema version 6. | Clean install, upgrade, rollback and restore rehearsal on disposable staging database. |
| Archive ingestion | Integration coverage for unauthenticated, viewer, cross-origin, malformed, successful and oversized requests. | Live staging verification and audit-log review. |
| Backups and retention | B2 code uses read-only REPEATABLE READ snapshots, client-side AES-256-GCM, B2 SSE-B2, upload read-back/decrypt validation and version-aware retention. | Configure ATLAS_BACKUP_ENCRYPTION_KEY; verify B2 bucket privacy/key scope; run live upload/read-back, SSE-B2, retention and disposable restore drills. No live B2 operations have been performed. |
| Restore tooling | Guarded restore command checks staging mode, explicit confirmation, exact host allowlist, disposable database name, current schema, empty target, transaction, row counts and sequences. | Separate disposable Neon target and real encrypted restore. Tooling is not restore evidence. |
| Cloudflare Workers | API v5, ingest v2 and connectivity probe v4 deployed 2026-12-11 against staging Hyperdrive. | Deploy current schema-6 API/ingest bundles via guarded workflow; verify public health, auth and database isolation. Existing deployed versions predate current source. |
| Monitoring runtime | Worker source and observability configuration exist. | Provision staging runtime, run scheduler, verify degraded alerts, freshness and log redaction. |
| Staging application runtime | Railway staging has five B2 variable names but zero services. A Render Blueprint now plans one Docker web service on the Free plan in Frankfurt with auto-deploy disabled. | Render plan `exs-dcgnp6a9lscs73degc50` is awaiting operator approval; no service has been created. DATABASE_URL, B2 credentials, backup encryption key, email sender credentials and public URL must be entered directly in Render's Environment UI. Free services sleep after 15 minutes idle and are staging/test only, not production hosting. |

## Operator and compliance gates

- Register operating entity; confirm legal name and address.
- Appoint Information Officer and monitored privacy/support contact.
- Complete South African legal/POPIA review, privacy notice, terms, retention, cross-border processing and incident process.
- Verify Resend sender domain and real email delivery.
- Configure public URL, custom domain, DNS and TLS.
- Verify authority for user-submitted endpoint monitor targets.
- Confirm payment/financial capabilities remain out of scope unless separately reviewed.

## Required staging secrets

Keep secrets only in a staging secret manager; never paste them into chat or commit them.

- B2 variable names present in Railway staging: S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY. Values and key scope have not been independently validated.
- Required ATLAS_BACKUP_ENCRYPTION_KEY: canonical base64 encoding of exactly 32 random bytes, with separate recovery copy. Current implementation has one active key and no multi-key rotation.
- Configure ATLAS_ORIGIN and ATLAS_STAGING_ORIGIN_HOST to the approved HTTPS ATLAS staging host; configure ATLAS_JARVIS_STAGING_ORIGIN_HOST separately to the approved HTTPS J.A.R.V.I.S. staging hostname used by the monitor self-check.
- Restore-only variables ATLAS_RESTORE_DATABASE_URL, ATLAS_RESTORE_ALLOWED_HOST, ATLAS_RESTORE_OBJECT_KEY and one-shot confirmation belong only in disposable staging context.

## Live configuration inventory

- Production app inventory previously lacked RESEND_API_KEY, ATLAS_FROM_EMAIL and ATLAS_PUBLIC_URL; real email verification is not certified.
- Operator identity, privacy contact, Information Officer, legal-review flag and custom domain were absent from prior inventory.
- Private B2 bucket and restricted application key are operator-reported, not independently verified. Master Application Key rotation is operator-confirmed.
- ATLAS_BACKUP_ENCRYPTION_KEY is not configured/verified in a running staging service.
- Cloudflare edge gateway source is compiled/tested but not deployed. Three deployed Workers are staging API, ingest and connectivity probe.
- Cloudflare executor is restricted to Cloudflare API requests and cannot probe public Worker URLs. Connected GitHub integration exposes no workflow-dispatch action; no confirmation-gated deployment was triggered.

## Pull requests and release controls

- [PR #55 — R2 blocker and staging verification](https://github.com/brandedglamory/Atlas/pull/55) remains draft.
- [PR #56 — Backblaze B2, encrypted backups, restore tooling and staging validation](https://github.com/brandedglamory/Atlas/pull/56) remains draft stacked on PR #55.
- A pre-existing Railway production staged patch was observed on atlas-command-centre; it has not been accepted or applied.

1. Keep production on its known-good Railway image until repository build/startup is reproducible.
2. Use isolated staging and staging database only.
3. Do not merge/deploy draft PRs until every required gate has evidence.
4. Obtain explicit approval before production migration, source switch, deployment, DNS change or traffic cutover.
5. Verify rollback and post-deploy health before public registration.

A successful CI run is not proof of production readiness. Live object storage, restore, schema-6 Worker deployment, running staging application, independent security review and legal/operator gates remain outstanding.

---

## Evidence update — 2026-12-17 (supersedes the earlier staging table where applicable)

| Gate | Current evidence | Still required |
|---|---|---|
| B2 staging storage | Live two-version upload/read-back passed; SHA-256 matched; B2 returned AES256; production retention function deleted both expired test versions via DeleteObjects and verified cleanup. | Cross-bucket/prefix-boundary denial and the real scheduled 30-day retention run on backup prefix. |
| Encrypted restore | B2 object authenticated/decrypted and restored transactionally to isolated schema-7 Neon restore database; 3,615 rows across 15 tables verified; sequences reset. Latest backup_runs row records a successful 103,949-byte encrypted read-back. | Second independent restore and recovery-key custody/rotation review. |
| Restore implementation | JSONB binding defect fixed with explicit `$1::text::jsonb`; regression test added and included in successful CI. One-shot restore flag is false. | Keep restore flag disabled outside deliberate disposable drills. |
| Staging runtime | Render `atlas-staging-app` is live on Free plan in Frankfurt, auto-deploy disabled; health checks pass. | Free plan is staging-only; choose always-on production hosting before launch. |
| Cloudflare Workers | API Worker v1f877432, ingestion Worker v89390ff8; five-minute cron. The 04:20:30 UTC run committed USGS (201), GDACS (14) and NASA EONET (100) accepted records and graph updates. Health, graph, ingestion-status, weather and natural-events endpoints return HTTP 200. | UI asset delivery, Render auth/email verification and full provider-degradation acceptance. |
| Tenant isolation | Savepoint-based live probes as `atlas_api_runtime` verified user separation across watchlists, jobs, monitors, audit events, alerts, monitor checks and integration registrations; cross-user insert denied; all test rows rolled back. | Independent security review and production acceptance. |
| CI | PR head `1e1021a966ec14ef51e662f81abc6163db0ab315` passed runs [49971774592](https://github.com/brandedglamory/Atlas/actions/runs/49971774592) and [49971779959](https://github.com/brandedglamory/Atlas/actions/runs/49971779959), all four jobs green. | Reconcile draft stacked PR with current `main`; do not force-merge. |

The following remain hard production gates: independent security review; South African legal/POPIA review; registered operating entity and Information Officer; verified support/privacy contact; transactional email sender and deliverability; production domain/DNS/TLS; monitoring and alert routing; rollback rehearsal; and explicit production release approval. No production resource has been changed by the staging verification work above.
## Email and domain status — 2026-12-17

- Render staging variable inventory includes `ATLAS_PUBLIC_URL` but lacks `ATLAS_EMAIL_API_KEY`, `RESEND_API_KEY` and `ATLAS_EMAIL_FROM`; no live transactional email verification is possible yet.
- No custom ATLAS production domain is attached. DNS, TLS, sender-domain verification and deliverability remain hard release gates.
- CI run [49972578486](https://github.com/brandedglamory/Atlas/actions/runs/49972578486) passed all four validation jobs after the live B2 retention smoke test was added.
## Database identity separation — 2026-12-17

| Runtime | Verified boundary | Status |
|---|---|---|
| API Worker | `atlas_worker` login has no direct table/sequence grants; assumes only `atlas_api_reader` (`NOLOGIN`, read-only). | Verified live; API health/graph/ingestion endpoints HTTP 200. |
| Ingestion Worker | `atlas_ingest_runtime` login has no direct grants; assumes only `atlas_ingest_writer` (`NOLOGIN`, limited graph upsert + source/audit append). | Verified live by successful scheduled run and completion audit event. |
| Render application | `atlas_api_runtime` is `NOINHERIT`, can read the global graph but cannot insert/update graph nodes/edges or use the graph sequence; user/tenant, audit and backup-run operations remain. | Verified live by SQL privilege check and read-only graph query. |

Production still requires an independent security review, South African POPIA/legal review, verified transactional email and sender domain, production domain/DNS/TLS, always-on hosting, second independent restore, recovery-key custody/rotation, actual scheduled 30-day retention on the backup prefix, cross-bucket/prefix-boundary denial, monitoring/alert routing and rollback rehearsal.

## Backup scheduler verification — 2026-12-17 04:36 UTC

- Cloudflare Worker `atlas-staging-backup-trigger` is deployed at 100% on version `8f893703-f2fe-4b25-88dd-accbadc4e9f8`. Its Workers Scripts schedule inventory reports cron `0 2 * * *` (02:00 UTC daily), created at `2026-12-17T04:23:55.729Z`.
- The schedule was created after the 2026-12-17 02:00 UTC execution slot. A Workers Observability query for this Worker returned zero invocation events from 02:00–04:36 UTC on 2026-12-17. Therefore no scheduled backup run has yet been observed; the first expected scheduled opportunity is 2026-12-18 02:00 UTC. Do not mark automated daily backup as verified until its invocation and resulting `backup_runs` row are confirmed.
- The deployed Worker settings expose the `ATLAS_BACKUP_TRIGGER_SECRET` secret binding and a staging-only URL targeting `https://atlas-staging-app.onrender.com/internal/staging/backup`. Render's environment-variable inventory also contains the `ATLAS_BACKUP_TRIGGER_SECRET` key. Secret values are intentionally not readable through these inventories, so value equality has not been independently proven.
- A read-only Neon query confirms the latest successful backup record remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc` (103,949 bytes; encrypted read-back verified; created 2026-12-16 21:14:23 UTC). Four earlier attempts at 21:02–21:05 UTC recorded HTTP 404 failures; the later successful record supersedes them for backup-object evidence, but not for scheduled-trigger acceptance.
- Current PR head `0fcbb71915bd381995c8256802492cbbeb61c29b` passed CI run [49975561045](https://github.com/brandedglamory/Atlas/actions/runs/49975561045): ingestion validation, Synapse Android validation, mobile validation and PostgreSQL-backed app integration all passed. PR #56 remains draft and stacked; no production resource was changed.

