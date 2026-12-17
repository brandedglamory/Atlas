# ATLAS staging backup trigger

The backup trigger is a Cloudflare Worker with one permitted entry point: its scheduled handler. The public `fetch` handler always returns 404, `workers_dev` is disabled, and no custom route is configured.

The scheduled handler calls only the exact HTTPS Render staging endpoint `/internal/staging/backup`, sends the bearer secret from a Cloudflare secret binding, rejects redirects, and logs only redacted status metadata.

The current `*/5 * * * *` cron is a temporary staging verification cadence. After one successful encrypted B2 database backup is confirmed in `backup_runs`, restore the schedule to `0 2 * * *` UTC and redeploy. Do not leave the temporary cadence enabled.
