# ATLAS source import and staging status

Assessment date: 2026-12-14  
Branch: `atlas/source-import-staging`  
Decision: **integration candidate validated in CI; runtime staging deployment blocked by Railway resource quota**

## Source repositories and import

The source repositories were accessed read-only and pinned to these snapshots:

- `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be` — canonical catalogue and current source.
- `Leonydis137/all-projects@a240464814c948ef19602cf78ea6f049b184e354` — historical reference and Vantage Sentinel source.

The ATLAS import workflow archived 28 projects/components into `vendor/upstream/`:

- 5,052 files copied.
- 33 files excluded by the import denylist.
- 4 additional files excluded by secret-pattern screening.
- 0 missing source directories.

Reviewed candidates are under `vendor/upstream/projects/`. Blocked, quarantined, production-sensitive, research-only, and incomplete projects are under `vendor/upstream/quarantine/`. Each archive has a provenance record. The registry now exposes the archive path, pinned source commit, import counts, and disabled execution/deployment flags.

The import is a source archive only. The workflow does not install dependencies, execute upstream code, run upstream build scripts, import credentials, or deploy projects. Secret-pattern screening is a precaution, not a substitute for a full independent secret and security audit.

## Unified ATLAS integration layer

The staging branch contains:

- The 27-project catalogue plus Vantage Sentinel.
- Authenticated `GET /api/integrations` registry API and command-console panel.
- A fail-closed, read-only adapter contract pinned to the source snapshots.
- Account-scoped adapter registration, independent administrator review, audit events, and migration 6.
- Candidate dispositions that prevent blocked/quarantined projects from being submitted or approved.
- Project review notes, security gates, and remediation documentation.

Adapter approval is metadata-only. It does not start services, expose applications, enable write/execute capabilities, or grant production access.

## Database migration evidence — corrected staging state

Migration 6, `governed_integration_registrations`, was tested on a **disposable Neon staging branch**. The temporary branch was discarded after verifying the table, foreign keys, constraints, indexes, and restricted-role behavior.

**The isolated Neon staging parent remains at migration version 5. Migration 6 has NOT been applied to the parent.** The earlier wording in this document that described the parent as version 6 was incorrect and is superseded by this explicit state.

The staging Hyperdrive configuration `atlashyperdrive` points to the isolated Neon staging database. The staging API and ingestion Workers currently enforce schema version 5. Applying migration 6 to the parent and updating those Workers remain gated actions; no migration or Worker deployment is authorized by this report.

No production database was connected to or modified.

## CI verification

Latest GitHub Actions run [49184539843](https://github.com/brandedglamory/Atlas/actions/runs/49184539843) completed successfully on commit `8ef17bf3ed48be82c42023e33e5f445ec39217a0`:

- Node deterministic tests: 102 passed, 0 failed.
- Cloudflare staging/public-source and ingestion validation: 7 passed, 0 failed.
- Application integration against disposable PostgreSQL 16 and a local email stub: 2 passed, 0 failed.
- Mobile dependency compatibility, TypeScript check, and staging API contract tests passed.
- ATLAS app, monitor worker, J.A.R.V.I.S., and Cloudflare Worker bundles compiled without deployment; Wrangler checks were dry-run only.

These tests validate ATLAS and its adapter workflow. They do not validate every imported upstream project, live provider delivery, or production-equivalent runtime behavior.

## Railway staging blocker

The Railway `ATLAS-staging` project currently has an empty staging environment. A staging service could not be provisioned because Railway returned: `Free plan resource provision limit exceeded. Please upgrade to provision more resources!`

No deployment was triggered. No production Railway service, production variable, domain, traffic route, or database was changed.

## Remaining release gates

1. Explicitly approve applying migration 6 to the isolated Neon staging parent; verify ledger version 6 and `atlas_worker` grants afterward.
2. Update the Cloudflare API and ingestion Workers to the reviewed staging source/schema and verify their health endpoints.
3. Provision sufficient Railway staging capacity and reproduce the exact ATLAS build, start command, health checks, variables, and rollback path.
4. Enable Cloudflare R2 in the dashboard, create a staging backup bucket, and complete a real backup/restore drill.
5. Complete live Resend verification with an authorized API key, verified sender, and staging public URL.
6. Run live-provider smoke tests and staging security tests, including tenant isolation, audit, SSRF/DNS pinning, request-size, timeout, redirect, rate-limit, and failure-recovery checks.
7. Run builds and contract tests for each imported application only after its security review; do not execute quarantined code.
8. Review the four files withheld by secret-pattern screening and complete a full secret scan before considering any restoration.
9. Complete independent security review, domain/TLS checks, South African legal/POPIA review, and owner/operator/contact details.
10. Keep production blocked until all gates pass and the owner explicitly approves a separate release.

**Current release verdict: not production ready.** Production `main` remains unchanged. The integration and source archive remain isolated on `atlas/source-import-staging`.
