export const authDeleteCapabilitiesMigration = {
  version: 11,
  name: "scoped_email_verification_delete_capabilities",
  statements: [
    `CREATE OR REPLACE FUNCTION public.atlas_cleanup_expired_verification_tokens()
     RETURNS integer
     LANGUAGE sql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
       WITH deleted AS (
         DELETE FROM public.email_verification_tokens WHERE expires_at < pg_catalog.now() RETURNING 1
       )
       SELECT count(*)::integer FROM deleted
     $body$`,
    `CREATE OR REPLACE FUNCTION public.atlas_replace_verification_token(
       p_user_id uuid, p_token_hash text, p_expires_at timestamptz
     ) RETURNS boolean
     LANGUAGE sql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
       WITH eligible AS MATERIALIZED (
         SELECT id FROM public.users
         WHERE id = p_user_id AND email_verified = false AND disabled = false
           AND p_token_hash IS NOT NULL AND length(p_token_hash) = 64
           AND p_expires_at > pg_catalog.now()
           AND p_expires_at <= pg_catalog.now() + interval '1 hour'
       ),
       deleted AS (
         DELETE FROM public.email_verification_tokens
         WHERE user_id IN (SELECT id FROM eligible) RETURNING user_id
       ),
       inserted AS (
         INSERT INTO public.email_verification_tokens(user_id, token_hash, expires_at)
         SELECT id, p_token_hash, p_expires_at FROM eligible
         WHERE (SELECT count(*) FROM deleted) >= 0
         RETURNING 1
       )
       SELECT EXISTS (SELECT 1 FROM inserted)
     $body$`,
    `CREATE OR REPLACE FUNCTION public.atlas_consume_verification_token(p_token_hash text)
     RETURNS uuid
     LANGUAGE sql
     SECURITY DEFINER
     SET search_path = pg_catalog, public
     AS $body$
       WITH deleted AS (
         DELETE FROM public.email_verification_tokens
         WHERE token_hash = p_token_hash AND length(p_token_hash) = 64
           AND expires_at > pg_catalog.now()
         RETURNING user_id
       )
       SELECT user_id FROM deleted LIMIT 1
     $body$`,
    "REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens() FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_replace_verification_token(uuid,text,timestamptz) FROM PUBLIC",
    "REVOKE ALL ON FUNCTION public.atlas_consume_verification_token(text) FROM PUBLIC"
  ]
};
