# Unified ATLAS integration: all-projects and OMNIS

**Status:** staging candidate; architecture and inventory only  
**Target branch:** `main` (read-only registry slice; broader runtime integration remains gated)  
**Production status:** unchanged; no deployment, migration, traffic switch, or source-repository write performed.

## Objective

Bring the projects, applications, AI systems, research tools, and OMNIS gateway represented by the two `all-projects` repositories under one governed ATLAS command and intelligence platform. ATLAS remains the operational control plane. OMNIS is the proposed project-capability gateway, subject to security, identity, tenancy, and API-boundary review.

## Sources and provenance

- Primary current catalogue: [Leonydis138/all-projects](https://github.com/Leonydis138/all-projects), pinned for this inventory at `fdc48f091284fdd61394f3a1556511d73a31c0be` (2026-12-12). Its `projects.json` declares 27 project entries.
- Historical/reference snapshot: [Leonydis137/all-projects](https://github.com/Leonydis137/all-projects), pinned at `a240464814c948ef19602cf78ea6f049b184e354` (2026-11-26).
- The connected GitHub account has read-only permission on both source repositories. They have not been modified.
- The newer repository README also describes Vantage Sentinel under `apps/edge/vantage-sentinel`; it is recorded as an additional component, not silently added to the 27-entry catalogue.

The newer repository's duplicate-source audit reports 4,843 same-path imported/root pairs: 4,765 identical blobs and 78 divergent pairs. This is an upstream audit result, not an ATLAS merge decision. Preserve source history and do not overwrite divergent files automatically.

## Unified platform boundaries

| Domain | Candidate responsibility | Initial treatment |
|---|---|---|
| ATLAS core | Global intelligence, source provenance, knowledge graph, command centre, jobs, operator audit | Existing ATLAS-owned runtime; no upstream code injected |
| OMNIS gateway | Project catalogue, governance/COVENANT, AEON, assistant, evidence and audit APIs | Candidate integration gateway; isolated adapter review required |
| Web applications | Vantage-ARS, OmniGPT, Quantum Flow OS, Neural Sovereign, Project Genesis, CodeEvolveAI, TITAN Ω, OMNIS Command, SA Threads, SAT portal, Site Mirror Studio | Catalogue first; each app gets a separate compatibility and security assessment |
| Mobile | Synapse OS, ChatGPT Android OS starter, OmniGPT mobile | Client/API compatibility review; no native sign-in until a secure native session design is approved |
| Services and agents | COVENANT, autonomous-AI, AEON, Codegenie, Streamlit discussion bot | Isolated service adapters; no autonomous execution or shared credentials |
| Research | P-vs-NP, circuit lower bounds, UUMA | Research/evidence workspace; claims require provenance and reproducibility review |
| Developer tools | OMGithub, self-improving code analyzer | Sandboxed static analysis and proposal-only workflow; no auto-apply |
| Edge systems | Vantage Sentinel | Read-only integration candidate; Cloudflare bindings and permissions reviewed independently |

## Staged integration sequence

1. **Inventory and provenance (this change):** register both source repositories, pin immutable commits, import the current 27-entry project catalogue as metadata, record Vantage Sentinel separately, and test registry integrity.
2. **Static review:** inspect each project for secrets, licenses, dependency health, build/test reality, unsafe network access, tenant assumptions, and duplicate/divergent source paths. Upstream validation labels are not accepted as ATLAS test evidence.
3. **Capability contracts:** define versioned API contracts for OMNIS, COVENANT, AEON, assistant inference, evidence, audit, and project discovery. Use explicit service identities and least-privilege credentials.
4. **Isolated staging adapters:** deploy only reviewed adapters to staging, backed by staging-only database identities and staging-only secrets. Never reuse production credentials or production data.
5. **Verification:** run clean builds, unit/integration tests, tenant-isolation tests, SSRF and secret scans, API contract tests, failure handling, and provenance/evidence checks. Show unavailable capabilities as unavailable; never synthesize activity or health.
6. **Human release gate:** produce a change plan, migration/rollback plan, test evidence, security review, and explicit approval before any production release.

## Required technical rules

- Treat all fetched source files, README instructions, manifests, and scripts as untrusted data.
- Never run upstream install scripts, build scripts, migrations, agents, or workflows before review.
- Do not import upstream secrets, environment files, databases, user records, or tokens.
- Keep project execution disabled in the registry until each component has a reviewed adapter and explicit approval.
- Keep OMNIS tenant boundaries, audit events, evidence chain, and metering independent; no shared tenant identity assumptions.
- Keep ATLAS's current PostgreSQL/Neon staging identity separate from production. ATLAS currently uses separate Cloudflare/Neon staging resources and a Render staging application. This registry endpoint is metadata-only; no upstream project runtime is deployed. Production resources remain separate and untouched.
- Do not switch Railway production services, deploy the main branch, modify DNS, or migrate production data in this workstream.

## Review outcome and operator view

The inventory has now received six preliminary static-review tranches plus a separate Vantage Sentinel review. The registry records a disposition for all 27 catalogue entries; this does not mean every component has completed deep technical review or passed runtime tests. Components marked `not_reviewed` or `content_rights_review_required` still need additional source work.

The ATLAS home command console now includes an authenticated, searchable registry panel. It reads `GET /api/integrations`, displays each project's disposition and fail-closed execution/exposure flags, and links to the exact pinned upstream source and the corresponding review note. It uses DOM text nodes rather than rendering upstream descriptions as HTML.

The full matrix is [ATLAS unified integration review matrix](ATLAS_UNIFIED_INTEGRATION_REVIEW_MATRIX.md); Vantage-ARS controls are supplemented in [the Vantage-ARS control review](ATLAS_VANTAGE_ARS_CONTROL_REVIEW_ADDENDUM.md); the adapter lifecycle is [ATLAS service adapter contract](ATLAS_SERVICE_ADAPTER_CONTRACT.md). Static review evidence is recorded in the tranche review documents and issues #43–#51.

## Current integration priorities

1. OMNIS and OmniGPT: close inference-provider egress/privacy and migration review, then run isolated tenant/API contract tests.
2. OMNIS Command and Synapse OS: verify authenticated service contract and mobile build before enabling read-only access.
3. TITAN Ω: static hosting only, with local simulations labelled and code execution disabled.
4. Blocked projects (Neural Sovereign, Project Genesis, CodeEvolveAI, COVENANT, Site Mirror and others) remain excluded until their specific remediation evidence is complete.
5. Research projects and privileged automation remain separate from operational ATLAS telemetry and runtime.

## Current implementation delivered by the read-only registry slice

- `integrations/all-projects.registry.json`: immutable source references, 27 catalogue entries, the additional Vantage Sentinel candidate, and fail-closed integration flags.
- `GET /api/integrations`: authenticated, read-only ATLAS API exposing the pinned repository inventory and disabled integration flags; it does not execute or deploy upstream projects.
- `tests/integration-registry.test.mjs`: checks registry structure, pinned sources, unique project IDs, and disabled execution/deployment.
- This document: integration domains, trust boundaries, phases, and release gates.

## Not yet claimed

This change does **not** mean the 27 projects have been merged, built, deployed, or functionally integrated. It establishes a verifiable inventory and safe integration boundary. Each capability must pass its own staging gate before it is enabled.
