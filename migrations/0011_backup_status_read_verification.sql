DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='atlas_backup_status_writer') THEN
    EXECUTE 'GRANT SELECT ON TABLE public.backup_runs TO atlas_backup_status_writer';
  END IF;
END
$$;
