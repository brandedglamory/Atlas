# ATLAS — Global Intelligence & Systems Command Platform

This branch combines the ATLAS source recovered read-only from Railway with review-only hardening and test changes. It is **not** the source currently running in production and is not approved for deployment.

## Runtime and reproducible install

- Runtime: Bun 1.4.4
- Entry point: `src/index.ts`
- Database driver: `postgres`
- Dependency lock: `bun.lock`
- Install: `bun install --frozen-lockfile`
- Start: `bun run start`
- Tests: `npm test` (Node.js 22); Cloudflare edge tests: `bun test cloudflare/worker.test.mjs`
- CI compiles the application, monitoring worker and Cloudflare gateway with Bun 1.4.4; runs 48 Node tests and 9 Cloudflare Bun tests; and starts the app/worker against disposable PostgreSQL 16 with local USGS/EONET fixtures and an email stub.

## Application configuration

Required for a live application:
- `DATABASE_URL`: PostgreSQL connection string; production connections require TLS.
- `RESEND_API_KEY`: Resend API credential used for verification email.
- `ATLAS_FROM_EMAIL`: verified sender identity configured in Resend.
- `ATLAS_PUBLIC_URL`: public HTTPS origin used to build verification links.
- `ATLAS_BOOTSTRAP_SECRET`: one-time secret used to create the first administrator account.

Optional:
- `OLLAMA_BASE_URL` and `OLLAMA_MODEL` for the optional local model integration.
- `ATLAS_CUSTOM_DOMAIN` for a verified custom hostname.
- `RAILWAY_REPLICA_REGION` is supplied by Railway.

`ATLAS_TEST_MODE=true` is reserved for isolated integration tests. It disables PostgreSQL TLS only for the disposable local test database and permits local fixture URLs. Never set it in production.

## Database migrations

The application uses an advisory-lock-protected, transactional migration runner. Migration versions 1–6 cover the baseline schema, monitoring telemetry, email verification, retention indexes, agent-job leases, and governed integration registrations. The runner records applied versions in `schema_migrations`.\n\nFor isolated staging, apply schema changes through the manual GitHub Actions migration workflow using the dedicated `atlas_owner` migration credential. The application runtime must use the restricted `atlas_worker` credential with `ATLAS_RUN_MIGRATIONS=false`; startup then verifies that the migration ledger is current and fails closed if it is not. The migration workflow grants only the table/sequence DML privileges required by the application and sets matching default privileges for future objects. Never give the runtime role schema CREATE or migration-owner credentials.

The integration workflow verifies a clean PostgreSQL 16 installation and checks the recorded migration versions. Do not connect this branch to a production database until a separate staging environment, restorable backup, migration review, and deployment plan are approved.

## Monitoring worker

`workers/atlas-monitor-worker.ts` validates USGS GeoJSON and NASA EONET responses before writing intelligence records. It records provider checks and distinguishes an empty valid feed from unavailable, malformed, or rejected responses. User-configured HTTPS endpoint checks use DNS-pinned connections, strict address filtering, hostname TLS verification, no redirects, and a response-size limit.

The CI integration job runs the worker against local deterministic fixtures and a disposable database. It verifies both successful ingestion and degraded reporting after an HTTP 503. These fixtures are test-only and are not production intelligence.

## J.A.R.V.I.S. command interface

The J.A.R.V.I.S. Railway Function source is version-controlled in `jarvis/index.ts` and built in CI. It provides Internet Archive catalogue and Wayback lookups, live ATLAS evidence retrieval, optional OpenRouter reasoning, and an authenticated gateway to ATLAS APIs. Provider-controlled feed data is inserted with DOM `textContent`, browser write requests reject supplied cross-origin origins, proxy request bodies are bounded, and the AI endpoint applies a per-operator in-memory request limit. The limiter is a best-effort single-process control, not a substitute for provider-side spending limits or shared distributed throttling.

The production Railway Function has not been updated by this repository change. Compare the GitHub candidate with the deployed source and validate it in isolated staging before switching the service to repository-managed builds.

## Unified integrations and project command

The authenticated ATLAS command console includes a searchable integration registry view backed by `GET /api/integrations`. It displays pinned source metadata and reviewed dispositions for the 27 catalogue projects plus the separately tracked Vantage Sentinel component. It does not execute or deploy upstream projects.

- Review matrix: [docs/ATLAS_UNIFIED_INTEGRATION_REVIEW_MATRIX.md](docs/ATLAS_UNIFIED_INTEGRATION_REVIEW_MATRIX.md)
- Service adapter contract: [docs/ATLAS_SERVICE_ADAPTER_CONTRACT.md](docs/ATLAS_SERVICE_ADAPTER_CONTRACT.md)
- Validation evidence: [docs/ATLAS_INTEGRATION_VALIDATION_REPORT_2026-12-13.md](docs/ATLAS_INTEGRATION_VALIDATION_REPORT_2026-12-13.md)
- Remediation tracker: [ATLAS issues #43–#51](https://github.com/brandedglamory/Atlas/issues)

All upstream project execution, public exposure and automatic deployment remain disabled. Static review dispositions are not production approvals.

## Security and release gates

The review branch includes streamed JSON body limits, email verification, session gating, bounded retention, safer HTML rendering, HTTP(S)-only external links, and security response headers. Static and integration tests do not replace browser security testing, a production-equivalent Railway build, live backup/restore validation, external provider verification, or South African legal/POPIA review.

The launch-readiness endpoint deliberately keeps incomplete controls blocked. Do not set readiness flags merely to clear the dashboard.

## Production safety

- No production deployment, merge, database migration, DNS change, Cloudflare resource creation, or traffic switch has been performed by this review.
- Railway's current inline Bun Function image and start-command packaging still need to be reproduced in isolated staging.
- The current staged Railway source patch is not approved to commit; inspect and replace it only after a verified release artifact exists.
- Do not commit API keys, passwords, tokens, production database URLs, or backup credentials.

## Native mobile companion

A React Native / Expo client is being introduced under `apps/mobile`. The first release foundation is read-only and consumes live public ATLAS endpoints for system health, USGS earthquakes, news, NASA EONET events and the persisted knowledge graph. It uses strict TypeScript, React Navigation, safe-area handling, virtualized lists and explicit source-unavailable states. See [apps/mobile/README.md](apps/mobile/README.md).

Native sign-in is intentionally gated: the existing API uses Secure, HttpOnly browser cookies. A reviewed native session exchange with revocation, rotation and auditability is required before exposing authenticated analyst workflows in the mobile app.


### Governed project integration workflow

The authenticated project registry is read-only. Analysts can submit pinned, read-only adapter candidates through `POST /api/integrations/registrations`; each candidate is isolated to its submitter until an administrator reviews it. Administrators can inspect the review queue through `GET /api/integrations/registrations` and approve or reject a submission. A different administrator must approve or reject the original submitter's candidate. Approval is metadata-only and does not enable execution, deployment or production access. The lifecycle and migration are documented in [the adapter implementation note](docs/ATLAS_ADAPTER_CONTRACT_IMPLEMENTATION.md).


### Staging release gates

Current verified staging blockers and next actions are tracked in [issue #52](https://github.com/brandedglamory/Atlas/issues/52). Railway `ATLAS-staging` has no application service and the Free-plan resource limit prevented provisioning. The isolated Neon database remains at migration version 5; migration 6 has only been tested on a disposable branch. Cloudflare staging Workers remain on schema version 5. Query-string redaction has been enabled on all three staging Workers. No production resources were changed.


The command console also provides a governed adapter registration panel: analyst/admin candidate submission, account-scoped registration lists, and administrator approval/rejection controls. The interface is backed by the authenticated registration API and the same independent-review rule; approval remains metadata-only. Latest non-deploying validation: [run 49180826113](https://github.com/brandedglamory/Atlas/actions/runs/49180826113) — Node 102/102, DB isolation 7/7, app integration 2/2.


The administrator launch-readiness endpoint now reports the real remaining gates, including staging migration 6, an isolated full application runtime, deployment of the governed registration workflow, live-provider smoke tests, legal/operator details and a backup restore drill. It remains deliberately **not production ready** until these checks are completed. Latest verification: [run 49181167825](https://github.com/brandedglamory/Atlas/actions/runs/49181167825) passed Node 102/102, DB isolation 7/7 and app integration 2/2.


Live-source API and ingestion requests now reject redirects, enforce JSON/GeoJSON content types and cap responses at 5 MiB. Tests passed in [run 49181573427](https://github.com/brandedglamory/Atlas/actions/runs/49181573427): Node 102/102, Cloudflare API 7/7, DB isolation 7/7 and app integration 2/2. R2 still requires account-level activation in the Cloudflare Dashboard before backups can be configured.


Adapter approval is additionally gated by the source-review disposition in the project registry. Quarantined and blocked projects cannot submit; conditional candidates can submit but cannot be approved until explicitly marked `candidate_ready_for_staging`. This keeps the OMNIS proposal blocked while its security gates remain open.


Latest project-disposition validation: [run 49181863536](https://github.com/brandedglamory/Atlas/actions/runs/49181863536) passed Node 102/102, Cloudflare API 7/7, DB isolation 7/7 and app integration 2/2. The tests confirm quarantined projects cannot submit and pending-security projects cannot be approved. No project is currently marked ready for staging execution.


Full release blockers, verified infrastructure state and owner actions are recorded in [ATLAS production readiness gap analysis](docs/ATLAS_PRODUCTION_READINESS_GAP_ANALYSIS.md). The current verdict is not production ready; no production deployment has been performed.
