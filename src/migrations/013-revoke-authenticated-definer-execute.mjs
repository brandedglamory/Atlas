export const revokeAuthenticatedDefinerExecuteMigration = {
  version: 13,
  name: "revoke_authenticated_definer_execute",
  statements: [
    `DO $block$ BEGIN IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.atlas_cleanup_expired_verification_tokens(), public.atlas_replace_verification_token(uuid,text,timestamptz), public.atlas_consume_verification_token(text), public.atlas_delete_session_by_token_hash(text), public.atlas_revoke_other_sessions(uuid,text), public.atlas_revoke_user_sessions(uuid), public.atlas_delete_own_account(uuid), public.atlas_delete_own_watchlist(uuid), public.atlas_delete_own_monitor(uuid) FROM authenticated'; END IF; END; $block$`
  ]
};
