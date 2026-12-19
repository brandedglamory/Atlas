export const agentJobEngineMigration = {
  version: 9,
  name: "durable_agent_job_engine",
  statements: [
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0)",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 20)",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS lease_owner text",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS heartbeat_at timestamptz",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS next_run_at timestamptz NOT NULL DEFAULT now()",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 0 CHECK (priority BETWEEN -100 AND 100)",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS parent_job_id uuid REFERENCES agent_jobs(id) ON DELETE SET NULL",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS idempotency_key text",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS error jsonb",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS tokens_in bigint NOT NULL DEFAULT 0 CHECK (tokens_in >= 0)",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS tokens_out bigint NOT NULL DEFAULT 0 CHECK (tokens_out >= 0)",
    "ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS cost_micros bigint NOT NULL DEFAULT 0 CHECK (cost_micros >= 0)",
    "UPDATE agent_jobs SET attempts=GREATEST(attempts,1),lease_expires_at=COALESCE(started_at,created_at)+interval '30 minutes' WHERE status='running' AND lease_expires_at IS NULL",
    "ALTER TABLE agent_jobs ADD CONSTRAINT agent_jobs_status_allowed CHECK (status IN ('queued','running','completed','failed','dead_letter','cancelled')) NOT VALID",
    "CREATE UNIQUE INDEX IF NOT EXISTS agent_jobs_user_idempotency_idx ON agent_jobs(user_id,idempotency_key) WHERE idempotency_key IS NOT NULL",
    "CREATE INDEX IF NOT EXISTS agent_jobs_due_queue_idx ON agent_jobs(priority DESC,next_run_at,created_at) WHERE status='queued'",
    "CREATE INDEX IF NOT EXISTS agent_jobs_expired_lease_idx ON agent_jobs(lease_expires_at) WHERE status='running'"
  ]
};
