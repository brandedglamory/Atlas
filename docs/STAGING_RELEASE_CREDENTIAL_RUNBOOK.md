# ATLAS staging release credential runbook

Status: operator configuration required. This document contains names and validation requirements only; never put credential values in source control, issues, logs, artifacts, or chat.

All entries below belong to the GitHub Actions environment named `test` in `brandedglamory/Atlas`. Configure them in **Settings → Environments → test**. Environment secrets and variables are separate namespaces.

## Required GitHub environment secrets

| Name | Purpose | Required value constraints |
|---|---|---|
| `ATLAS_API_DATABASE_URL` | Staging API database access for backup ledger verification and tenant-isolation/acceptance workflows | PostgreSQL URL to database `atlas_staging`, authenticating as `atlas_api_runtime`; TLS required. Never use owner, superuser, migration, or production credentials. |
| `ATLAS_BACKUP_ENCRYPTION_KEY` | AES-256-GCM backup encryption/decryption | Canonical Base64 encoding of exactly 32 random bytes (44 characters including trailing `=`). Generate/store using an approved secret manager; do not send it to ChatGPT or commit it. |
| `ATLAS_STAGING_B2_ACCESS_KEY_ID` | B2 S3-compatible access | Dedicated staging-only application key, restricted to the intended bucket and required object operations. |
| `ATLAS_STAGING_B2_SECRET_ACCESS_KEY` | B2 S3-compatible secret | Secret paired with the staging-only access key above. |
| `ATLAS_RELEASE_EVIDENCE_DATABASE_URL` | Protected release-gate evidence publication | Existing configured secret; verify it targets `atlas_staging` and uses the designated evidence-writer capability, not a database owner. |
| `ATLAS_INGEST_DATABASE_URL` | Ingestion acceptance | Existing configured secret; dedicated `atlas_ingest_runtime` staging login. |
| `ATLAS_MONITOR_DATABASE_URL` | Monitor acceptance | Existing configured secret; dedicated `atlas_monitor_runtime` staging login. Do not enable the scheduled monitor workflow as part of credential setup. |
| `ATLAS_QUEUE_DATABASE_URL` | Queue acceptance | Existing configured secret; dedicated `atlas_queue_runtime` staging login. |
| `ATLAS_BACKUP_STATUS_DATABASE_URL` | Backup-status acceptance | Existing configured secret; dedicated `atlas_backup_status_runtime` staging login. |
| `ATLAS_RETENTION_DATABASE_URL` | Retention acceptance | Existing configured secret; dedicated `atlas_retention_runtime` staging login. |
| `ATLAS_RESTORE_DATABASE_URL` | Isolated restore drill only | Dedicated disposable restore database URL on the approved isolated Neon branch, login `atlas_restore_runtime` (SET-only member of capability role `atlas_restore_runner`); database name must identify staging/disposable restore. Never point at `atlas_staging` or production. |

## Required GitHub environment variables

| Name | Required value |
|---|---|
| `ATLAS_STAGING_B2_ENDPOINT` | `https://s3.us-east-005.backblazeb2.com` |
| `ATLAS_STAGING_B2_BUCKET` | Exact existing staging B2 bucket name; verify in Backblaze before entry. |
| `ATLAS_STAGING_B2_REGION` | `us-east-005` |
| `ATLAS_RESTORE_ALLOWED_HOST` | Exact hostname from the dedicated disposable restore database URL; hostname only, no scheme, port, path, username or password. |

## Workflow mapping and gates

- `atlas-staging-backup-freshness.yml` requires API DB URL, encryption key, release-evidence DB URL, and all five B2 settings. It verifies a canonical encrypted object, 24-hour freshness, AES-256-GCM read-back, object metadata/size, matching successful `backup_runs` ledger row, current schema version, and evidence publication.
- `atlas-staging-acceptance.yml` requires API, ingest, monitor, queue, backup-status, retention, and release-evidence DB URLs.
- `atlas-staging-restore-drill.yml` additionally requires the dedicated restore DB URL and exact allowed hostname. It requires a manually supplied exact object key and explicit boolean confirmation. Do not dispatch until a fresh verified backup exists and the target is confirmed disposable.
- The monitor/queue scheduled worker remains separately gated. Credential presence does not authorize enabling it or executing retention work.
- The Cloudflare backup trigger schedule must remain disabled until its write-only secret is synchronized with the Render endpoint secret and a manual end-to-end backup is independently verified.

## Safe setup and verification order

1. Create/confirm the staging-only B2 bucket and a least-privilege bucket-scoped application key in Backblaze.
2. Generate the 32-byte backup encryption key in an approved secret manager. Store the same value in the authorized backup producer and GitHub environment; never reveal it in terminal output.
3. Configure GitHub `test` secrets and variables above. Confirm database URLs are staging-only and role-specific; do not copy owner URLs.
4. Run the backup-freshness workflow from `main` only after all required values are present. A preflight failure is a blocked gate, not a pass.
5. Confirm the resulting artifact and protected evidence row, then identify the exact object key from verified evidence.
6. Only then, and only with explicit operator approval, run the restore-drill workflow against the dedicated disposable restore database. Record row counts, checksums, schema version, and measured recovery time.
7. Keep scheduled backup and monitor execution disabled until their separate end-to-end acceptance criteria are satisfied.

## Credential handling

- Do not paste credentials into issues, pull requests, commit messages, source files, or chat.
- Do not print environment values or connection strings in workflow output.
- Do not reuse production credentials in staging or staging credentials in production.
- If a secret is rotated, update every authorized consumer through its native secret manager and perform a controlled validation before enabling schedules.
- This runbook is not evidence that any secret has been configured or that any backup/restore gate has passed.


## Live backup trigger status rechecked — 2026-12-22

Cloudflare Worker `atlas-staging-backup-trigger` is present with the daily UTC cron `0 3 * * *`, `ATLAS_BACKUP_TRIGGER_ENABLED=true`, the exact Render staging backup endpoint, and a bound `ATLAS_BACKUP_TRIGGER_SECRET`. The schedule is **enabled**, not disabled. Do not describe this schedule as gated or disabled.

A direct read-only Neon query of `atlas_staging.public.backup_runs` on 2026-12-22 returned the newest row as ID 13, `success`, created `2026-12-21T03:01:03.629Z`, object key `atlas/db/2026-12-21T03-01-01-720Z.json.gz.enc`, 488,990 bytes. No newer row was present. At the time of the check (2026-12-22 10:56 UTC), this was older than 24 hours. Therefore the daily trigger's current end-to-end execution and today's backup are **not verified**, and the backup freshness release gate remains blocked. The GitHub freshness workflow is configured to run at 03:15 UTC, but its environment preflight still lacks the required credentials/variables; this workflow does not inherit Render environment values.

The worker's Cloudflare observability query returned zero matching events for the seven-day window. This is not proof that the schedule did not execute; the authoritative ledger query above establishes that no successful backup ledger row newer than 2026-12-21 03:01 UTC was present. Do not infer a backup trigger success from the configured cron or a bound secret alone.
