# ATLAS service adapter contract

Status: design contract for isolated staging; not an enablement of any upstream service.

## 1. Trust boundary

ATLAS is the control plane. Every upstream application, AI system, research tool, and automation engine is an untrusted, independently versioned component. An adapter is the only supported route between ATLAS and a component.

An adapter must not:
- Import an upstream database connection or credential.
- Trust a tenant ID supplied by the browser without verifying it against the authenticated principal.
- Accept an arbitrary upstream URL or redirect credentials to another origin.
- Execute source code, shell commands, migrations, agent tasks, or workflow files as a side effect of discovery.
- Convert missing health/source data into a successful/healthy state.
- Claim an upstream README validation value as an ATLAS test result.

## 2. Minimum adapter metadata

Every adapter registration must declare:
- Stable `service_id` matching one reviewed registry ID.
- Adapter contract version and pinned source repository/commit.
- Environment (`local`, `staging`, or `production`) and an explicit audience.
- Health state (`operational`, `degraded`, `unavailable`, or `blocked`) with observation timestamp and evidence source.
- Capabilities, each tagged `read`, `write`, or `execute`.
- Data classification, tenant scope, retention period and external processor disclosure.
- Required permissions and whether human approval is mandatory.
- Last successful contract test, test artifact reference and reviewer approval.

Unknown, absent, stale, invalid or unverified metadata must fail closed.

## 3. Capability policy

| Capability class | Default | Enablement gate |
|---|---|---|
| Discovery/catalogue | Read-only | Pinned provenance and authenticated registry access |
| Health/status | Read-only | Authenticated service identity; real source timestamp; no secret disclosure |
| Evidence retrieval | Read-only | Tenant authorization, provenance and retention rules |
| Proposal creation | Write | Tenant authorization, audit record and human review |
| Data mutation | Disabled | Explicit approval, idempotency key, scoped service identity and rollback |
| Code execution / autonomous agent | Disabled | Separate disposable runner, no production credentials, deny-by-default egress, resource limits, human approval and immutable evidence |
| Deployment / migration / billing / customer communication | Disabled | Separate product-specific release process; never enabled by registry discovery |

A capability marked `execute` cannot be enabled merely because a component reports itself healthy.

## 4. Request contract

Every adapter request must carry:
- Authenticated ATLAS principal context, established server-side.
- Tenant ID derived/verified server-side, not trusted from request body.
- Audience-scoped, short-lived service credential.
- Correlation/request ID.
- Idempotency key for any write.
- Explicit operation and bounded payload schema.

Adapters must reject expired/revoked credentials, wrong audience, cross-tenant object IDs, unexpected content types, oversized bodies and unsupported contract versions.

## 5. Response contract

Every response must include:
- `service_id`, `contract_version`, `request_id`.
- `status` and `observed_at`.
- `source` and source timestamp when the response contains external evidence.
- `data` only when the source returned valid data.
- `error` with a stable machine-readable code when unavailable or rejected.

Do not include credentials, raw environment variables, private provider responses, internal host paths or unredacted customer records in errors or health output.

## 6. Audit and evidence

For every write or privileged read, record:
- Principal, tenant, service, capability and decision.
- Policy result and human approver where applicable.
- Request/correlation ID, idempotency key and source commit.
- Timestamp, result status and evidence reference.
- Redacted reason for rejection or failure.

Audit evidence must be append-only at the application boundary and verifiable independently of the service being audited.

## 7. Lifecycle

1. **Catalogued:** metadata only; execution and exposure off.
2. **Reviewed:** static review and provenance recorded.
3. **Contract-tested:** tests pass against isolated staging fixtures.
4. **Staging-enabled:** only the explicitly approved capabilities are enabled in isolated staging.
5. **Production-proposed:** a release plan, migration/rollback plan, privacy/security review and evidence bundle exist.
6. **Production-approved:** a separate human decision authorizes a specific version and capability set.

A new upstream commit returns the component to review-required until the diff and dependency changes are assessed. A failing test, revoked credential, source compromise or audit-chain failure automatically blocks the adapter.

## 8. Initial ATLAS integration order

1. Registry and operator-console read view (implemented on the isolated branch).
2. OMNIS and OmniGPT API contract tests; no inference egress until provider restrictions pass.
3. Synapse mobile read-only contract tests.
4. TITAN Ω static hosting with code execution disabled and local simulation labels.
5. Other web/service adapters only after their project-specific blockers are resolved.
6. Autonomous agents, code execution, crawling, production office actions and privileged automation remain disabled pending dedicated review.

This contract is an architecture requirement. It does not mean the adapters or lifecycle enforcement are already implemented.
