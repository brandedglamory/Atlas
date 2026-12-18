# ATLAS project-by-project review — fourth tranche

Source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Method: static inspection of selected COVENANT API/auth/config/tests, CodeGenie Streamlit entry point and agent, SA Threads client, and Circuit Lower Bounds research UI. No code was executed.

## Executive decision

This tranche found multiple high-priority blockers:
- **COVENANT: BLOCKED** — the inspected API has unauthenticated evaluation/metrics endpoints, wildcard CORS with credentials, a hardcoded `admin/admin` login in a separate auth router, default placeholder signing secrets, and default database credentials. The auth router is not mounted in the inspected API entry point.
- **CodeGenie: BLOCKED** — its Streamlit entry point attempts to upgrade pip at import/startup, and its autonomous agent includes Python `eval` in generated code and calls a `safe_execute` helper. It also generates random sample data and random ML labels while presenting experiment/optimization results.
- **Circuit Lower Bounds Explorer: RESEARCH QUARANTINE** — its validation routine samples synthetic distributions with NumPy and hardcodes headline empirical metrics and claims in the UI. This is not an empirical proof or measured circuit-lower-bound result.
- **SA Threads: NOT READY FOR COMMERCE** — its product catalog is hardcoded sample data and Gemini calls are initiated from client-side code with `process.env.API_KEY`. This is not an authenticated commerce backend or a secure secret boundary.

## 1. COVENANT — BLOCKED

Inspected:
- `backend/src/covenant/api/main.py`
- `backend/src/covenant/api/auth_routes.py`
- `backend/src/covenant/api/admin_routes.py`
- `backend/src/covenant/config.py`
- `backend/tests/conftest.py`
- `backend/pyproject.toml`

Confirmed:
1. The main FastAPI entry point mounts CORS with `allow_origins=["*"]`, `allow_credentials=True`, and wildcard methods/headers.
2. `POST /api/v1/evaluate` and `GET /api/v1/metrics` have no authentication dependency in the inspected route definitions. The root and health routes also report static operational status/engine health without proving external dependencies.
3. A separate `auth_routes.py` implements login using literal username/password `admin/admin`; the file itself says this is simplified and should be database-backed in production.
4. The inspected `main.py` does not include or mount the auth router, so the existence of that module does not protect the exposed routes.
5. The config defaults include `CHANGE_ME_IN_PRODUCTION` for secret and JWT secret; a default PostgreSQL URL with username/password `covenant:covenant`; wildcard CORS origins with credentials; debug enabled; and host `0.0.0.0`.
6. The test configuration explicitly marks four known upstream test failures as non-strict xfails, including undefined names, a dict used as a hash key, and a mismatched constructor argument. These tests are not green passes.
7. The README makes extensive enterprise, throughput, uptime, HSM, post-quantum and compliance claims, but these are not substantiated by the inspected source/tests. Do not import these claims into ATLAS status panels.

Required:
- Do not run or expose the API.
- Replace hardcoded login with a reviewed identity provider; remove default credentials and fail startup if required secrets are missing/weak.
- Require authenticated principal and role/tenant authorization for evaluation, metrics and admin endpoints.
- Enforce exact CORS origins and safe credential policy.
- Remove development/debug defaults and embedded database credentials.
- Review engine behavior and any model/network/agent side effects.
- Reconcile xfailed tests; add auth, cross-tenant, authorization and configuration-negative tests.
- Verify all performance/compliance claims independently before displaying them.

## 2. CodeGenie — BLOCKED

Inspected:
- `services/codegenie/streamlit_app.py`
- `services/codegenie/autonomous_agent.py`
- `services/codegenie/requirements.txt`

Confirmed:
1. `streamlit_app.py` calls `subprocess.check_call([sys.executable, "-m", "pip", "install", "--upgrade", "pip"])` at module import/startup. This creates an unexpected package-management side effect in the runtime and should be removed from application code.
2. The autonomous agent's code-generation path invokes `self.security.safe_execute(code_solution, self.user_id)`. The inspected generated calculator example uses Python `eval(expression)`. The actual implementation of `safe_execute` must be reviewed; do not assume the name means sandboxed execution.
3. The Streamlit entry point enables network in its `EthicsGuard` instance and sends research queries to an external Semantic Scholar endpoint.
4. The application trains an ML model on random features and random labels and presents the result as an optimization prediction. SAT experiments generate random formulas. These are synthetic experiments and must be labelled as such; they are not real-world AI performance or benchmark evidence.
5. The Streamlit script references `subprocess`, `sys` and `os` in the inspected code without visible imports in that file; this may prevent startup or a later code path from running.

Required:
- No execution or dependency installation in ATLAS.
- Remove package installation from startup; use pinned lockfiles and reproducible builds.
- Inspect and replace `safe_execute` with a separately isolated job runner before any generated code can execute.
- Remove Python eval from generated code; use a safe expression parser for arithmetic.
- Make network access opt-in and domain-allowlisted; protect research queries and user data.
- Label random-data experiments explicitly; never present them as production performance.
- Add authentication, tenant isolation, rate limits and audit events before hosting.

## 3. Circuit Lower Bounds Explorer — RESEARCH QUARANTINE

Inspected `research/circuit-lower-bounds/app.py` and its bundled data/README:
- `run_test()` samples random values from NumPy distributions (exponential, beta, uniform) and calculates p-values from those generated samples.
- The Overview tab displays hardcoded values such as 18 configurations, statistical power 1.0, 9/9 independent passed and 0/9 dependent passed, plus a statement claiming perfect discrimination.
- The interface states a theorem-like lower-bound expression and says it provides a viable path toward P ≠ NP. Those statements are not established by the synthetic simulation.
- The UI generates PDF validation reports from these synthetic values.

Decision: do not present this as proof, a verified theorem, a benchmark or an independently validated research result. Keep it in a research sandbox; replace headline metrics with explicit “illustrative synthetic simulation” labels and link formal claims to peer-reviewed proofs or independently checkable derivations. Preserve provenance of any real experiments and raw data.

## 4. SA Threads — NOT READY FOR COMMERCE

Inspected `apps/web/sa-threads/services/geminiService.ts`, `App.tsx` and `constants.ts`:
- Product catalog is a hardcoded array of 12 sample products/prices and remote stock imagery; no live inventory or merchant feed was evidenced.
- Gemini SDK is initialized in client-side source with `process.env.API_KEY`. A browser bundle is not a safe place for a provider secret; route inference through a server-side proxy with quotas and abuse controls.
- AI smart/visual search sends product catalog descriptions and uploaded image content to Google GenAI. Document user notice, consent, retention and data handling.
- Checkout component/backend path was not verified in this pass. Do not imply that orders, stock, payments, delivery or refunds are operational.

Decision: treat as a UI prototype only. No real checkout, payment or inventory claims until a secure backend and verified merchant/catalogue data exist.

## Updated fourth-tranche decisions

| Project | Decision |
|---|---|
| COVENANT | **BLOCKED** — auth, secrets, CORS and default credentials |
| CodeGenie | **BLOCKED** — code execution and startup side effects |
| Circuit Lower Bounds | Research quarantine; synthetic validation is not proof |
| SA Threads | UI prototype only; no commerce readiness |

## Safety boundary

No source was executed, no package was installed, no API or database was contacted, no secrets were imported, no deployment performed and no upstream repository was written. This is a static review only.
