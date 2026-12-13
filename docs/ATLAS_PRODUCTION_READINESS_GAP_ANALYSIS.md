# ATLAS production readiness gap analysis

**Current verdict: NOT PRODUCTION READY.**  
**Code branch:** `integration/all-projects-omniss-staging`  
**Production branch:** `main` remains unchanged.  
**Latest non-deploying validation:** [49181863536](https://github.com/brandedglamory/Atlas/actions/runs/49181863536) for project-disposition enforcement; [49181573427](https://github.com/brandedglamory/Atlas/actions/runs/49181573427) for bounded live-source responses.

## Verified engineering progress

- 102 Node tests passed.
- 7 PostgreSQL isolation tests passed.
- 7 Cloudflare public-source API tests passed.
- 2 disposable-PostgreSQL app integration tests passed.
- Mobile dependency/type/API validation passed.
- ATLAS, monitor, J.A.R.V.I.S. and Cloudflare Worker bundles compiled; Wrangler operations were dry-run only.
- Adapter registration submission, account-scoped listing, independent administrator review/rejection, strict source pinning, project disposition gating and transactional audit events are implemented.
- The command console includes a safe-DOM registration review panel. No project can be approved until its registry status is explicitly `candidate_ready_for_staging`.
- Live-source Workers reject redirects, require JSON/GeoJSON content types and cap upstream response bodies at 5 MiB.
- Query-string redaction is enabled and verified on `atlas-api-staging`, `atlas-staging` and `atlas-staging-ingest`.

## Infrastructure state

| Component | Verified state | Release consequence |
|---|---|---|
| GitHub `main` | Unchanged at `816dff7cd85efda0512216edbd578bc24e07d0d7` | No production merge or deployment |
| Integration branch | Contains the tested code and documentation | Candidate only |
| Neon `ATLAS-staging-isolated` | Database `atlas_staging`, migration ledger v5 | Migration 6 is not applied to the parent |
| Migration 6 | Tested on a disposable Neon branch; table/constraints/indexes verified; temporary branch discarded | Needs explicit approval before applying to staging parent |
| Cloudflare Hyperdrive | `atlashyperdrive` points to isolated Neon staging | Existing connection is staging-only |
| Cloudflare staging Workers | API/ingestion workers use schema v5 | New registration API is not deployed there |
| Cloudflare R2 | Not activated; API returned error 10042 requiring dashboard activation | No backup bucket or restore drill |
| Railway `ATLAS-staging` | Empty; service creation blocked by workspace Free-plan resource limit | No full application runtime |
| Production DNS/traffic | Unchanged | No public launch |

## Required release gates

### Owner-provided business and legal details

1. Registered legal entity name (`ATLAS_OPERATOR_NAME`).
2. Registered business address (`ATLAS_OPERATOR_ADDRESS`).
3. Monitored privacy/support email (`ATLAS_PRIVACY_EMAIL`).
4. Appointed Information Officer contact (`ATLAS_INFORMATION_OFFICER`).
5. Independent South African legal review of terms, privacy notice and POPIA obligations. Set `ATLAS_LEGAL_REVIEWED=true` only after that review is actually complete.

These values must not be guessed or filled with placeholder data.

### Staging infrastructure and operations

1. Explicitly approve applying migration 6 to the isolated Neon staging parent; then verify migration ledger v6 and `atlas_worker` table grants.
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

No production database, production credentials, production Worker, production DNS, production traffic or upstream repository was modified. No live upstream service was contacted during CI. The only Cloudflare write performed was enabling query-string redaction on the three staging Workers. The temporary Neon migration-test branch was discarded; the parent staging database remains at migration version 5.
