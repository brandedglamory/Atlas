# ATLAS staging backup trigger

The backup trigger is a private Cloudflare Worker with one permitted entry point: its scheduled handler. The public `fetch` handler always returns 404, `workers_dev` is disabled, and no custom route is configured.

The scheduled handler calls only the exact HTTPS Render staging endpoint `/internal/staging/backup`, sends a bearer secret from a Cloudflare secret binding, rejects redirects, and logs only redacted status metadata.

## Current state: enabled; first scheduled backup pending

Verified 2026-12-21:

- A new high-entropy `ATLAS_BACKUP_TRIGGER_SECRET` was generated and installed into the Cloudflare Worker secret binding and Render staging service environment. The value is not exposed in repository files, logs, or chat.
- Render service deployment `dep-dck6t356e07s73f1gjfg` completed with status `live` after the secret update.
- Cloudflare Worker `atlas-staging-backup-trigger` deployed successfully from the repository workflow. The workflow verified the private target, secret binding metadata, enabled flag, and daily cron schedule.
- The Worker is configured with `ATLAS_BACKUP_TRIGGER_ENABLED=true` and cron `0 3 * * *` (03:00 UTC daily).
- A short temporary higher-frequency schedule was used to check for an immediate invocation, but no new backup ledger row or endpoint request was observed before the cadence was restored to daily. The temporary cadence is not left enabled.
- The latest successful encrypted B2 backup remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`. A fresh scheduled backup and encrypted read-back are still unverified.

Do not mark backup automation complete until a new successful row appears in `public.backup_runs`, the object is verified by encrypted read-back, and the restore drill succeeds against a dedicated disposable staging database. Keep production isolated.
