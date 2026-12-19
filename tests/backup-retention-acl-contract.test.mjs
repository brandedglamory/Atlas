import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const backup = await readFile(new URL("../cloudflare/staging-backup-status-runtime-least-privilege.sql", import.meta.url), "utf8");
const retention = await readFile(new URL("../cloudflare/staging-retention-runtime-least-privilege.sql", import.meta.url), "utf8");

test("backup status capability is insert-only and isolated from backup content reads", () => {
  assert.match(backup, /atlas_backup_status_runtime/);
  assert.match(backup, /atlas_backup_status_writer/);
  assert.match(backup, /GRANT INSERT ON TABLE public\.backup_runs TO atlas_backup_status_writer/);
  assert.match(backup, /GRANT USAGE ON SEQUENCE public\.backup_runs_id_seq TO atlas_backup_status_writer/);
  assert.match(backup, /has_table_privilege\('atlas_backup_status_writer','public\.backup_runs','SELECT'\)/);
  assert.match(backup, /has_table_privilege\('atlas_backup_status_writer','public\.backup_runs','UPDATE'\)/);
  assert.match(backup, /has_table_privilege\('atlas_backup_status_writer','public\.backup_runs','DELETE'\)/);
  assert.match(backup, /login_members<>1 OR writer_members<>0/);
});

test("retention capability has age-bounded RLS policies and no direct graph delete", () => {
  assert.match(retention, /atlas_retention_runtime/);
  assert.match(retention, /atlas_retention_writer/);
  assert.match(retention, /agent_jobs_retention_delete/);
  assert.match(retention, /created_at < now\(\)-interval '180 days' AND status IN \('completed','failed'\)/);
  assert.match(retention, /endpoint_monitor_checks_retention_delete/);
  assert.match(retention, /checked_at < now\(\)-interval '90 days'/);
  assert.match(retention, /watchlist_alerts_retention_delete/);
  assert.match(retention, /detected_at < now\(\)-interval '90 days'/);
  assert.match(retention, /SECURITY DEFINER/);
  assert.match(retention, /SET search_path = pg_catalog, public/);
  assert.match(retention, /atlas_prune_graph_retention/);
  assert.match(retention, /REVOKE ALL ON FUNCTION public\.atlas_prune_graph_retention\(\) FROM PUBLIC/);
  assert.match(retention, /GRANT EXECUTE ON FUNCTION public\.atlas_prune_graph_retention\(\) TO atlas_retention_writer/);
  assert.match(retention, /has_table_privilege\('atlas_retention_writer','public\.knowledge_nodes','DELETE'\)/);
  assert.match(retention, /has_table_privilege\('atlas_retention_writer','public\.knowledge_edges','DELETE'\)/);
});

test("retention runtime cannot read user or audit data and receives no direct grants", () => {
  assert.match(retention, /has_table_privilege\('atlas_retention_writer','public\.users','SELECT'\)/);
  assert.match(retention, /has_table_privilege\('atlas_retention_writer','public\.audit_events','DELETE'\)/);
  assert.match(retention, /direct_tables<>0 OR direct_sequences<>0/);
  assert.match(retention, /unexpected_writer_members<>0/);
});
