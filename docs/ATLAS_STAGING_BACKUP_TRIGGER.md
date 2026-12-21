# ATLAS staging backup trigger

The backup trigger is a private Cloudflare Worker with one permitted entry point: its scheduled handler. The public `fetch` handler always returns 404, `workers_dev` is disabled, and no custom route is configured.

The scheduled handler calls only the exact HTTPS Render staging endpoint `/internal/staging/backup`, sends a bearer secret from a Cloudflare secret binding, rejects redirects, and logs only redacted status metadata. It accepts a result only when the HTTP response is successful and the endpoint body reports both `status: "success"` and `verified: true`; skipped, failed, malformed, or unverified results are treated as failures.

## Current state: enabled; first scheduled backup pending

Verified 2026-12-21:

- A new high-entropy `ATLAS_BACKUP_TRIGGER_SECRET` was generated and installed into the Cloudflare Worker secret binding and Render staging service environment. The value is not exposed in repository files, logs, or chat.
- Render staging app deployment `dep-dck735k0916s73csu67g` completed with status `live` from the then-current main commit. The application source is unchanged by the later Worker-only changes.
- Cloudflare Worker `atlas-staging-backup-trigger` deployed successfully from the repository workflow. Its settings read-back confirms the private target, secret binding metadata, enabled flag, query-string redaction, and daily cron schedule.
- The Worker is configured with `ATLAS_BACKUP_TRIGGER_ENABLED=true` and cron `0 3 * * *` (03:00 UTC daily).
- A short temporary higher-frequency schedule was used earlier to check for an immediate invocation, but no new backup ledger row or endpoint request was observed before the cadence was restored to daily. The temporary cadence is not left enabled.
- The latest successful encrypted B2 backup observed before the next scheduled run remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`. A fresh scheduled backup and encrypted read-back are still unverified.

## Automated freshness verification

The main-branch workflow `.github/workflows/atlas-staging-backup-freshness.yml` runs at 03:15 UTC, after the 03:00 UTC Worker trigger. It selects the newest canonical B2 backup object, verifies its server-side encryption and ATLAS metadata, downloads it with a bounded stream, decrypts AES-256-GCM, decompresses within a fixed size limit, validates the snapshot and current migration version, and publishes commit-bound `backup.freshness` evidence only after all checks pass. It also rejects stale snapshots that have merely been re-uploaded as recent objects. The workflow uses the protected `test` environment and fails closed if required credentials or evidence publication are unavailable.

The verifier does not perform a restore. The independent restore drill remains a separate release gate.

Do not mark backup automation complete until a new successful row appears in `public.backup_runs`, the matching object is verified by encrypted read-back, and the restore drill succeeds against a dedicated disposable staging database. Keep production isolated.
