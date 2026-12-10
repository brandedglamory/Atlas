-- ATLAS migration 0004: bounded retention cleanup indexes.
CREATE INDEX IF NOT EXISTS auth_rate_limits_window_idx ON auth_rate_limits(window_start);
CREATE INDEX IF NOT EXISTS endpoint_monitor_checks_checked_idx ON endpoint_monitor_checks(checked_at);
CREATE INDEX IF NOT EXISTS watchlist_alerts_detected_idx ON watchlist_alerts(detected_at);
CREATE INDEX IF NOT EXISTS agent_jobs_created_idx ON agent_jobs(created_at);
CREATE INDEX IF NOT EXISTS knowledge_nodes_observed_idx ON knowledge_nodes(observed_at);
CREATE INDEX IF NOT EXISTS knowledge_edges_observed_idx ON knowledge_edges(observed_at);
