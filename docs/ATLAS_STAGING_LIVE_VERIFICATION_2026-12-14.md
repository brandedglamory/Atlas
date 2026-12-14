# ATLAS staging live verification — 2026-12-14

## Scope

Read-only verification of the connected Cloudflare account, Railway environments and GitHub Actions validation, followed by two source-control-only corrections to staging deployment safeguards. This is operational evidence, not a production readiness declaration.

## Cloudflare Worker inventory

The account lists the following deployed Worker scripts:

| Worker | Latest deployed version | workers.dev subdomain |
|---|---:|---|
| `atlas-api-staging` | 5 | enabled |
| `atlas-staging-ingest` | 2 | enabled |
| `atlas-staging` | 4 | enabled |

The three Worker script settings report query-string redaction enabled, observability enabled, and `ATLAS_ENV=staging`.

Bindings verified by name/type only:

- `atlas-api-staging`: Hyperdrive binding `HYPERDRIVE` to `66f7687aaa804ebe9b9b4bbe8a7edd7c`.
- `atlas-staging-ingest`: `ATLAS_INGEST_TOKEN` secret binding and the same Hyperdrive binding.
- `atlas-staging`: `ATLAS_STAGING_CHECK_TOKEN` secret binding and the same Hyperdrive binding.

Secret values were not read or exposed.

## Hyperdrive

The `atlashyperdrive` configuration points to the isolated Neon database `atlas_staging`, using database role `atlas_worker`. The connection target is in the staging environment. The configuration has caching disabled.

## Railway environment separation

The dedicated `ATLAS-staging` Railway project has one `staging` environment and currently has zero services, volumes or buckets. No staged changes are pending in that project. The prior staging release issue records that service creation was blocked by the workspace Free-plan resource limit.

The separate Railway `ATLAS` project contains a `production` environment with live services and a live PostgreSQL volume. A pre-existing production patch was found in state `STAGED`, created 2026-12-10 and last updated 2026-12-11, with four pending changes on `atlas-command-centre`. The staged changes switch its source from a Docker image to repository `brandedglamory/Atlas` branch `main` and change its start command. This patch was already present before this verification. It was not created, accepted, modified or deployed by this work. Do not accept or apply it without a separate review and explicit production release approval.

## CI evidence

GitHub Actions pull-request run [49245377651](https://github.com/brandedglamory/Atlas/actions/runs/49245377651) completed with conclusion `success`. All four jobs passed:

- `ingestion-validation`
- `mobile-validation`
- `synapse-android-validation` (includes Synapse OS unit tests and debug APK assembly)
- `app-integration` (disposable PostgreSQL and local email stub)

This run validated the evidence commit immediately before the two follow-up workflow corrections below. No CI run/status was available for the latest correction commit at the time this document was updated. Passing CI validates the tested source and build paths; it does not prove the deployed Workers are running the tested schema-6 bundles or establish end-to-end production readiness.

## Staging deployment workflow corrections

Two source-control-only corrections were made on the isolated branch `atlas/r2-activation-evidence-2026-12-14`:

1. `.github/workflows/atlas-live-source-smoke.yml` now requires `schemaVersion == 6`, matching the isolated staging database migration 6 and the API Worker source's `LATEST_MIGRATION_VERSION` guard. The previous schema-5 assertion would have rejected a valid schema-6 deployment.
2. `.github/workflows/atlas-staging-ingest-deploy.yml` now checks that unauthenticated `POST /run` returns HTTP 401 after deployment, in addition to verifying that `GET /run` returns HTTP 405. The Worker unit test already covered the missing-bearer-token case; the deployment smoke check now verifies it against the deployed endpoint too.

Commits: [019d35d](https://github.com/brandedglamory/Atlas/commit/019d35d360e4b045b78bb55285b0e80f7896782e) and [f2592f7](https://github.com/brandedglamory/Atlas/commit/f2592f7c2f1fd4405e34ca717989bd8609a17d43).

These are workflow-source changes only. Neither deployment workflow was dispatched, and no Worker was deployed. The latest commit has no reported CI run/status yet.

## Outstanding deployment and service gates

- The live Worker inventory still shows API version 5 and ingestion version 2. The staging release issue records that these deployed bundles still require schema version 5 while the isolated staging database has migration 6. The tested schema-6 bundles have not been deployed by this verification.
- Cloudflare R2 bucket inventory remains unavailable: HTTP 403, Cloudflare error 10042, message `Please enable R2 through the Cloudflare Dashboard.`
- No R2 bucket could be listed or created; no object-storage binding or credential was configured.
- The staging connectivity, API and ingestion health endpoints were not independently verified from this session. CI bundle checks are not a substitute for deployed endpoint smoke tests.
- Backup/restore drill, end-to-end sign-in and tenant-isolation tests, live-provider smoke tests, and security/privacy/legal review remain open.

## Change and release safety

- Cloudflare, Railway and database checks described above were read-only.
- GitHub changes were limited to workflow source and documentation on the isolated evidence branch.
- No Worker was uploaded, deployed, or rolled back.
- No secret value was read, changed, or created.
- No database migration or grant was changed.
- No Railway staged patch was accepted or modified.
- No production resource, DNS record, route, or traffic split was changed.
- Keep production release blocked until the outstanding gates are independently closed and approved.

## Evidence references

- Cloudflare account API: Worker scripts, script settings, Hyperdrive configurations, Worker version lists, deployment histories, and workers.dev subdomain status, checked 2026-12-14.
- GitHub Actions run [49245377651](https://github.com/brandedglamory/Atlas/actions/runs/49245377651), completed successfully before the two follow-up workflow corrections.
- Railway read-only inventory of the isolated `ATLAS-staging` project and the separate `ATLAS` production environment, checked 2026-12-14.
- ATLAS staging release issue [#52](https://github.com/brandedglamory/Atlas/issues/52), including the recorded Neon migration-6 and runtime provisioning evidence.
- R2 activation evidence PR [#55](https://github.com/brandedglamory/Atlas/pull/55).
