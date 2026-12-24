export const authDeleteCapabilitiesMigration = {
  version: 11,
  name: "scoped_email_verification_delete_capabilities",
  statements: [
    `CREATE OR REPLACE FUNCTION public.atlas_cleanup_expired_verification_tokens()
     RETURNS integer
     LANGUAGE plpgsql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
     DECLARE deleted_count integer;
     BEGIN
       DELETE FROM public.email_verification_tokens WHERE expires_at < pg_catalog.now();
       GET DIAGNOSTICS deleted_count = ROW_COUNT;
       RETURN deleted_count;
     END;
     $body$`,
    `CREATE OR REPLACE FUNCTION public.atlas_replace_verification_token(
       p_user_id uuid, p_token_hash text, p_expires_at timestamptz
     ) RETURNS boolean
     LANGUAGE plpgsql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
     BEGIN
       IF p_user_id IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}
          OR p_expires_at IS NULL OR p_expires_at <= pg_catalog.now()
          OR p_expires_at > pg_catalog.now() + interval '1 hour' THEN
         RETURN false;
       END IF;
       PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 7182241));
       IF NOT EXISTS (
         SELECT 1 FROM public.users
         WHERE id = p_user_id AND email_verified = false AND disabled = false
       ) THEN
         RETURN false;
       END IF;
       DELETE FROM public.email_verification_tokens WHERE user_id = p_user_id;
       INSERT INTO public.email_verification_tokens(user_id, token_hash, expires_at)
       VALUES (p_user_id, p_token_hash, p_expires_at);
       RETURN true;
     END;
     $body$`,
    `CREATE OR REPLACE FUNCTION public.atlas_consume_verification_token(p_token_hash text)
     RETURNS uuid
     LANGUAGE plpgsql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
     DECLARE consumed_user_id uuid;
     BEGIN
       IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}
         RETURN NULL;
       END IF;
       SELECT user_id INTO consumed_user_id
       FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND expires_at > pg_catalog.now();
       IF consumed_user_id IS NULL THEN
         RETURN NULL;
       END IF;
       PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(consumed_user_id::text, 7182241));
       DELETE FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND user_id = consumed_user_id AND expires_at > pg_catalog.now()
       RETURNING user_id INTO consumed_user_id;
       RETURN consumed_user_id;
     END;
     $body$`,
    "REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens() FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_replace_verification_token(uuid,text,timestamptz) FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_consume_verification_token(text) FROM PUBLIC"
  ]
};

          OR p_expires_at IS NULL OR p_expires_at <= pg_catalog.now()
          OR p_expires_at > pg_catalog.now() + interval '1 hour' THEN
         RETURN false;
       END IF;
       PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 7182241));
       IF NOT EXISTS (
         SELECT 1 FROM public.users
         WHERE id = p_user_id AND email_verified = false AND disabled = false
       ) THEN
         RETURN false;
       END IF;
       DELETE FROM public.email_verification_tokens WHERE user_id = p_user_id;
       INSERT INTO public.email_verification_tokens(user_id, token_hash, expires_at)
       VALUES (p_user_id, p_token_hash, p_expires_at);
       RETURN true;
     END;
     $body$`,
    `CREATE OR REPLACE FUNCTION public.atlas_consume_verification_token(p_token_hash text)
     RETURNS uuid
     LANGUAGE plpgsql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
     DECLARE consumed_user_id uuid;
     BEGIN
       IF p_token_hash IS NULL OR length(p_token_hash) <> 64 THEN
         RETURN NULL;
       END IF;
       SELECT user_id INTO consumed_user_id
       FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND expires_at > pg_catalog.now();
       IF consumed_user_id IS NULL THEN
         RETURN NULL;
       END IF;
       PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(consumed_user_id::text, 7182241));
       DELETE FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND user_id = consumed_user_id AND expires_at > pg_catalog.now()
       RETURNING user_id INTO consumed_user_id;
       RETURN consumed_user_id;
     END;
     $body$`,
    "REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens() FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_replace_verification_token(uuid,text,timestamptz) FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_consume_verification_token(text) FROM PUBLIC"
  ]
};
 THEN
         RETURN NULL;
       END IF;
       SELECT user_id INTO consumed_user_id
       FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND expires_at > pg_catalog.now();
       IF consumed_user_id IS NULL THEN
         RETURN NULL;
       END IF;
       PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(consumed_user_id::text, 7182241));
       DELETE FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND user_id = consumed_user_id AND expires_at > pg_catalog.now()
       RETURNING user_id INTO consumed_user_id;
       RETURN consumed_user_id;
     END;
     $body$`,
    "REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens() FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_replace_verification_token(uuid,text,timestamptz) FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_consume_verification_token(text) FROM PUBLIC"
  ]
};

          OR p_expires_at IS NULL OR p_expires_at <= pg_catalog.now()
          OR p_expires_at > pg_catalog.now() + interval '1 hour' THEN
         RETURN false;
       END IF;
       PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 7182241));
       IF NOT EXISTS (
         SELECT 1 FROM public.users
         WHERE id = p_user_id AND email_verified = false AND disabled = false
       ) THEN
         RETURN false;
       END IF;
       DELETE FROM public.email_verification_tokens WHERE user_id = p_user_id;
       INSERT INTO public.email_verification_tokens(user_id, token_hash, expires_at)
       VALUES (p_user_id, p_token_hash, p_expires_at);
       RETURN true;
     END;
     $body$`,
    `CREATE OR REPLACE FUNCTION public.atlas_consume_verification_token(p_token_hash text)
     RETURNS uuid
     LANGUAGE plpgsql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
     DECLARE consumed_user_id uuid;
     BEGIN
       IF p_token_hash IS NULL OR length(p_token_hash) <> 64 THEN
         RETURN NULL;
       END IF;
       SELECT user_id INTO consumed_user_id
       FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND expires_at > pg_catalog.now();
       IF consumed_user_id IS NULL THEN
         RETURN NULL;
       END IF;
       PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(consumed_user_id::text, 7182241));
       DELETE FROM public.email_verification_tokens
       WHERE token_hash = p_token_hash AND user_id = consumed_user_id AND expires_at > pg_catalog.now()
       RETURNING user_id INTO consumed_user_id;
       RETURN consumed_user_id;
     END;
     $body$`,
    "REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens() FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_replace_verification_token(uuid,text,timestamptz) FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_consume_verification_token(text) FROM PUBLIC"
  ]
};
