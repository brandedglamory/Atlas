-- ATLAS migration 0001: baseline schema.
-- This file mirrors the embedded statements in src/migrations.mjs.
-- The application runner records this migration version transactionally.
CREATE TABLE IF NOT EXISTS users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text NOT NULL UNIQUE,display_name text NOT NULL,password_hash text NOT NULL,role text NOT NULL DEFAULT 'analyst' CHECK(role IN ('admin','analyst','viewer')),disabled boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash text NOT NULL UNIQUE,created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS audit_events(id bigserial PRIMARY KEY,user_id uuid REFERENCES users(id) ON DELETE SET NULL,action text NOT NULL,entity_type text,entity_id text,details jsonb NOT NULL DEFAULT '{}'::jsonb,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_events(created_at DESC);
CREATE TABLE IF NOT EXISTS watchlists(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,name text NOT NULL,query text NOT NULL,kind text NOT NULL CHECK(kind IN ('news','earthquake')),created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS watchlists_user_idx ON watchlists(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS agent_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,agent text NOT NULL CHECK(agent IN ('research','analysis','monitoring','knowledge')),prompt text NOT NULL,status text NOT NULL DEFAULT 'queued',result jsonb,created_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz);
CREATE INDEX IF NOT EXISTS agent_jobs_user_idx ON agent_jobs(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS source_checks(id bigserial PRIMARY KEY,source_key text NOT NULL,ok boolean NOT NULL,checked_at timestamptz NOT NULL DEFAULT now(),latency_ms integer,detail text);
CREATE TABLE IF NOT EXISTS endpoint_monitors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,name text NOT NULL,url text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS endpoint_monitors_user_idx ON endpoint_monitors(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS endpoint_monitor_checks(id bigserial PRIMARY KEY,monitor_id uuid NOT NULL REFERENCES endpoint_monitors(id) ON DELETE CASCADE,checked_at timestamptz NOT NULL DEFAULT now(),status_code integer,ok boolean NOT NULL,latency_ms integer,detail text);
CREATE INDEX IF NOT EXISTS endpoint_monitor_checks_idx ON endpoint_monitor_checks(monitor_id,checked_at DESC);
CREATE TABLE IF NOT EXISTS auth_rate_limits(rate_key text PRIMARY KEY,window_start timestamptz NOT NULL,attempts integer NOT NULL);
CREATE TABLE IF NOT EXISTS watchlist_alerts(id bigserial PRIMARY KEY,watchlist_id uuid NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,source_ref text NOT NULL,title text NOT NULL,url text,summary text,published_at timestamptz,detected_at timestamptz NOT NULL DEFAULT now(),UNIQUE(watchlist_id,source_ref));
CREATE INDEX IF NOT EXISTS watchlist_alerts_date_idx ON watchlist_alerts(watchlist_id,detected_at DESC);
ALTER TABLE agent_jobs DROP CONSTRAINT IF EXISTS agent_jobs_agent_check;
ALTER TABLE agent_jobs ADD CONSTRAINT agent_jobs_agent_check CHECK(agent IN ('research','analysis','monitoring','knowledge','orchestrator'));
CREATE TABLE IF NOT EXISTS knowledge_nodes(id text PRIMARY KEY,type text NOT NULL,label text NOT NULL,properties jsonb NOT NULL DEFAULT '{}'::jsonb,source_url text,observed_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS knowledge_nodes_type_idx ON knowledge_nodes(type,observed_at DESC);
CREATE TABLE IF NOT EXISTS knowledge_edges(id bigserial PRIMARY KEY,from_id text NOT NULL,to_id text NOT NULL,relation text NOT NULL,source_url text,observed_at timestamptz NOT NULL DEFAULT now(),UNIQUE(from_id,to_id,relation));
CREATE INDEX IF NOT EXISTS knowledge_edges_from_idx ON knowledge_edges(from_id);
CREATE INDEX IF NOT EXISTS knowledge_edges_to_idx ON knowledge_edges(to_id);
