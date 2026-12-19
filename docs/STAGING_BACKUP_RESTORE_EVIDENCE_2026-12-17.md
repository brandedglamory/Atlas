# Staging backup and restore evidence — 2026-12-17

Status: **pre-production; automated backup schedule remains paused.**

This record supplements (and does not override) the production-readiness gates. All observations below concern the isolated staging stack only.

## Verified evidence

- The Cloudflare Worker `atlas-staging-backup-trigger` has an `ATLAS_BACKUP_TRIGGER_SECRET` secret binding and a plain-text `ATLAS_BACKUP_TRIGGER_URL` binding targeting the Render staging application at `https://atlas-staging-app.onrender.com/internal/staging/backup`.
- Cloudflare Worker observability was enabled and query-string redaction was read back as `true`.
- The Worker Cron Triggers API returned an empty schedule list at the time of inspection. There is no active daily trigger; do not describe scheduled backups as running.
- The isolated staging database's `backup_runs` history showed one successful encrypted B2 backup object: `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`, 103,949 bytes. The ten most recent prior failures included HTTP 404 responses. No newer successful backup row was recorded during this audit.
- A separate restore-drill run completed successfully at 2026-12-17 03:55:12 UTC. Render logs recorded schema version 7 and 3,615 restored rows in the separate restore-drill database. Earlier attempts failed due to an audit_events JSON payload shape mismatch; the final attempt succeeded.
- Main-branch validation run 50155681467 completed successfully; the mobile-validation, ingestion-validation and app-integration jobs passed.
- The Render staging application remains configured to branch `atlas/tigris-staging-storage-2026-12-14`, with auto-deploy disabled. The observed live deployment used commit `82f6203f5a5e0420b61154940b0d5a568e666754`.

## Explicitly not yet verified

- The Render and Cloudflare secret values have not been proven synchronized. Secret values are write-only and must not be printed, committed, or copied into issue comments.
- A fresh backup after the restore drill has not been verified.
- The daily 02:00 UTC schedule is not active.
- The restore result does not establish cross-tenant isolation, production recoverability, or production readiness.

## Safe next sequence

1. Synchronize the staging trigger secret through the platform secret managers using an approved secret-handling path. Never expose it in GitHub, logs, chat, or command output.
2. Keep the Cron Trigger schedule empty until the secret synchronization and a manual staging trigger are independently verified.
3. Trigger one fresh staging backup; verify the Render response, a new successful `backup_runs` row, B2 object existence, nonzero size, and integrity/checksum metadata.
4. Only after those checks pass, restore the intended daily `0 2 * * *` schedule and read it back from Cloudflare.
5. Verify the next scheduled execution and alerting before closing the backup gate.
6. Keep production resources, credentials, databases, DNS and traffic untouched.

## Safety note

Do not enable a schedule merely because the secret binding exists. Binding presence is not proof that the write-only values match. Do not run staging migration, restore, or backup commands against production.


## Live backup/restore gate update — 2026-12-19

- The isolated staging database has advanced to schema version 9. The existing independent restore drill remains on schema version 7; it is not evidence of a successful schema-9 restore.
- Cloudflare's live configuration showed `atlas-staging-backup-trigger` running on `*/1 * * * *`, contrary to the prior record that its schedule was empty. The schedule has now been removed and read-back returned an empty schedule list. It remains paused until the trigger secret and end-to-end backup path are validated.
- The Render staging service logs contain repeated requests to `/internal/staging/backup`, but the staging `backup_runs` table has no new rows from these calls. Its latest successful object remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`; the ten prior failed records include HTTP 404 outcomes. A secret binding's presence is not proof of matching values or successful backup execution.
- No fresh schema-9 backup, B2 read-back, or schema-9 restore has been verified. Keep the schedule disabled. Before re-enabling it, synchronize the write-only secrets through the platform secret managers, manually verify one complete backup and object integrity, restore into the separate disposable restore database, compare checksums and row counts, and measure RTO.
- The production release gate remains closed. No production database, service, credential, DNS record or traffic was changed.


## Backup trigger containment — 2026-12-19

- Cloudflare telemetry proved the previous `atlas-staging-backup-trigger` deployment was firing every minute and receiving HTTP 401 Unauthorized from the Render backup endpoint. This was a secret mismatch, not a successful backup. The same period had no new `backup_runs` success rows; earlier B2 storage attempts were recorded as HTTP 404.
- The Worker has now been redeployed from the repository at 2026-12-19 11:06 UTC. Its live settings show `ATLAS_BACKUP_TRIGGER_ENABLED=false`, `workers_dev=false`, and no Cron schedules. The scheduled handler is a no-op unless explicitly enabled. The latest telemetry events from the previous Worker version were 401 failures; no post-deployment backup trigger execution has been observed.
- The Render and Cloudflare trigger secret values still need to be synchronized by an authorized operator through the respective secret managers. The trigger must remain disabled until the matching secret is set on both sides and the B2 bucket/credentials are verified. Do not paste the secret into chat or source control.
- The latest successful encrypted backup remains the 2026-12-16 object. The schema-7 restore drill is not a schema-9 restore. A fresh encrypted backup, object read-back, and isolated schema-9 restore are still release blockers.

- A clean schema-9 restore target now exists as `atlas_staging_restore_20261219` on the isolated restore branch `br-steep-violet-b6p67jlq`. Its `atlas_restore_runner` login has been verified with rollback-only lock/insert/sequence tests. The existing Render `ATLAS_RESTORE_DATABASE_URL` has not been changed because the secret-manager transfer is blocked; an authorized operator must replace it with the Neon connection string for `atlas_restore_runner` on this new database and confirm `ATLAS_RESTORE_ALLOWED_HOST` matches the same branch host. Do not use the older non-empty restore-drill database.
