# ATLAS staging backup trigger

The backup trigger is a private Cloudflare Worker with one permitted entry point: its scheduled handler. The public `fetch` handler always returns 404, `workers_dev` is disabled, and no custom route is configured.

The scheduled handler calls only the exact HTTPS Render staging endpoint `/internal/staging/backup`, sends a bearer secret from a Cloudflare secret binding, rejects redirects, and logs only redacted status metadata. It accepts a result only when the HTTP response is successful and the endpoint body reports both `status: "success"` and `verified: true`; skipped, failed, malformed, or unverified results are treated as failures.

## Current state: enabled; backup recorded; independent freshness verification blocked

Verified 2026-12-21 against Cloudflare, Render, Neon, and GitHub Actions:

- Cloudflare Worker `atlas-staging-backup-trigger` is deployed and enabled with the daily `0 3 * * *` UTC schedule. It targets only the Render staging internal backup endpoint, uses the secret binding, and has query-string redaction and persisted observability enabled.
- Render staging app deployment `dep-dckidk5bedkc73aqofi0` is live on application/runtime commit `1e19b0560863c156266ad355a25da85cb69cb90f` as of 13:17:35 UTC. Later main commits through `25c1da0e346908764e2fa3818715833b301a7b33` modify release workflows, tests, and documentation only; no deployed application source file changed.
- Neon `atlas_staging.backup_runs` records a successful encrypted backup at `2026-12-21T03:01:03.629Z`: `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc`, 488,990 bytes. Its ledger detail records gzip, client-side AES-256-GCM, server-side AES256, and encrypted read-back verification.
- The GitHub backup freshness workflow run [#50810710359](https://github.com/brandedglamory/Atlas/actions/runs/50810710359) failed its fail-closed credential preflight. Missing GitHub `test` environment values are `ATLAS_API_DATABASE_URL`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. `ATLAS_RELEASE_EVIDENCE_DATABASE_URL` is configured. No independent B2 object read-back or `backup.freshness` evidence publication occurred.
- The corresponding Render staging environment variable names are present: `DATABASE_URL`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. Render variables are not automatically inherited by GitHub Actions; the GitHub `test` environment must be populated separately using the mappings below.
- Two old Neon restore branches were inspected: `ATLAS staging restore drill 2026-12-15` is at schema version 6; `atlas-staging-restore-20261216` is at schema version 7. Neither is a valid current-schema restore target for migration version 10. The isolated restore workflow requires a dedicated empty staging/disposable database on the explicitly allowlisted host, a dedicated `atlas_restore_runtime` login, the current schema, and explicit manual `confirm_restore=true`. No restore was run against either old branch or against the live staging database.

### GitHub `test` environment mapping

| GitHub environment key | Source on Render staging |
| --- | --- |
| Secret `ATLAS_API_DATABASE_URL` | `DATABASE_URL` (must use `atlas_api_runtime` on `atlas_staging`) |
| Secret `ATLAS_BACKUP_ENCRYPTION_KEY` | `ATLAS_BACKUP_ENCRYPTION_KEY` |
| Variable `ATLAS_STAGING_B2_ENDPOINT` | `S3_ENDPOINT` |
| Variable `ATLAS_STAGING_B2_BUCKET` | `S3_BUCKET` |
| Variable `ATLAS_STAGING_B2_REGION` | `S3_REGION` |
| Secret `ATLAS_STAGING_B2_ACCESS_KEY_ID` | `S3_ACCESS_KEY_ID` |
| Secret `ATLAS_STAGING_B2_SECRET_ACCESS_KEY` | `S3_SECRET_ACCESS_KEY` |

For the restore drill, also configure GitHub `test` environment secret `ATLAS_RESTORE_DATABASE_URL` and variable `ATLAS_RESTORE_ALLOWED_HOST` from the dedicated disposable restore database configuration. The restore target must be separate from the release-evidence database and must have a database name identifying it as a staging/disposable restore target. The `ATLAS_RELEASE_EVIDENCE_DATABASE_URL` secret is already configured. Never use the Neon owner/migration URL as an API or worker runtime URL, and never paste credential values into chat.

## Automated freshness verification

The main-branch workflow `.github/workflows/atlas-staging-backup-freshness.yml` runs at 03:15 UTC, after the 03:00 UTC Worker trigger. It selects the newest canonical B2 backup object, verifies its server-side encryption and ATLAS metadata, downloads it with a bounded stream, decrypts AES-256-GCM, decompresses within a fixed size limit, validates the snapshot and current migration version, then requires a matching `public.backup_runs` row with `status='success'`, the exact object key, matching encrypted byte count, and a fresh timestamp close to the B2 upload time. Only then does it publish commit-bound `backup.freshness` evidence. It also rejects stale snapshots that have merely been re-uploaded as recent objects. The protected `test` environment must contain `ATLAS_API_DATABASE_URL` for the `atlas_api_runtime` login on `atlas_staging`, the B2 credentials/variables, the encryption key, and the release-evidence URL. Both PostgreSQL URLs are pinned to the active staging Neon endpoint `ep-hidden-cloud-b6opc1lj.c-2.sa-east-1.aws.neon.tech`; the verifier rejects a different host before database or B2 access. A preflight fails the workflow without B2 or database access when any required configuration is missing; no evidence is published on failure. The workflow also runs on relevant main-branch changes so missing configuration is surfaced immediately instead of waiting for the daily schedule.

The verifier does not perform a restore. The independent restore drill remains a separate release gate.

Do not mark backup automation complete until a new successful row appears in `public.backup_runs`, the matching object is verified by encrypted read-back, and the restore drill succeeds against a dedicated disposable staging database. Keep production isolated.


## Verified restore target and current execution gate — 2026-12-21

The dedicated empty target is database `atlas_staging_restore_20261219` on branch `br-steep-violet-b6p67jlq`. It is schema version 10. All restorable tables are empty; `release_gate_definitions` contains the expected 18-row static manifest. Do not confuse this database with the separate `atlas_staging` database on the same branch, which is a populated clone.

Use login role `atlas_restore_runtime` in the connection string. It has SET-only membership to NOLOGIN capability `atlas_restore_runner`; the capability has SELECT/INSERT on restorable tables and required sequence privileges, without UPDATE/DELETE. The direct Neon endpoint host is `ep-odd-breeze-b6u0njc7.c-2.sa-east-1.aws.neon.tech`; the allowed-host setting must exactly match the hostname in the connection URI. The endpoint's pooler is disabled, so use the direct read-write host rather than a pooled hostname.

Restore lock behavior was verified in a rollback-only transaction. The least-privilege role cannot acquire ACCESS EXCLUSIVE locks because that requires UPDATE privileges. Main now uses a transaction advisory lock keyed by the ATLAS restore namespace and current database, ROW EXCLUSIVE locks for tables it inserts into, and ACCESS SHARE locks for the static manifest and migration ledger. This serializes restore jobs without broadening table grants.

The Render `atlas-staging-app` environment has **not** been updated to this target. The environment update was rejected because the service belongs to Render workspace `Branded's workspace` (`tea-dcc98qt9fdbs73f6lh1g`); obtain user confirmation before retrying. No environment values were changed, and no restore was run.

The GitHub `test` environment must separately contain `ATLAS_RESTORE_DATABASE_URL`, `ATLAS_RESTORE_ALLOWED_HOST`, `ATLAS_BACKUP_ENCRYPTION_KEY`, `ATLAS_STAGING_B2_ENDPOINT`, `ATLAS_STAGING_B2_BUCKET`, `ATLAS_STAGING_B2_REGION`, `ATLAS_STAGING_B2_ACCESS_KEY_ID`, `ATLAS_STAGING_B2_SECRET_ACCESS_KEY`, and `ATLAS_RELEASE_EVIDENCE_DATABASE_URL`. The workflow is manual and must not be dispatched until an authorized operator confirms the exact verified backup object key and explicitly sets `confirm_restore=true`.
