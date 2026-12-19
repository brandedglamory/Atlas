import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const acl = await readFile(new URL("../cloudflare/staging-monitor-queue-runtime-least-privilege.sql", import.meta.url), "utf8");

test("monitor capability is restricted to monitoring and watchlist tables", () => {
  assert.match(acl, /GRANT SELECT ON TABLE public\.endpoint_monitors, public\.endpoint_monitor_checks, public\.watchlists, public\.watchlist_alerts TO atlas_monitor_writer/);
  assert.ok(acl.includes("GRANT UPDATE(next_check_at) ON TABLE public.endpoint_monitors, public.watchlists TO atlas_monitor_writer"));
  assert.ok(acl.includes("CREATE POLICY endpoint_monitors_scheduler_update"));
  assert.ok(acl.includes("CREATE POLICY watchlists_scheduler_update"));
  assert.ok(acl.includes("has_column_privilege('atlas_monitor_writer','public.endpoint_monitors','next_check_at','UPDATE')"));
  assert.ok(acl.includes("has_column_privilege('atlas_monitor_writer','public.watchlists','next_check_at','UPDATE')"));
  assert.ok(acl.includes("has_column_privilege('atlas_monitor_writer','public.endpoint_monitors','url','UPDATE')"));
  assert.ok(acl.includes("has_column_privilege('atlas_monitor_writer','public.watchlists','query','UPDATE')"));
  assert.match(acl, /GRANT INSERT ON TABLE public\.endpoint_monitor_checks, public\.watchlist_alerts TO atlas_monitor_writer/);
  assert.match(acl, /GRANT USAGE ON SEQUENCE public\.endpoint_monitor_checks_id_seq, public\.watchlist_alerts_id_seq TO atlas_monitor_writer/);
  assert.match(acl, /endpoint_monitor_checks_scheduler_insert/);
  assert.match(acl, /watchlist_alerts_scheduler_insert/);
  assert.match(acl, /has_table_privilege\('atlas_monitor_writer','public\.agent_jobs','SELECT'\)/);
  assert.match(acl, /has_table_privilege\('atlas_monitor_writer','public\.users','SELECT'\)/);
});

test("queue capability can atomically claim jobs and append owner-attributed audit events only", () => {
  assert.match(acl, /GRANT SELECT ON TABLE public\.agent_jobs TO atlas_queue_writer/);
  assert.match(acl, /GRANT UPDATE\(status, started_at, attempts, lease_owner, lease_expires_at, heartbeat_at, next_run_at, error, result, completed_at, tokens_in, tokens_out, cost_micros\) ON TABLE public\.agent_jobs TO atlas_queue_writer/);
  assert.match(acl, /GRANT INSERT ON TABLE public\.audit_events TO atlas_queue_writer/);
  assert.match(acl, /audit_events_queue_insert/);
  assert.match(acl, /CREATE POLICY audit_events_queue_insert[\s\S]*FOR INSERT TO atlas_queue_writer/);
  assert.match(acl, /CREATE POLICY watchlist_alerts_scheduler_insert[\s\S]*FOR INSERT TO atlas_monitor_writer/);
  assert.match(acl, /CREATE POLICY endpoint_monitor_checks_scheduler_insert[\s\S]*FOR INSERT TO atlas_monitor_writer/);
  assert.match(acl, /entity_type='agent_job'/);
  assert.match(acl, /j\.id::text=audit_events\.entity_id/);
  assert.match(acl, /j\.user_id=audit_events\.user_id/);
  assert.match(acl, /has_table_privilege\('atlas_queue_writer','public\.watchlists','SELECT'\)/);
  assert.match(acl, /has_table_privilege\('atlas_queue_writer','public\.sessions','SELECT'\)/);
  assert.match(acl, /has_table_privilege\('atlas_queue_writer','public\.audit_events','DELETE'\)/);
  assert.match(acl, /has_table_privilege\('atlas_monitor_writer','public\.knowledge_nodes','INSERT'\)/);
  assert.match(acl, /has_table_privilege\('atlas_queue_writer','public\.knowledge_nodes','SELECT'\)/);
});

test("monitor and queue logins are NOINHERIT with SET-only capability memberships and no direct grants", () => {
  for (const role of ["atlas_monitor_runtime", "atlas_queue_runtime"]) {
    assert.match(acl, new RegExp("ALTER ROLE " + role + " NOINHERIT"));
    assert.match(acl, new RegExp("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM atlas_monitor_runtime, atlas_queue_runtime"));
  }
  assert.match(acl, /WITH INHERIT FALSE, SET TRUE/);
  assert.match(acl, /monitor_direct_tables<>0 OR monitor_direct_sequences<>0 OR queue_direct_tables<>0 OR queue_direct_sequences<>0/);
  assert.match(acl, /unexpected_monitor_members<>0 OR unexpected_queue_members<>0/);
  assert.match(acl, /monitor_writer_parents NOT IN \(1,2\) OR queue_writer_parents NOT IN \(1,2\)/);
  assert.ok(acl.includes("monitor_login_members<>1 OR queue_login_members<>1"));
  assert.ok(acl.includes("has_column_privilege('atlas_queue_writer','public.agent_jobs','user_id','UPDATE')"));
});
