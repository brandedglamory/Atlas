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
        IF EXISTS (SELECT 1 FROM information_schema.table_privileges WHERE table_schema='public' AND grantee='authenticated')
           OR EXISTS (SELECT 1 FROM information_schema.sequence_privileges WHERE sequence_schema='public' AND grantee='authenticated')
           OR EXISTS (SELECT 1 FROM information_schema.routine_privileges WHERE specific_schema='public' AND grantee='authenticated')
           OR EXISTS (
             SELECT 1 FROM pg_catalog.pg_default_acl d
             CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) acl
             JOIN pg_catalog.pg_roles r ON r.oid=acl.grantee
             WHERE d.defaclrole='atlas_owner'::regrole AND r.rolname='authenticated'
           ) THEN
          RAISE EXCEPTION 'Authenticated role retains direct or default privileges on public objects';
        END IF;
      END IF;
    END;
    $blockexport const revokeAuthenticatedDefaultPrivilegesMigration = {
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

  ]
};
