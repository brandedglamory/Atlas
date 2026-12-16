-- Tenant-owned rows are scoped through transaction-local request identity.
-- The API runtime sets atlas.user_id and atlas.user_role for each authenticated request.
-- Dedicated worker/backup roles are explicitly permitted; their SQL privileges remain separate.
ALTER TABLE watchlists ENABLE ROW LEVEL SECURITY;
CREATE POLICY watchlists_tenant_isolation ON watchlists FOR ALL
  USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))
  WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'));

ALTER TABLE agent_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY agent_jobs_tenant_isolation ON agent_jobs FOR ALL
  USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))
  WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'));

ALTER TABLE endpoint_monitors ENABLE ROW LEVEL SECURITY;
CREATE POLICY endpoint_monitors_tenant_isolation ON endpoint_monitors FOR ALL
  USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))
  WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'));

ALTER TABLE integration_registrations ENABLE ROW LEVEL SECURITY;
CREATE POLICY integration_registrations_tenant_isolation ON integration_registrations FOR ALL
  USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))
  WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'));

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_events_tenant_isolation ON audit_events FOR ALL
  USING (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'))
  WITH CHECK (user_id = nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin' OR current_user IN ('atlas_backup_reader','atlas_restore_runner'));

CREATE POLICY audit_events_system_reader ON audit_events FOR SELECT
  USING (user_id IS NULL AND current_user IN ('atlas_api_reader','atlas_worker'));
CREATE POLICY audit_events_worker_insert ON audit_events FOR INSERT
  WITH CHECK (user_id IS NULL AND current_user IN ('atlas_worker','atlas_ingest_writer'));

ALTER TABLE endpoint_monitor_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY endpoint_monitor_checks_tenant_isolation ON endpoint_monitor_checks FOR ALL
  USING (current_user IN ('atlas_backup_reader','atlas_restore_runner') OR EXISTS (SELECT 1 FROM endpoint_monitors m WHERE m.id=monitor_id AND (m.user_id=nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin')));

ALTER TABLE watchlist_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY watchlist_alerts_tenant_isolation ON watchlist_alerts FOR ALL
  USING (current_user IN ('atlas_backup_reader','atlas_restore_runner') OR EXISTS (SELECT 1 FROM watchlists w WHERE w.id=watchlist_id AND (w.user_id=nullif(current_setting('atlas.user_id',true),'')::uuid OR current_setting('atlas.user_role',true)='admin')));
