# ATLAS production readiness gap analysis

**Current verdict: NOT PRODUCTION READY.**  
**Current integration candidate:** `atlas/source-import-staging` (PR #54)  
**Production branch:** `main` remains unchanged at `816dff7cd85efda0512216edbd578bc24e07d0d7`.  
**Latest non-deploying validation:** [49185318143](https://github.com/brandedglamory/Atlas/actions/runs/49185318143) passed on PR head `8f5e92c9fc45a69bdbe200a00f04ab091b04b1eb`.

## Verified engineering progress

- 102 Node tests passed.
- 7 Cloudflare public-source and ingestion validation tests passed.
- 2 disposable-PostgreSQL app integration tests passed.
- Mobile dependency/type/API validation passed.
- ATLAS, monitor, J.A.R.V.I.S. and Cloudflare Worker bundles compiled; Wrangler operations were dry-run only.
- Adapter registration submission, account-scoped listing, independent administrator review/rejection, strict source pinning, project disposition gating and transactional audit events are implemented.
- The command console includes a safe-DOM registration review panel. No project can be approved until its registry status is explicitly `candidate_ready_for_staging`.
- Live-source Workers reject redirects, require JSON/GeoJSON content types and cap upstream response bodies at 5 MiB.
- Query-string redaction was previously enabled and read back as true for `atlas-api-staging`, `atlas-staging` and `atlas-staging-ingest`.
- 28 upstream project/component snapshots are archived inertly with provenance. This is not evidence that their applications are buildable, secure, or approved for execution.

## Infrastructure state

| Component | Verified state | Release consequence |
|---|---|---|
| GitHub `main` | Unchanged at `816dff7cd85efda0512216edbd578bc24e07d0d7` | No production merge or deployment |
| Integration candidate | PR #54, `atlas/source-import-staging`; latest CI passed | Candidate only |
| Neon `ATLAS-staging-isolated` | Live read-only query shows migration ledger versions 1–6 | Parent database migration 6 is applied |
| Migration 6 | `integration_registrations` and indexes present; `atlas_worker` has table DML but no public-schema CREATE | Database migration gate passed; runtime integration still unverified |
| Cloudflare Hyperdrive | `atlashyperdrive` points to isolated Neon staging | Existing connection is staging-only |
| Cloudflare staging Workers | Last recorded schema requirement is v5; deployed source/health still needs verification against migration 6 | Registration workflow not yet proven end to end |
| Cloudflare R2 | Bucket-list API returns error 10042; Dashboard activation required | No backup bucket or restore drill |
| Railway `ATLAS-staging` | One staging environment, zero services/volumes/buckets; prior service creation hit Free-plan resource quota | No full application runtime |
| Production DNS/traffic | Unchanged | No public launch |

The Neon migration facts above were checked read-only on 2026-12-14 against branch `br-fancy-lake-b6www71k`, database `atlas_staging`. The ledger records migration 6, `governed_integration_registrations`, at `2026-12-14T00:18:18.576Z`. A role query confirmed `atlas_worker` is not superuser, cannot create databases or roles, cannot CREATE in `public`, and has SELECT/INSERT/UPDATE/DELETE on `public.integration_registrations`. Earlier documentation claiming the parent was at v5 is stale and superseded by this live query.

## Required release gates

### Owner-provided business and legal details

1. Registered legal entity name (`ATLAS_OPERATOR_NAME`).
2. Registered business address (`ATLAS_OPERATOR_ADDRESS`).
3. Monitored privacy/support email (`ATLAS_PRIVACY_EMAIL`).
4. Appointed Information Officer contact (`ATLAS_INFORMATION_OFFICER`).
5. Independent South African legal review of terms, privacy notice and POPIA obligations. Set `ATLAS_LEGAL_REVIEWED=true` only after that review is actually complete.

These values must not be guessed or filled with placeholder data.

### Staging infrastructure and operations

1. Reconcile application and Cloudflare staging Worker versions with the now-applied migration 6; verify health, schema checks and restricted-role behavior.
2. Provision a complete isolated app runtime. Railway is currently blocked by the Free-plan resource limit. An alternative hosting workspace must be selected before provisioning elsewhere.
3. Update and health-check the Cloudflare API/ingestion Workers against the reviewed staging source and schema.
4. Enable R2 in the Cloudflare Dashboard, create a staging bucket, configure least-privilege access and retention, and verify real backup writes.
5. Run a real restore drill and record the result.
6. Configure a verified Resend sender and test email verification end to end.
7. Run live-provider smoke tests against USGS, NASA EONET, Open-Meteo and GDELT. CI fixtures are not live-provider evidence.
8. Exercise SSRF/DNS pinning, request-size, chunked-body, timeout, redirect, cross-tenant denial, audit, rate-limit and failure-recovery tests in staging.
9. Complete a production release review and separate approval before merging to `main`, changing production bindings or switching traffic.

### Project-level integration gates

- Quarantined, blocked, research-only and unreviewed projects cannot submit adapter candidates.
- Conditional candidates may submit proposals but cannot be approved while security, API-contract, content-rights or build gates remain open.
- A project must be explicitly marked `candidate_ready_for_staging` after its own deeper source review before an independent administrator can approve a read-only staging adapter.
- No upstream code execution, automatic deployment, production access or secret import is enabled.

## Safety record

No production database, production credentials, production Worker, production DNS, production traffic or upstream repository was modified. CI used disposable PostgreSQL and local email stubs; it did not establish live provider delivery or production runtime behavior. The current Neon staging parent is at migration 6; no production database was touched. R2 remains unactivated, Railway staging remains empty, and the integration candidate remains isolated. No production release is authorized by this analysis.
