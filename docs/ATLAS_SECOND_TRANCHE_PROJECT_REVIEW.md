# ATLAS project-by-project review — second tranche

Source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Method: read-only inspection of selected package manifests, server entry points and route/engine code. No code was executed. Findings are preliminary static observations.

## Executive decision

**Project Genesis and CodeEvolveAI are blocked from network exposure and ATLAS integration as active services.** The inspected routes contain unauthenticated code execution or data mutation surfaces. Project Genesis also starts its self-play loop during engine construction and reports a default 85% win rate when there are no recorded episodes. That default is not measured live activity and conflicts with ATLAS's no-fabricated-metrics requirement.

## 1. Project Genesis — BLOCKED

Inspected files:
- `apps/web/project-genesis/server.ts`
- `apps/web/project-genesis/server/engine.ts`
- `apps/web/project-genesis/server/sandbox.ts`

Observed blockers:
1. No authentication or authorization middleware is visible in the inspected Express server. The server binds to `0.0.0.0:3000`.
2. `POST /api/execute` passes caller-supplied code to `CodeSandbox.execute`. That function launches `python3 -c` with the supplied code and test code. A three-second process timeout and output cap are resource limits, not a security sandbox; the child process is not shown running inside an OS/container isolation boundary.
3. Other unauthenticated endpoints mutate reward-model feedback, optimizer state, memory graph, evolutionary state and self-play controls. `POST /api/selfplay/toggle`, `POST /api/selfplay/step` and `POST /api/tasks/run-all` can initiate background work and code generation/execution.
4. The `GenesisEngine` constructor calls `startSelfPlayLoop()`; merely constructing the engine starts a recurring autonomous loop. This must not occur as an implicit side effect of importing/starting the web service.
5. `getStats()` returns `win_rate: 85` when there are no episodes. This is a fabricated default, not a measured statistic. Remove the fallback; represent unavailable/insufficient data as null or an explicit unavailable state.
6. The package has no test script in its manifest; the upstream catalog lists no tests.

Required before reconsideration:
- Remove code execution from the public web process. If code execution is genuinely required, move it to a disposable isolated runner with no secrets, no production network, no host mounts, non-root identity, syscall/resource limits, per-job ephemeral filesystem and enforced egress denial.
- Require authenticated operator identity and explicit role/tenant authorization for every route; make code execution, self-play and state mutation operator-only.
- Default autonomous loops to off; require explicit operator activation and durable audit record.
- Remove fabricated metrics and distinguish measured, estimated, stale and unavailable data.
- Add abuse/rate/concurrency limits, structured schema validation, output redaction and security tests.
- Review model provider, memory persistence and retention before processing private data.

## 2. CodeEvolveAI — BLOCKED pending route authorization and privacy review

Inspected files:
- `apps/web/codeevolve-ai/server/index.ts`
- `apps/web/codeevolve-ai/server/routes.ts`
- `apps/web/codeevolve-ai/package.json`

Observed blockers:
1. The inspected `registerRoutes` defines analysis, research-paper upload/analysis, chat, code-sample, domain, paper, extraction, and knowledge endpoints without visible authentication/authorization middleware in that route module. Several endpoints create or mutate persistent records.
2. Research-paper analysis sends caller-provided content to an OpenAI-backed analysis helper, then stores the source paper and generated analysis in the configured storage layer. This creates privacy, data-retention and provider-egress requirements.
3. The server middleware logs serialized JSON API responses (truncated to 80 characters) for every `/api` route. Even short prefixes may contain sensitive user or model output; log only safe metadata and never response bodies.
4. The manifest contains a `db:push` command. Do not run schema push against shared or production databases; use reviewed, versioned migrations in a disposable staging database.
5. The package exposes build and TypeScript check scripts but no test script.

Required before reconsideration:
- Verify whether any external gateway supplies authentication; do not rely on that assumption. Enforce identity, authorization and tenant scoping at the application boundary.
- Add tenant-scoped storage access and cross-tenant negative tests for every read/write endpoint.
- Remove response-body logging; redact prompts, paper content, credentials and personal data.
- Document and constrain model-provider egress, data categories, retention and user consent.
- Replace ad hoc schema push with reviewed migration artifacts and explicit release approval.
- Add rate limits, request-size limits per endpoint, audit events and security tests.

## 3. AEON Engine — insufficient evidence

The inspected `main.py` only instantiates `AeonApp` and calls `app.run()`. This is not enough to determine network exposure, persistence, model access, authentication or execution behavior. Keep it unintegrated until the application implementation and configuration are reviewed.

## 4. Other second-tranche candidates

- Project Genesis: **BLOCKED** — unauthenticated code execution and autonomous side effects; fabricated fallback metric.
- CodeEvolveAI: **BLOCKED** — no route-level authorization visible in inspected routes; persistent data writes and provider-bound content; response-body logging.
- AEON Engine: **NOT REVIEWED** — entry point only; insufficient implementation evidence.
- COVENANT and Self-Improving Code Analyzer: **NOT REVIEWED** — selected guessed file paths did not resolve; no conclusions drawn.

## Architecture consequence for ATLAS

These findings reinforce the adapter/control-plane model. Project Genesis and CodeEvolveAI must not be mounted as trusted internal services. If their capabilities are retained, expose only reviewed, authenticated, narrow APIs; move any untrusted code execution into a separately hardened worker. ATLAS should ingest their project metadata and evidence, not their unrestricted execution surfaces.

## Evidence and limitations

- Static source inspection only; no runtime or dynamic tests, dependency scan, penetration test or deployment test was performed.
- No code was executed, no database was connected, no migrations or schema pushes were run, no credentials were read/imported, and no deployment or upstream write occurred.
- Absence of middleware in the inspected files is a blocker until the full deployment boundary is proven; this review does not claim there is no external gateway elsewhere.
- The upstream catalog's validation claims are not ATLAS validation results.
