# ATLAS — Global Intelligence & Systems Command Platform

This branch combines the ATLAS source recovered read-only from Railway with review-only hardening and test changes. It is **not** the source currently running in production and is not approved for deployment.

A separate **pre-production staging stack** is deployed across Cloudflare Workers, an isolated Neon PostgreSQL database, and a Render staging application. It is not production and must not be used for operational reliance.

- **Staging API/dashboard:** https://atlas-api-staging.brandedglamory-atlas.workers.dev/
- **Render staging application:** https://atlas-staging-app.onrender.com
- **API health:** https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/health
- **Ingestion status:** https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/system/ingestion
- **Knowledge graph:** https://atlas-api-staging.brandedglamory-atlas.workers.dev/api/knowledge/graph
- **Ingestion Worker health:** https://atlas-staging-ingest.brandedglamory-atlas.workers.dev/healthz
- **Isolation Worker health:** https://atlas-staging.brandedglamory-atlas.workers.dev/healthz
- **Authenticated database-isolation evidence:** [successful GitHub Actions run](https://github.com/brandedglamory/Atlas/actions/runs/49604769539)

The Cloudflare Workers and Render application are isolated staging deployments, separate from the recovered Railway production application. No production Railway service, production database, production credential, or DNS cutover was changed.

## Runtime and reproducible install

- Runtime: Bun 1.4.4
- Entry point: `src/index.ts`
- Database driver: `postgres`
- Dependency lock: `bun.lock`
- Install: `bun install --frozen-lockfile`
- Start: `bun run start`
- Tests: `npm test` (Node.js 22); Cloudflare edge tests: `bun test cloudflare/worker.test.mjs`
- CI compiles the application, monitoring worker and Cloudflare gateway with Bun 1.4.4; runs the repository's Node and Cloudflare worker test suites; and exercises application/worker database behavior against disposable PostgreSQL 16 with local USGS/EONET fixtures and an email stub. Treat the GitHub Actions run for the exact commit as the source of truth for pass/fail status and test counts.

## Application configuration

Required for a live application:
- `DATABASE_URL`: PostgreSQL connection string; production connections require TLS.
- `RESEND_API_KEY`: Resend API credential used for verification email.
- `ATLAS_FROM_EMAIL`: verified sender identity configured in Resend.
- `ATLAS_PUBLIC_URL`: public HTTPS origin used to build verification links.
- `ATLAS_BOOTSTRAP_SECRET`: one-time secret used to create the first administrator account.

Optional:
- `OLLAMA_BASE_URL` and `OLLAMA_MODEL` for the optional local model integration.
- `ATLAS_TRUSTED_PROXY_DEPTH` and `ATLAS_TRUST_CF_CONNECTING_IP` only when the deployment's trusted proxy chain and origin restrictions have been verified; defaults use the direct socket peer.
- `ATLAS_CUSTOM_DOMAIN` for a verified custom hostname.
- `RAILWAY_REPLICA_REGION` is supplied by Railway.

`ATLAS_TEST_MODE=true` is reserved for isolated integration tests. It disables PostgreSQL TLS only for the disposable local test database and permits local fixture URLs. Never set it in production.

## Database migrations

The application uses an advisory-lock-protected, transactional migration runner. Migration versions 1–5 cover the baseline schema, monitoring telemetry, email verification, retention indexes, and agent-job leases; version 6 adds governed integration registrations; version 7 enables tenant row-level security; version 8 adds fair monitor/watchlist scheduling; and version 9 adds durable tenant-scoped agent jobs, leases, retries, and audit attribution, and version 10 adds the append-only, CI-backed release-gate evidence ledger. The runner records applied versions in `schema_migrations` and the current source migration head is version 10.

For isolated staging, apply schema changes through the manual GitHub Actions migration workflow using the dedicated `atlas_owner` migration credential. The Render application uses the dedicated `atlas_api_runtime` login as `DATABASE_URL` with `ATLAS_RUN_MIGRATIONS=false`; it is `NOINHERIT`, non-superuser, non-CREATEDB, non-CREATEROLE and non-BYPASSRLS, with explicit table/sequence privileges audited by `scripts/migrate-staging.mjs` and RLS on tenant-owned tables. The separate Cloudflare API Worker uses the read-only `atlas_worker` login and assumes `atlas_api_reader` with SET-only membership; it is not the Render application's database identity. Startup verifies that the migration ledger is current and fails closed if it is not. Never give either runtime identity schema CREATE or migration-owner credentials.

The integration workflow verifies a clean PostgreSQL 16 installation and checks the recorded migration versions. On 21 December 2026, migration 10 (`ci_backed_release_gate_evidence`) was applied transactionally to the isolated Neon staging parent and verified at schema version 10 with all 18 version-1 gate definitions. The append-only evidence table remains empty. The staging release-evidence LOGIN, NOLOGIN writer capability and dedicated NOLOGIN function-owner role are provisioned and verified. The SECURITY DEFINER function is owned by that isolated role; the runtime has no direct table/function grants and the writer capability has EXECUTE only. CI publication still awaits the protected `test` environment secret `ATLAS_RELEASE_EVIDENCE_DATABASE_URL`. The disposable restore branch is also at schema version 10, and its restore-role ACL plus SET-only runtime handshake are now verified; the independent restore drill still awaits a fresh encrypted backup. Do not infer staging readiness from source or CI success. Do not connect this branch to production until CI evidence publication, an independently restorable staging backup, migration review, and deployment plan are approved.

## Governed imported-project registry

ATLAS includes a pinned, authenticated metadata registry for 27 imported projects and the additional Vantage Sentinel component. The registry records source repositories/commit snapshots, review dispositions and policy flags. Source repositories are treated as read-only. All imported projects remain disabled and quarantined or conditional: execution, public exposure, production access and secret import are not enabled.

The registry is available through `GET /api/integrations` for authenticated users. Analysts and administrators can submit read-only adapter registration metadata through `POST /api/integrations/registrations`; administrators can independently review or reject submissions through the corresponding `/approve` and `/reject` routes. Submissions are tenant-scoped and audited. Approval is possible only after the project reaches the explicit staging-ready disposition and all evidence gates pass. Registration approval is metadata review only; it does not enable execution, deployment, public exposure or production access.

**Important:** the registry is metadata and review evidence, not proof that every upstream project source has been copied into this repository or is buildable. Upstream project code must remain quarantined and undergo source, licence, secret, privacy, dependency and execution-boundary review before any adapter or runtime integration is approved.
 
## Monitoring worker

`workers/atlas-monitor-worker.ts` validates live USGS GeoJSON, NASA EONET, and GDACS disaster-feed responses before writing intelligence records. It records provider checks and distinguishes an empty valid feed from unavailable, malformed, or rejected responses. User-configured HTTPS endpoint checks use DNS-pinned connections, strict address filtering, hostname TLS verification, no redirects, and a response-size limit.

The CI integration job runs the worker against local deterministic fixtures and a disposable database. It verifies both successful ingestion and degraded reporting after an HTTP 503. These fixtures are test-only and are not production intelligence.

## J.A.R.V.I.S. command interface

The J.A.R.V.I.S. Railway Function source is version-controlled in `jarvis/index.ts` and built in CI. It provides Internet Archive catalogue and Wayback lookups, live ATLAS evidence retrieval, optional OpenRouter reasoning, and an authenticated gateway to ATLAS APIs. Provider-controlled feed data is inserted with DOM `textContent`, browser write requests reject supplied cross-origin origins, proxy request bodies are bounded, and the AI endpoint applies a per-operator in-memory request limit. The limiter is a best-effort single-process control, not a substitute for provider-side spending limits or shared distributed throttling.

The production Railway Function has not been updated by this repository change. Compare the GitHub candidate with the deployed source and validate it in isolated staging before switching the service to repository-managed builds.

## Security and release gates

The review branch includes streamed JSON body limits, email verification, session gating, bounded retention, safer HTML rendering, HTTP(S)-only external links, and security response headers. Static and integration tests do not replace browser security testing, a production-equivalent Railway build, live backup/restore validation, external provider verification, or South African legal/POPIA review.

The launch-readiness endpoint deliberately keeps incomplete controls blocked. Do not set readiness flags merely to clear the dashboard.

## Production safety

- Isolated staging Cloudflare Workers, Hyperdrive bindings, Neon PostgreSQL and the Render staging application have been deployed and verified.
- No production deployment, production database migration, DNS change, production credential change, or traffic switch has been performed.
- Railway's current inline Bun Function image and start-command packaging still need to be reproduced in isolated staging.
- The current staged Railway source patch is not approved to commit; inspect and replace it only after a verified release artifact exists.
- Do not commit API keys, passwords, tokens, production database URLs, or backup credentials.

## Native mobile companion

A React Native / Expo client is being introduced under `apps/mobile`. The first release foundation is read-only and consumes live public ATLAS endpoints for system health, USGS earthquakes, news, NASA EONET events and the persisted knowledge graph. It uses strict TypeScript, React Navigation, safe-area handling, virtualized lists and explicit source-unavailable states. See [apps/mobile/README.md](apps/mobile/README.md).

Native sign-in is intentionally gated: the existing API uses Secure, HttpOnly browser cookies. A reviewed native session exchange with revocation, rotation and auditability is required before exposing authenticated analyst workflows in the mobile app.
