# ATLAS versioned runtime deployment

This document describes the repository-backed replacement artifacts for the existing inline Railway J.A.R.V.I.S. and monitor-worker services. These images are build-validated only; creating them does not deploy or replace any live service.

## Runtime images

| Service | Dockerfile | Runtime | Health / schedule |
|---|---|---|---|
| J.A.R.V.I.S. command interface | `Dockerfile.jarvis` | Bun 1.4.4, non-root | HTTP port 8080, `/healthz` |
| Monitor and ingestion worker | `Dockerfile.monitor-worker` | Bun 1.4.4, non-root, one-shot | Railway cron `*/5 * * * *` |

Both images install the root lockfile in frozen production mode. The runtime-image validation workflow builds both images on relevant pull requests and main pushes. It does not push images or deploy services.

## J.A.R.V.I.S. environment

The service fails closed unless both values are explicitly supplied:

- `ATLAS_ENV=staging` with `ATLAS_ORIGIN=https://atlas-api-staging.brandedglamory-atlas.workers.dev`
- `ATLAS_ENV=production` with `ATLAS_ORIGIN=https://atlas-command-centre-production-1a1a37f6.up.railway.app`

Any other environment/origin combination, non-HTTPS URL, URL path, query, fragment or embedded credentials is rejected at startup. Do not bake origins or credentials into the image.

`OPENROUTER_API_KEY` enables model-backed reasoning. If absent, J.A.R.V.I.S. reports the AI capability as unavailable; it must not fabricate model output. Railway supplies `PORT`; the image defaults to 8080.

## Monitor-worker environment

Required:

- `ATLAS_ENV` identifying the intended environment and `ATLAS_DATABASE_NAME` naming the expected database. The worker verifies the connected database matches; `staging` is hard-pinned to `atlas_staging` and cannot be configured to target that database as `production`.
- **Do not deploy the monitor worker yet.** Current source still reads `DATABASE_URL` and lacks its dedicated least-privilege role/SET ROLE guard; issue #236 is a deployment blocker. After that remediation, the intended connection variable is `ATLAS_MONITOR_DATABASE_URL` for `atlas_monitor_runtime` → `atlas_monitor_writer`.
- `BACKUP_DATABASE_URL`: a separate login for `atlas_backup_reader`, with SELECT access to the complete snapshot table set, no write grants, no superuser/BYPASSRLS, and no inherited role memberships.
- `ATLAS_BACKUP_ENCRYPTION_KEY`: client-side AES-256-GCM key in an encoding accepted by `workers/backup-encryption.mjs`.
- `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.

Optional: `OPENROUTER_API_KEY` for agent jobs and `FORCE_BACKUP_BEFORE` for an explicitly controlled backup refresh.

The worker refuses to record backup success unless the read-only role check passes, the full restore table set is snapshotted in a repeatable-read/read-only transaction, the payload is client-side AES-256-GCM encrypted, B2 metadata is validated, and a bounded encrypted read-back successfully decrypts and parses. `ATLAS_TEST_MODE=true` is rejected when `ATLAS_ENV=production`. It also applies version-aware 30-day retention. A failed or unconfigured backup sets a nonzero process exit code so the Railway cron run is visibly failed rather than silently successful.

## Staging-first cutover

1. Create separate staging Railway services from a pinned Git commit using the Dockerfiles above. Keep the existing production services running.
2. Set `ATLAS_ENV=staging`, J.A.R.V.I.S. `ATLAS_ORIGIN` to the staging API origin, and use only the Neon `atlas_staging` database and staging B2 bucket/keys.
3. Configure a separate staging worker login for writes and the `atlas_backup_reader` connection for backup reads. Provision a staging-only encryption key.
4. Verify J.A.R.V.I.S. authentication, same-origin write checks, rate limits, bounded request bodies, CSP, source retrieval and UI/API parity.
5. Verify worker ingestion, endpoint monitors, watchlist alerts, agent jobs, encrypted backup/read-back, retention and a disposable restore.
6. Pin the deployed commit SHA, retain the previous service as a rollback target, and obtain explicit approval before any production cutover.

Never copy production database credentials, B2 keys, model keys or session secrets into staging. The currently deployed Railway monitor and J.A.R.V.I.S. services still use inline start-command programs; they are not changed by these Dockerfiles.


## Monitor-worker deployment hold — 2026-12-18

The monitor-worker Docker image is build-validated, not runtime-approved. Issue [#236](https://github.com/brandedglamory/Atlas/issues/236) is a high-severity blocker: the current worker uses `DATABASE_URL` for cross-tenant reads, writes and retention deletes, but the existing least-privilege role contract has no dedicated monitor capability role. It does not currently issue `SET ROLE` or verify a constrained runtime identity. Do not deploy this image with `atlas_owner`, `atlas_api_runtime`, `atlas_worker` or `atlas_ingest_runtime`.

The intended design is a no-login `atlas_monitor_writer` capability role and a `atlas_monitor_runtime` login with SET-only membership, a narrowly scoped table/sequence grant set, explicit RLS system-worker policies, and a separate read-only `atlas_backup_reader` connection. The worker must require `ATLAS_MONITOR_DATABASE_URL` and verify `session_user=atlas_monitor_runtime` and `current_user=atlas_monitor_writer` before work begins. Provisioning and validation on staging `atlas_staging` must precede deployment.
