# ATLAS staging backup trigger

The backup trigger is a private Cloudflare Worker with one permitted entry point: its scheduled handler. The public `fetch` handler always returns 404, `workers_dev` is disabled, and no custom route is configured.

The scheduled handler calls only the exact HTTPS Render staging endpoint `/internal/staging/backup`, sends a bearer secret from a Cloudflare secret binding, rejects redirects, and logs only redacted status metadata. It accepts a result only when the HTTP response is successful and the endpoint body reports both `status: "success"` and `verified: true`; skipped, failed, malformed, or unverified results are treated as failures.

## Current state: enabled; first scheduled backup pending

Verified 2026-12-21:

- A new high-entropy `ATLAS_BACKUP_TRIGGER_SECRET` was generated and installed into the Cloudflare Worker secret binding and Render staging service environment. The value is not exposed in repository files, logs, or chat.
- Render staging app deployment `dep-dck7hsl6e07s73f3h3sg` completed with status `live` on main commit `a49f6983dd6d9f810ae7a09a9f1de549a8e1d10b`. The subsequent changes in this PR affect only backup verification and documentation, not the Render application source.
- Cloudflare Worker `atlas-staging-backup-trigger` deployed successfully from the repository workflow. Its settings read-back confirms the private target, secret binding metadata, enabled flag, query-string redaction, and daily cron schedule.
- The Worker is configured with `ATLAS_BACKUP_TRIGGER_ENABLED=true` and cron `0 3 * * *` (03:00 UTC daily).
- A short temporary higher-frequency schedule was used earlier to check for an immediate invocation, but no new backup ledger row or endpoint request was observed before the cadence was restored to daily. The temporary cadence is not left enabled.
- The latest successful encrypted B2 backup observed before the next scheduled run remains `atlas/db/2026-12-16T21-14-20-767Z.json.gz.enc`. A fresh scheduled backup and encrypted read-back are still unverified.

## Automated freshness verification

The main-branch workflow `.github/workflows/atlas-staging-backup-freshness.yml` runs at 03:15 UTC, after the 03:00 UTC Worker trigger. It selects the newest canonical B2 backup object, verifies its server-side encryption and ATLAS metadata, downloads it with a bounded stream, decrypts AES-256-GCM, decompresses within a fixed size limit, validates the snapshot and current migration version, then requires a matching `public.backup_runs` row with `status='success'`, the exact object key, matching encrypted byte count, and a fresh timestamp close to the B2 upload time. Only then does it publish commit-bound `backup.freshness` evidence. It also rejects stale snapshots that have merely been re-uploaded as recent objects. The protected `test` environment must contain `ATLAS_API_DATABASE_URL` for the `atlas_api_runtime` login on `atlas_staging`, the B2 credentials/variables, the encryption key, and the release-evidence URL. Both PostgreSQL URLs are pinned to the active staging Neon endpoint `ep-hidden-cloud-b6opc1lj.c-2.sa-east-1.aws.neon.tech`; the verifier rejects a different host before database or B2 access. A preflight skips the verifier without B2 or database access when any required configuration is missing; no evidence is published on a skip.

The verifier does not perform a restore. The independent restore drill remains a separate release gate.

Do not mark backup automation complete until a new successful row appears in `public.backup_runs`, the matching object is verified by encrypted read-back, and the restore drill succeeds against a dedicated disposable staging database. Keep production isolated.
