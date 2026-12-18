# ATLAS project-by-project review — fifth tranche

Source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Method: static inspection of selected mobile, chatbot, research and utility project files. No code was executed.

## Executive decisions

- **Discussion Bot:** educational starter only; not an ATLAS multi-tenant assistant. It accepts a user-supplied OpenAI key and sends conversation history to OpenAI.
- **OmniGPT Mobile:** NOT REVIEWED beyond README; no package manifest at the expected nested path and insufficient source evidence. Do not build from assumptions.
- **ChatGPT Android OS:** BLOCKED as a product integration; README instructs developers to put an OpenAI API key in source, and current files are only a minimal Retrofit API interface/request-response starter. No secure key handling or complete product was evidenced.
- **Self-Improving Code Analyzer:** current source path is a small math utility library with four unit tests, not an autonomous code analyzer. Do not market or integrate it under the broader capability claim without locating and reviewing the actual v14 implementation.
- **Hybrid SAT Solver Portal:** static presentation only; its performance JSON contains fixed values for Solver A-E and Set 1-12 with no provenance or measurement metadata. Treat all values as unverified sample data.
- **GCD-PvsNP:** research repository contains a Git bundle and Sage/Macaulay2 scripts, but no verified theorem or test evidence was reviewed. Research-only.
- **Portfolio:** README calls it private/confidential, but `restricted/index.html` is just a static “Access Restricted” page. A static page is not access control; never publish actual confidential material under a public static host.
- **Jacobs Bay site:** static site/archive with drafts and mirrored domain content. Review content ownership, currentness, third-party assets and privacy before public hosting; no deployment approval.

## 1. ChatGPT Android OS — BLOCKED

Inspected README and `ChatGPTApi.kt`:
- README explicitly tells developers to add the OpenAI API key to the `ChatGPTApi` source file.
- The interface defines an Authorization header and Retrofit POST to `completions`; this is not a secure secret-management pattern for a distributed mobile app.
- The inspected manifest path is empty and no complete authentication, session, conversation persistence or tenant architecture was evidenced.

Required:
- Do not ship a provider key in the app or source tree.
- Route inference through a server-side gateway with user authentication, quotas, abuse protection and audit controls.
- Complete the app manifest/build configuration and verify Android permissions, network security and storage.
- Add tests and dependency provenance before reconsideration.

## 2. Discussion Bot — starter only

Inspected Streamlit app:
- User supplies their own OpenAI API key through a password input.
- Conversation messages are stored in Streamlit session state and sent to OpenAI's GPT-3.5 chat completion endpoint.
- No ATLAS identity, tenant isolation, server-side usage quota, moderation policy or retention policy is evidenced.

Decision: keep as a sample/tutorial, not an ATLAS production assistant. If reused, use the governed OMNIS assistant API and never ask users to paste provider keys into a shared operator app.

## 3. Self-Improving Code Analyzer — catalog/path mismatch

Inspected `mathlib_core/mathlib.py`, `setup.py`, and `tests/test_mathlib.py`:
- The current source path contains a small deterministic math library (GCD, LCM, primality, factorial) and four tests.
- It does not evidence an autonomous code analyzer or self-improvement engine.
- The project README calls it v14, but the inspected tree has no v14 analyzer implementation.

Decision: retain as a small utility/test package only. Resolve the catalog/source provenance mismatch before any feature claims.

## 4. Hybrid SAT Solver Portal — unverified data

Inspected `data/performance-data.json` and `service-worker.js`:
- The JSON contains fixed solver names and numeric performance arrays without source, machine, run ID, date, solver version, benchmark corpus or reproducibility metadata.
- The service worker caches this JSON as a static asset.
- The README points to a placeholder GitHub Pages URL.

Decision: static demo only. Do not display these values as live benchmarks. Any real benchmark must include reproducible run artifacts, machine/runtime details, raw inputs, solver versions and independent reruns.

## 5. GCD-PvsNP — research-only

The reviewed docs describe SageMath and Macaulay2 scripts and characterize the work as a framework for resolving P vs NP. No formal proof verification or reproducible test suite was performed in this tranche. Keep as research material, clearly label conjectures and claims, and do not present it as a solution to P vs NP.

## 6. Portfolio and Jacobs Bay site

- Portfolio README states “Private and confidential.” The `restricted` page is only static HTML and provides no access control. If deployed publicly, its path is public like any other static file. Do not include confidential files in a public build.
- Jacobs Bay site includes mirrored domain content, drafts, a log file and third-party Trustindex assets. Check owner authorization, personal data, third-party terms, asset rights and whether archived content is current before hosting.

## Updated fifth-tranche decisions

| Project | Decision |
|---|---|
| ChatGPT Android OS | **BLOCKED** — provider key in source instructions; incomplete starter |
| Discussion Bot | Tutorial/sample only |
| OmniGPT Mobile | Not reviewed; insufficient source |
| Self-Improving Code Analyzer | Utility only; catalog mismatch |
| Hybrid SAT Solver Portal | Static demo; metrics unverified |
| GCD-PvsNP | Research-only |
| Portfolio | Public static hosting only after confidential-content exclusion |
| Jacobs Bay site | Content/rights/privacy review before hosting |

## Safety boundary

No code was executed, no package installed, no provider API contacted, no secrets imported, no production resource changed, and no deployment or upstream repository write occurred.
