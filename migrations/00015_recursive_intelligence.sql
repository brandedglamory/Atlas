-- ATLAS migration 15: persistent recursive-intelligence and scientific-discovery ledger.
-- Apply through the versioned migration runner. Tables are tenant-scoped and not exposed to anon/authenticated.
BEGIN;
CREATE TABLE IF NOT EXISTS public.intelligence_cycles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 hypothesis text NOT NULL CHECK(length(trim(hypothesis)) BETWEEN 1 AND 4000),
 evaluator_id text NOT NULL CHECK(length(trim(evaluator_id)) BETWEEN 1 AND 160),
 evaluator_digest text NOT NULL CHECK(evaluator_digest ~ '^[a-f0-9]{64}$'),
 acceptance_suite jsonb NOT NULL CHECK(jsonb_typeof(acceptance_suite)='array'),
 invariants jsonb NOT NULL CHECK(jsonb_typeof(invariants)='array'),
 status text NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','verifying','promoted','rejected','rolled_back')),
 checkpoint_ref text, chain_head text CHECK(chain_head IS NULL OR chain_head ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS intelligence_cycles_user_created_idx ON public.intelligence_cycles(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.intelligence_iterations (
 id bigserial PRIMARY KEY, cycle_id uuid NOT NULL REFERENCES public.intelligence_cycles(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 candidate_id text NOT NULL CHECK(length(candidate_id) BETWEEN 1 AND 160),
 event text NOT NULL CHECK(length(event) BETWEEN 1 AND 80),
 decision text NOT NULL CHECK(decision IN ('pending','eligible','rejected','promoted','rolled_back')),
 payload jsonb NOT NULL DEFAULT '{}'::jsonb, previous_hash text,
 entry_hash text NOT NULL UNIQUE CHECK(entry_hash ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS intelligence_iterations_cycle_idx ON public.intelligence_iterations(cycle_id,id);
CREATE TABLE IF NOT EXISTS public.research_experiments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 hypothesis text NOT NULL CHECK(length(trim(hypothesis)) BETWEEN 1 AND 4000),
 preregistration jsonb NOT NULL CHECK(jsonb_typeof(preregistration)='object'),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','cancelled','awaiting_replication')),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS research_experiments_user_created_idx ON public.research_experiments(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.research_agent_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), experiment_id uuid NOT NULL REFERENCES public.research_experiments(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 agent_role text NOT NULL CHECK(agent_role IN ('hypothesis','methods','critic','replication')),
 job_id uuid REFERENCES public.agent_jobs(id) ON DELETE SET NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed')),
 result jsonb, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 UNIQUE(experiment_id,agent_role)
);
CREATE INDEX IF NOT EXISTS research_agent_tasks_experiment_idx ON public.research_agent_tasks(experiment_id,created_at);
CREATE TABLE IF NOT EXISTS public.intelligence_benchmark_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cycle_id uuid NOT NULL REFERENCES public.intelligence_cycles(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE, candidate_id text NOT NULL, evaluator_id text NOT NULL,
 evaluator_digest text NOT NULL CHECK(evaluator_digest ~ '^[a-f0-9]{64}$'),
 dataset_digest text NOT NULL CHECK(dataset_digest ~ '^[a-f0-9]{64}$'),
 baseline_score double precision NOT NULL, candidate_score double precision NOT NULL, ablation_score double precision,
 minimum_gain double precision NOT NULL DEFAULT 0.01 CHECK(minimum_gain BETWEEN 0 AND 1),
 verified boolean NOT NULL DEFAULT false, evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.intelligence_certificates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cycle_id uuid NOT NULL REFERENCES public.intelligence_cycles(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE, candidate_id text NOT NULL,
 gate_id text NOT NULL CHECK(gate_id IN ('G1_FORMAL','G2_PROPERTIES','G3_FROZEN_BENCHMARK','G4_SELECTION_ERROR')),
 certificate_digest text NOT NULL CHECK(certificate_digest ~ '^[a-f0-9]{64}$'), payload jsonb NOT NULL,
 verifier_id text NOT NULL, verified_at timestamptz NOT NULL DEFAULT now(), UNIQUE(cycle_id,candidate_id,gate_id)
);
CREATE TABLE IF NOT EXISTS public.scientific_publications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), experiment_id uuid NOT NULL REFERENCES public.research_experiments(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE, title text NOT NULL, hypothesis text NOT NULL, methods text NOT NULL,
 experiment_code_digest text NOT NULL CHECK(experiment_code_digest ~ '^[a-f0-9]{64}$'),
 dataset_digest text NOT NULL CHECK(dataset_digest ~ '^[a-f0-9]{64}$'),
 proof_certificate_digest text CHECK(proof_certificate_digest IS NULL OR proof_certificate_digest ~ '^[a-f0-9]{64}$'),
 replication_instructions text NOT NULL, independent_evaluator_id text NOT NULL,
 replication_status text NOT NULL DEFAULT 'pending_external_replication' CHECK(replication_status IN ('pending_external_replication','independently_replicated','replication_failed')),
 published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.scientific_replications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), publication_id uuid NOT NULL REFERENCES public.scientific_publications(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE, evaluator_id text NOT NULL,
 dataset_digest text NOT NULL CHECK(dataset_digest ~ '^[a-f0-9]{64}$'),
 outcome text NOT NULL CHECK(outcome IN ('replicated','not_replicated','inconclusive')),
 evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scientific_replications_publication_idx ON public.scientific_replications(publication_id,created_at DESC);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['intelligence_cycles','intelligence_iterations','research_experiments','research_agent_tasks','intelligence_benchmark_runs','intelligence_certificates','scientific_publications','scientific_replications'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',t);
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated',t); END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon',t); END IF;
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO atlas_api_runtime USING (user_id = nullif(current_setting(''atlas.user_id'',true),'''')::uuid)',t||'_api_select',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO atlas_queue_writer USING (user_id = nullif(current_setting(''atlas.user_id'',true),'''')::uuid) WITH CHECK (user_id = nullif(current_setting(''atlas.user_id'',true),'''')::uuid)',t||'_queue_tenant',t);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO atlas_api_runtime,atlas_queue_runtime,atlas_queue_writer;
GRANT SELECT ON public.intelligence_cycles,public.intelligence_iterations,public.research_experiments,public.research_agent_tasks,public.intelligence_benchmark_runs,public.intelligence_certificates,public.scientific_publications,public.scientific_replications TO atlas_api_runtime;
GRANT SELECT,INSERT,UPDATE ON public.intelligence_cycles,public.research_experiments,public.research_agent_tasks,public.intelligence_benchmark_runs,public.intelligence_certificates,public.scientific_publications,public.scientific_replications TO atlas_queue_writer;
GRANT SELECT,INSERT ON public.intelligence_iterations TO atlas_queue_writer;
COMMIT;
