-- ATLAS monitoring worker schema prerequisites.
-- Apply once through the reviewed migration process before staging integration.
-- This migration is intentionally idempotent; it does not alter existing records.

CREATE TABLE IF NOT EXISTS backup_runs (
  id bigserial PRIMARY KEY,
  object_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  bytes bigint NOT NULL,
  status text NOT NULL,
  detail text
);

CREATE INDEX IF NOT EXISTS backup_runs_status_created_idx
  ON backup_runs(status, created_at DESC);

CREATE INDEX IF NOT EXISTS source_checks_source_checked_idx
  ON source_checks(source_key, checked_at DESC);

CREATE INDEX IF NOT EXISTS source_checks_checked_at_idx
  ON source_checks(checked_at DESC);
