ALTER TABLE agent_jobs ADD COLUMN IF NOT EXISTS started_at timestamptz;
CREATE INDEX IF NOT EXISTS agent_jobs_running_started_idx ON agent_jobs(started_at) WHERE status='running';
