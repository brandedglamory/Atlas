# ATLAS staging backup trigger

The backup trigger is a private Cloudflare Worker with one permitted entry point: its scheduled handler. The public `fetch` handler always returns 404, `workers_dev` is disabled, and no custom route is configured.

The scheduled handler calls only the exact HTTPS Render staging endpoint `/internal/staging/backup`, sends a bearer secret from a Cloudflare secret binding, rejects redirects, and logs only redacted status metadata.

## Current state: paused

The Render `ATLAS_BACKUP_TRIGGER_SECRET` was rotated. The Cloudflare Worker still has the previous secret binding; the connected Cloudflare controls can verify binding metadata but cannot safely write the secret value. The cron schedule is therefore empty (`crons: []`) and must remain paused until the same new secret is installed in both systems and the Render deployment using it is live.

After synchronization, enable a temporary five-minute staging cadence, verify exactly one encrypted B2 database backup and read-back, then restore the normal `0 2 * * *` UTC schedule. Do not leave the temporary cadence enabled.
