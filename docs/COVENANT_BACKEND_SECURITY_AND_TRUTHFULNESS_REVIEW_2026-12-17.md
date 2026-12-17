# COVENANT backend security and truthfulness review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: static source review only. No Python module was imported or executed, no database was connected, no secret was read, and no upstream service was deployed.

## Critical authentication and authorization defects

1. **Hardcoded administrator credentials.** `covenant/api/auth_routes.py` issues a JWT when the submitted username and password are both the literal values `admin`. It does not verify a password hash or user record in the database.
2. **JWT signing defaults are known placeholders.** `covenant/utils/config.py` defaults `JWT_SECRET` to `jwt-secret-change-me` and `SECRET_KEY` to `change-me-in-production`. No startup check rejects these values.
3. **The issued token is not enforced.** The visible `/evaluate`, `/metrics`, `/compliance/report`, admin and enterprise routes do not declare an authentication dependency. The OAuth2 bearer scheme is defined in the auth module but is not applied to these route handlers.
4. **Admin routes are unauthenticated.** `admin_routes.py` exposes system health and `POST /cache/clear` without a current-user or admin-role dependency. The cache endpoint only returns a success-shaped response; no cache operation is implemented in the inspected function.
5. **Enterprise routes are unauthenticated.** `enterprise_routes.py` exposes bundle loading/listing and analytics without identity, role or tenant checks.
6. **The alternate v4 API is openly exposed.** `covenant/api/ultimate_api.py` configures CORS with `allow_origins=["*"]` and `allow_credentials=True`. Its GraphQL router, WebSocket evaluation endpoint, REST evaluation endpoint and metrics mount have no authentication dependency in the inspected source.
7. **No tenant isolation is enforced.** The visible API routes do not derive tenant identity from a verified principal, scope data access to a tenant, or enforce object-level authorization.

These are deployment-blocking issues. The default admin/admin login and unauthenticated routes make the service unsafe to expose.

## Configuration and secret-handling defects

- The example environment file includes a default database username/password, placeholder signing secret, `DEBUG=true`, and optional provider-key placeholders. These are examples, not verified live secrets, but they must never be used as deployment values.
- `utils/config.py` defaults the database URL to a known local username/password, `DEBUG=True`, SQLAlchemy SQL echo through that debug flag, and `ALLOWED_HOSTS=["*"]`.
- A second configuration system in `covenant/config.py` has separate placeholder signing secrets, a default database URL, `debug=True`, wildcard CORS origins and credentials enabled. `main.py` imports the v3 `utils.config`, while `ultimate_api.py` imports the separate v4 `covenant.config`.
- The two app entrypoints therefore have divergent security defaults. There is no single fail-closed production configuration contract.
- The main app's TrustedHost middleware is configured from `ALLOWED_HOSTS`, whose default is wildcard.
- The readiness endpoint returns `str(e)` to the client on database failure, which can disclose internal connection details.

## Runtime and correctness defects

1. `main.py` uses `datetime.utcnow()` in `/health` without importing `datetime`.
2. `main.py` uses SQLAlchemy `text("SELECT 1")` in `/health/ready` without importing `text`.
3. The database `init_db()` function only executes `SELECT 1`; it does not apply migrations or create/verify the application schema. Startup can log “Database initialized” without proving schema readiness.
4. The core `/evaluate` route creates a new constitutional engine on every request instead of using the engine stored on application state during lifespan startup.
5. The request model uses a mutable list default for `constraints`; use a Pydantic `Field(default_factory=list)`.
6. The current requirements file and the duplicated `merged/sources` requirements file disagree on the FastAPI pin (0.165.0 versus 0.129.0). There is no single canonical dependency lock for the merged service.
7. The expected `backend/tests/test_auth.py` and `backend/tests/test_api.py` paths were not found during this review. The complete test inventory and all xfailed tests still need an evidence-backed disposition.

## Fabricated or simulated enterprise/AI claims

- `enterprise_routes.py` returns fixed analytics values for total evaluations, compliance score, latency and uptime. These are hardcoded constants, not measured metrics. They must never be presented as real telemetry.
- The cache-clear route returns `{"status":"cleared"}` without clearing a cache.
- `NeuralSymbolicReasoner` sets `self.model = None`; its `_neural_forward` method explicitly simulates a neural pass with a fixed base score and hand-written adjustments.
- `CausalInferenceEngine` uses random sampling and a fixed confidence value rather than a validated causal model.
- The quantum optimizer contains demo-limited behavior. The names “neural”, “causal”, “quantum”, “zero-trust” and “enterprise” are not proof that those capabilities are implemented or independently validated.

All simulated values and placeholder methods must be labelled as such or removed from operational dashboards and claims.

## Required remediation before any isolated test deployment

1. Remove hardcoded `admin/admin`; implement database-backed identity verification with Argon2id/bcrypt, account lifecycle, MFA and secure password reset.
2. Reject startup when signing/encryption keys are absent, short, default, or equal to known placeholders. Use a secret manager and separate development/staging/production keys.
3. Consolidate to one configuration system. Require explicit non-wildcard CORS origins and exact allowed hosts in every deployable environment; disable debug and SQL echo outside local development.
4. Add one reviewed authentication dependency and enforce it on every non-public route. Add role checks for admin functions and tenant/object-level authorization for every data operation.
5. Remove or protect unauthenticated GraphQL, WebSocket, metrics, evaluation, bundle and admin routes. Add rate limits, payload limits, WebSocket origin checks and connection quotas.
6. Replace hardcoded analytics with provenance-backed metrics or remove them. Never return success for a no-op cache operation.
7. Fix missing imports, engine lifecycle, Pydantic defaults, database migrations and dependency drift.
8. Add tests for wrong/default credentials, invalid/expired/revoked JWTs, missing auth, wrong roles, cross-tenant reads/writes, wildcard CORS, untrusted hosts, oversized requests, WebSocket origin, metrics exposure and startup with placeholder secrets.
9. Label all simulated neural/causal/quantum components and hardcoded scores. Do not expose them as verified AI safety or compliance decisions.
10. Run dependency/SBOM/licence scanning, SAST, secret scanning and an independent security review before even an isolated staging promotion.

## ATLAS disposition

COVENANT remains **blocked** and must not be deployed, exposed through the ATLAS gateway, or granted shared credentials. The hardcoded administrator login, unprotected routes, default signing secrets, wildcard alternate API and fabricated metrics are critical blockers. No code, database, secret or upstream deployment was changed during this review.
