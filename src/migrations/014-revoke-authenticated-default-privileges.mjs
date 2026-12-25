export const revokeAuthenticatedDefaultPrivilegesMigration = {
  version: 14,
  name: "revoke_authenticated_default_privileges",
  statements: [
    `DO $block$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE 'REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM authenticated';
        EXECUTE 'REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM authenticated';
        EXECUTE 'REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM authenticated';
      END IF;
    END;
    $block$`,
    `DO $block$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
         AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'atlas_owner') THEN
        EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated';
        EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated';
        EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE atlas_owner IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM authenticated';
      END IF;
    END;
    $block$`
  ]
};
