# ATLAS first-tranche review addendum

Source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Review method: read-only inspection of additional source files. No execution or deployment.

## Additional verified observations

### OMNIS tenant API — positive controls observed, not runtime certification

The inspected `merged/platform/omnis/api.py` includes:
- Exact-origin CORS parsing that rejects wildcard origins and URL paths.
- Tenant assistant endpoints that use a `tenant_identity` dependency and enforce tenant assistant capability checks.
- Conversation history lookup scoped by tenant and principal.
- Tenant usage consumption/rate-limit handling and tenant audit writes before message persistence.
- Tenant decision-rule endpoints that check explicit read/manage permissions.

The inspected OmniGPT client validates HTTPS and avoids embedding credentials in the URL; it holds the tenant credential in module memory and sends it in an Authorization header with a tenant UUID. This is a coherent initial boundary, but browser-side validation is not a security boundary. Server-side credential revocation, cross-tenant isolation, CORS deployment configuration, audit integrity, inference egress and prompt/data privacy still require independent tests. The inference base URL/key handling finding in the separate OMNIS security supplement remains an unresolved gate.

### Vantage-ARS migration runner — transactional lock is a positive control

The inspected `scripts/migrate.mjs` obtains a PostgreSQL advisory lock, applies each migration in a transaction, records applied migrations, and releases the lock. That reduces concurrent-run races. It still reads `DATABASE_URL` and applies migrations during the package's `build` script. The lock does not establish that the target database is staging, nor does it prevent a build with production credentials from migrating production. Keep credentials absent from build environments and move schema changes to an explicitly approved migration stage.

### Quantum Flow OS autonomous entry point — active daemon by design

The inspected `src/start-autonomous.ts` constructs the kernel, starts the dashboard server, constructs `AutonomousFlowDaemon`, and calls `daemon.start()`. It uses configurable `PORT` and `DAEMON_INTERVAL`, with a five-second default interval. This is not a passive dashboard. Do not launch this entry point as part of ATLAS startup. First inspect daemon capabilities, model/network calls, persistence, filesystem access, dashboard routes and stop/rollback behavior; if later approved, run it as a separately isolated worker with explicit operator activation.

## Updated tranche decisions

- **OMNIS + OmniGPT Web:** advance to a controlled contract-test stage only after inference egress, tenant isolation, key handling and privacy gates are closed. No production connection.
- **Vantage-ARS:** retain HOLD. Advisory locking is positive, but migration-on-build remains a release risk.
- **Quantum Flow OS:** retain QUARANTINED. Autonomous daemon entry point confirmed; dashboard and daemon must remain separate deployment choices.
- **Neural Sovereign:** retain BLOCKED pending comprehensive route and socket authorization.
- **Vantage Sentinel:** remains NOT REVIEWED; exact source path unresolved.

## Next acceptance tests

1. OMNIS: unauthenticated, expired, revoked and wrong-tenant credentials must fail; cross-tenant conversation IDs must not disclose existence or content; role/capability matrix must be tested.
2. OMNIS inference: reject arbitrary provider base URLs; allow only reviewed HTTPS egress destinations; test that prompts, history and credentials are never logged or sent to unapproved hosts.
3. Vantage-ARS: run migration plan only against a disposable staging database; prove build does not have a database credential; test rollback and concurrent migration behavior.
4. Quantum Flow OS: static review of daemon, dashboard handlers, external fetches, file writes and persistence before any sandbox execution.
5. Neural Sovereign: unauthenticated and cross-tenant negative tests for every route, WebSocket event and vector operation.

These are proposed acceptance tests, not tests already run.
