-- Phase 1: run as atlas_owner on isolated staging only.
-- atlas_release_evidence_owner is a temporary LOGIN used only to create the SECURITY DEFINER function.
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_runtime')
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_writer')
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_release_evidence_owner') THEN
  RAISE EXCEPTION 'Provision release evidence runtime, writer and temporary owner roles first';
 END IF;
END $$;
ALTER ROLE atlas_release_evidence_runtime LOGIN NOINHERIT;
ALTER ROLE atlas_release_evidence_writer NOLOGIN NOINHERIT;
ALTER ROLE atlas_release_evidence_owner LOGIN NOINHERIT;
GRANT USAGE ON SCHEMA public TO atlas_release_evidence_runtime,atlas_release_evidence_writer,atlas_release_evidence_owner;
GRANT CREATE ON SCHEMA public TO atlas_release_evidence_owner;
GRANT atlas_release_evidence_writer TO atlas_release_evidence_runtime WITH INHERIT FALSE,SET TRUE;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM atlas_release_evidence_runtime,atlas_release_evidence_writer,atlas_release_evidence_owner;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM atlas_release_evidence_runtime,atlas_release_evidence_writer,atlas_release_evidence_owner;
GRANT SELECT ON TABLE public.release_gate_definitions TO atlas_release_evidence_owner;
GRANT SELECT,INSERT ON TABLE public.release_gate_evidence TO atlas_release_evidence_owner;
DROP POLICY IF EXISTS release_gate_evidence_writer_insert ON public.release_gate_evidence;
CREATE POLICY release_gate_evidence_writer_insert ON public.release_gate_evidence
 FOR INSERT TO atlas_release_evidence_owner
 WITH CHECK (current_user='atlas_release_evidence_owner');
COMMIT;
