# ATLAS Recursive Intelligence: Operational Integration

## Persistent ledger and isolation
Migration 15 adds tenant-owned cycles, append-only hash-chain iterations, preregistered experiments, specialist-agent task mappings, frozen benchmark runs, gate certificates, publication records and independent replications. Every table has RLS. The application read role receives SELECT only; the dedicated queue capability receives scoped writes after transaction-local tenant identity is set. No anon/authenticated grants are added.

## Formal proof boundary
`lean/AtlasProofs.lean` defines the immutable mutation targets, the four mandatory promotion gates and the candidate ceiling. The CI workflow compiles the proof file using Lean 4.19.0. The Lean model proves these structural obligations; it is not a proof of the entire TypeScript runtime or external statistical assumptions. Runtime G1 must be produced by a verifier that checks the certificate against the exact specification digest.

## Authenticated API
All routes are mounted behind the existing ATLAS cookie-session lookup, origin validation and role policy:
- `GET/POST /api/intelligence/cycles`
- `GET /api/intelligence/cycles/:id/iterations` (verifies the persisted hash chain and head)
- `POST /api/intelligence/cycles/:id/iterations` (serialized append under a cycle row lock)
- `POST /api/intelligence/cycles/:id/certificates` (G1/G2; requires injected formal/property verifiers)
- `POST /api/intelligence/cycles/:id/benchmarks` (G3; requires the pinned independent benchmark runner)
- `POST /api/intelligence/cycles/:id/selection-evidence` (G4; requires `ATLAS_STATISTICAL_EVIDENCE_PUBLIC_KEY` and a signed evidence payload)
- `GET/POST /api/intelligence/experiments`
- `GET /api/intelligence/experiments/:id/agents`
- `POST /api/intelligence/experiments/:id/publications`
- `POST /api/intelligence/publications/:id/replications`

The experiment endpoint preregisters a hypothesis and dispatches four role-specific durable agent jobs: hypothesis, methods, critic and replication. The existing ATLAS monitor worker claims these jobs, executes the available research/analysis/knowledge agents, and synchronizes task and experiment status back to the ledger. These agents create research plans and evidence synthesis. They do not execute physical experiments. Wet-lab or instrument execution requires a separately authenticated laboratory adapter.

## Independent verification
The frozen benchmark adapter binds evaluator and dataset SHA-256 digests and runs baseline, candidate and ablation conditions. The selection adapter uses predeclared alpha spending `alpha_i = alpha_total / (i(i+1))`; its infinite sum is alpha_total. The API accepts G4 only when an external verifier signs the exact p-value, candidate index, method digest and preregistered null. The public key is configured through `ATLAS_STATISTICAL_EVIDENCE_PUBLIC_KEY`; without it, G4 returns 503 and cannot be promoted. Publication and replication endpoints require signed evidence under `ATLAS_SCIENTIFIC_EVIDENCE_PUBLIC_KEY` and the server-owned `ATLAS_RESEARCH_LOOP_EVALUATOR_ID`; a client cannot nominate its own loop identity. A new publication is recorded as pending; only a separately signed replication using a distinct evaluator and dataset can mark it independently replicated. The verifier still relies on the external method producing valid conditional p-values.

## Publication and replication
Publication records require hypothesis, methods, experiment-code digest, dataset digest, optional proof digest, replication instructions and an evaluator outside the modification loop. Replication records require a distinct evaluator, dataset digest, outcome and evidence digest. A replicated outcome is stored distinctly from a pending or failed replication.

## Staging
Migration and code are first exercised on the isolated Neon branch `atlas-recursive-intelligence-staging`. Do not point the shared staging app at that branch until its full environment configuration is transferred and verified. The current Render service is on the free plan with automatic deployment disabled; deployment is a separate, explicit staging operation and must not change production.


## Staging acceptance boundary
The disposable Neon branch was provisioned separately from the shared staging branch and advanced to schema migration 15. Eight ledger tables, 24 tenant/backup policies, API read-only grants, queue-writer insert/update grants and backup-reader read grants were checked. The queue writer has no UPDATE/DELETE privilege on the append-only iteration table. This validates the schema and ACLs on the disposable branch; it is not evidence that the Render application has been deployed or that the full API has passed end-to-end acceptance.

The Render staging service remains on its existing free plan and main branch. It is not switched to a new database or deployed from this feature branch until the GitHub validation and Lean proof workflows pass and the staging environment's connection configuration is verified.


The formal-certificate and property-certificate routes require trusted server-injected Lean and property verifiers. The benchmark route requires a trusted server-injected frozen evaluator. These adapters are deliberately fail-closed and currently return 503 when their verifier/runner is not configured; the implementation does not manufacture certificates from caller-supplied scores.
