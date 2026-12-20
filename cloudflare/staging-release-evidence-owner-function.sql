-- Phase 2: connect as atlas_release_evidence_owner (temporary LOGIN) on isolated staging only.
BEGIN;
CREATE OR REPLACE FUNCTION public.atlas_record_release_gate_evidence(
  p_manifest_version integer,
  p_gate_id text,
  p_result text,
  p_commit_sha text,
  p_run_ref text,
  p_evidence_type text,
  p_evidence_digest text,
  p_verified_at timestamptz,
  p_expires_at timestamptz,
  p_details jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp
AS $function$
DECLARE
  gate public.release_gate_definitions%ROWTYPE;
  evidence_id uuid;
  existing public.release_gate_evidence%ROWTYPE;
BEGIN
  IF session_user <> 'atlas_release_evidence_runtime' OR current_user <> 'atlas_release_evidence_owner' THEN
    RAISE EXCEPTION 'release evidence writer identity mismatch';
  END IF;

  SELECT * INTO gate
  FROM public.release_gate_definitions
  WHERE manifest_version=p_manifest_version AND gate_id=p_gate_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown release gate';
  END IF;

  IF p_result IS NULL OR p_result NOT IN ('passed','failed')
     OR p_evidence_type IS NULL OR p_evidence_type <> gate.evidence_type THEN
    RAISE EXCEPTION 'release evidence type or result mismatch';
  END IF;
  IF p_commit_sha IS NULL OR p_evidence_digest IS NULL OR p_run_ref IS NULL
     OR p_commit_sha !~ '^[0-9a-f]{40}$'
     OR p_evidence_digest !~ '^[0-9a-f]{64}$'
     OR p_run_ref !~ '^https://[^[:space:]]+$'
     OR char_length(p_run_ref)>490 THEN
    RAISE EXCEPTION 'invalid release evidence reference';
  END IF;
  IF p_verified_at IS NULL OR p_expires_at IS NULL OR p_verified_at > now()+interval '5 minutes'
     OR p_expires_at <= p_verified_at
     OR p_expires_at > p_verified_at+make_interval(secs=>gate.validity_seconds) THEN
    RAISE EXCEPTION 'invalid release evidence validity window';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object'
     OR octet_length(p_details::text)>2048
     OR p_details ?| ARRAY['password','secret','token','credential','database_url','api_key','authorization'] THEN
    RAISE EXCEPTION 'release evidence details contain unsupported fields';
  END IF;

  INSERT INTO public.release_gate_evidence(
    manifest_version,gate_id,result,commit_sha,run_ref,evidence_type,
    evidence_digest,verified_at,expires_at,details
  ) VALUES (
    p_manifest_version,p_gate_id,p_result,p_commit_sha,p_run_ref,p_evidence_type,
    p_evidence_digest,p_verified_at,p_expires_at,p_details
  )
  ON CONFLICT(manifest_version,gate_id,commit_sha,run_ref) DO NOTHING
  RETURNING id INTO evidence_id;

  IF evidence_id IS NULL THEN
    SELECT * INTO existing
    FROM public.release_gate_evidence
    WHERE manifest_version=p_manifest_version AND gate_id=p_gate_id
      AND commit_sha=p_commit_sha AND run_ref=p_run_ref;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'release evidence conflict could not be resolved';
    END IF;
    IF existing.result IS DISTINCT FROM p_result
       OR existing.evidence_type IS DISTINCT FROM p_evidence_type
       OR existing.evidence_digest IS DISTINCT FROM p_evidence_digest
       OR existing.verified_at IS DISTINCT FROM p_verified_at
       OR existing.expires_at IS DISTINCT FROM p_expires_at
       OR existing.details IS DISTINCT FROM p_details THEN
      RAISE EXCEPTION 'conflicting release evidence payload for immutable run reference';
    END IF;
    evidence_id := existing.id;
  END IF;
  RETURN evidence_id;
END
$function$;

REVOKE ALL ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
 FROM PUBLIC,atlas_release_evidence_runtime;
GRANT EXECUTE ON FUNCTION public.atlas_record_release_gate_evidence(integer,text,text,text,text,text,text,timestamptz,timestamptz,jsonb)
 TO atlas_release_evidence_writer;
REVOKE CREATE ON SCHEMA public FROM atlas_release_evidence_owner;
COMMIT;
