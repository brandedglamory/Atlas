ALTER TABLE endpoint_monitors ADD COLUMN IF NOT EXISTS next_check_at timestamptz;
ALTER TABLE watchlists ADD COLUMN IF NOT EXISTS next_check_at timestamptz;
CREATE INDEX IF NOT EXISTS endpoint_monitors_due_idx ON endpoint_monitors(next_check_at,created_at);
CREATE INDEX IF NOT EXISTS watchlists_due_idx ON watchlists(next_check_at,created_at);
