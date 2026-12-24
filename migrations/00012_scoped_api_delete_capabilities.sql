-- Replace direct API table DELETE grants with narrowly scoped database capabilities.
-- SECURITY DEFINER functions are created by atlas_owner, use a fixed search path,
-- and are revoked from PUBLIC before explicit EXECUTE grants are applied by the ACL contract.

CREATE OR REPLACE FUNCTION public.atlas_delete_session_by_token_hash(p_token_hash text)
    RETURNS uuid
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE deleted_user_id uuid;
    BEGIN
      IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
        RETURN NULL;
      END IF;
      DELETE FROM public.sessions WHERE token_hash = p_token_hash
      RETURNING user_id INTO deleted_user_id;
      RETURN deleted_user_id;
    END;
    $body$;

CREATE OR REPLACE FUNCTION public.atlas_revoke_other_sessions(p_user_id uuid, p_keep_token_hash text)
    RETURNS integer
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE deleted_count integer;
    BEGIN
      IF p_user_id IS NULL OR current_setting('atlas.user_id', true) IS DISTINCT FROM p_user_id::text
         OR p_keep_token_hash IS NULL OR p_keep_token_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'session revocation identity mismatch' USING ERRCODE = '42501';
      END IF;
      DELETE FROM public.sessions WHERE user_id = p_user_id AND token_hash <> p_keep_token_hash;
      GET DIAGNOSTICS deleted_count = ROW_COUNT;
      RETURN deleted_count;
    END;
    $body$;

CREATE OR REPLACE FUNCTION public.atlas_revoke_user_sessions(p_user_id uuid)
    RETURNS integer
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE deleted_count integer;
    actor_id uuid;
    BEGIN
      actor_id := NULLIF(current_setting('atlas.user_id', true), '')::uuid;
      IF p_user_id IS NULL OR actor_id IS NULL
         OR current_setting('atlas.user_role', true) IS DISTINCT FROM 'admin'
         OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = actor_id AND role = 'admin' AND disabled = false) THEN
        RAISE EXCEPTION 'administrator session revocation required' USING ERRCODE = '42501';
      END IF;
      DELETE FROM public.sessions WHERE user_id = p_user_id;
      GET DIAGNOSTICS deleted_count = ROW_COUNT;
      RETURN deleted_count;
    END;
    $body$;

CREATE OR REPLACE FUNCTION public.atlas_delete_own_account(p_user_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE account_role text;
    deleted_id uuid;
    BEGIN
      IF p_user_id IS NULL OR current_setting('atlas.user_id', true) IS DISTINCT FROM p_user_id::text THEN
        RAISE EXCEPTION 'account deletion identity mismatch' USING ERRCODE = '42501';
      END IF;
      PERFORM pg_catalog.pg_advisory_xact_lock(7182242);
      LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE;
      SELECT role INTO account_role FROM public.users WHERE id = p_user_id FOR UPDATE;
      IF account_role IS NULL THEN
        RETURN false;
      END IF;
      IF current_setting('atlas.user_role', true) IS DISTINCT FROM account_role THEN
        RAISE EXCEPTION 'account role context mismatch' USING ERRCODE = '42501';
      END IF;
      IF account_role = 'admin' AND NOT EXISTS (
        SELECT 1 FROM public.users WHERE role = 'admin' AND id <> p_user_id
      ) THEN
        RETURN false;
      END IF;
      INSERT INTO public.audit_events(user_id, action, entity_type, entity_id, details)
      VALUES (p_user_id, 'account.delete', 'user', p_user_id::text, pg_catalog.jsonb_build_object('selfService', true));
      DELETE FROM public.users WHERE id = p_user_id RETURNING id INTO deleted_id;
      RETURN deleted_id IS NOT NULL;
    END;
    $body$;

CREATE OR REPLACE FUNCTION public.atlas_delete_own_watchlist(p_watchlist_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE actor_id uuid;
    deleted_id uuid;
    BEGIN
      actor_id := NULLIF(current_setting('atlas.user_id', true), '')::uuid;
      IF actor_id IS NULL OR p_watchlist_id IS NULL THEN
        RAISE EXCEPTION 'watchlist deletion identity required' USING ERRCODE = '42501';
      END IF;
      DELETE FROM public.watchlists WHERE id = p_watchlist_id AND user_id = actor_id RETURNING id INTO deleted_id;
      RETURN deleted_id IS NOT NULL;
    END;
    $body$;

CREATE OR REPLACE FUNCTION public.atlas_delete_own_monitor(p_monitor_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE actor_id uuid;
    deleted_id uuid;
    BEGIN
      actor_id := NULLIF(current_setting('atlas.user_id', true), '')::uuid;
      IF actor_id IS NULL OR p_monitor_id IS NULL THEN
        RAISE EXCEPTION 'monitor deletion identity required' USING ERRCODE = '42501';
      END IF;
      DELETE FROM public.endpoint_monitors WHERE id = p_monitor_id AND user_id = actor_id RETURNING id INTO deleted_id;
      RETURN deleted_id IS NOT NULL;
    END;
    $body$;

REVOKE ALL ON FUNCTION public.atlas_delete_session_by_token_hash(text) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.atlas_revoke_other_sessions(uuid,text) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.atlas_revoke_user_sessions(uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.atlas_delete_own_account(uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.atlas_delete_own_watchlist(uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.atlas_delete_own_monitor(uuid) FROM PUBLIC;
