# ATLAS durable agent job engine

Status: durable engine is wired into the monitor-worker source; staging runtime remains disabled pending role, migration and restore gates.

## Job lifecycle

`queued -> running -> completed`

A failed execution returns to `queued` with a bounded `next_run_at` delay while attempts remain. When the configured attempt budget is exhausted, the job enters `dead_letter`. A cancelled job is terminal.

## Required invariants

- Tenant-facing enqueue and API operations run with transaction-local `atlas.user_id` set from the authenticated tenant identity and constrain reads/mutations by `user_id`.
- The isolated queue worker uses only the dedicated `atlas_queue_writer` capability for cross-tenant claim/lease transitions; explicit queue RLS policies and its single-purpose login are the boundary.
- Queue claim, completion, retry, dead-letter and lease-recovery events are attributed to the affected tenant in `audit_events`.
- Claiming uses `FOR UPDATE SKIP LOCKED` and a short lease.
- Heartbeat, completion and failure require the current lease owner and a lease that has not expired.
- A stale worker cannot complete or overwrite a job after another worker has reclaimed it.
- Idempotency keys are unique per tenant; duplicate enqueue requests return the original job.
- Retry delay is exponential, deterministic per job, jittered and capped.
- Failure diagnostics redact bearer credentials, common key/value secrets and external URLs before persistence.
- Usage counters are non-negative and bounded to safe integer inputs.

## Migration sequence

Migration 8 adds due-check scheduling for monitors and watchlists. Migration 9 adds durable job fields and indexes. Migration 9 backfills lease expiry for legacy running jobs so they can be recovered rather than remaining stuck indefinitely.

The SQL files under `migrations/` are the reviewed statement ledger and must match the executable migration definitions under `src/migrations.mjs`.

## Deployment gate

The worker source now calls the durable engine; do not provision its runtime role, apply migration 9 or deploy the monitor worker until:
1. CI is green for the complete PR.
2. The queue runtime role has the exact required table privileges and tenant RLS behaviour.
3. CI's disposable-PostgreSQL integration proves concurrent claims, simulated worker termination through lease expiry, retry, dead-letter and tenant-attributed audit behaviour.
4. An isolated Neon staging run verifies the provisioned queue login and RLS policies against the real staging branch.
5. A real restore drill confirms the new columns and migration ledger restore correctly.

Production Railway and production databases are out of scope for this change.
