# Vantage-ARS control review addendum

Source snapshot: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`
Method: read-only source inspection of cron route, `runOfficeCron`, founder middleware, governor, delegation evaluator, approval UI, financial invariants and public-repository scheduler workflow. No production URL was contacted and no scheduler/workflow was run.

## Verified positive controls (source-level only)

1. **Founder actions are founder-gated.** `founderMiddleware` resolves the session through the server auth verifier, asserts same-site request isolation, and compares the authenticated email with the configured founder identity. Founder-only server functions apply this middleware.
2. **Cron is separately authenticated.** `runOfficeCron` requires a configured `CRON_SECRET` of at least 16 characters, compares it using a constant-time character loop, and refuses to run unless `AUTONOMY=on`.
3. **Autonomy is not enabled by default in the code path.** The scheduled route returns “Autonomy is off” when the environment flag is not enabled. A successful authenticated cron request may arm the self-scheduler only on a persistent server.
4. **The governor applies hard blocks before delegation.** The inspected implementation checks halt state, instruction-override/shutdown-resistance patterns, human-dignity and non-discrimination rules, and other absolute gates before evaluating a standing delegation.
5. **Delegation is bounded.** The evaluator checks active/revoked/paused state, action allowlist, per-action amount cap, daily/monthly counts, offered rate IDs, accepted-quote requirements, customer-contact provenance and explicit customer-mail permission. Delegation does not override the hard blocks.
6. **Financial invariants are explicit.** Quote snapshots are used for invoice amounts; one-off invoices and receipts have uniqueness controls; a receipt must name one issued invoice and match its exact full amount; partial/unmatched/underfunded payments do not settle the invoice. External bank/provider reconciliation and VAT/legal correctness are not established by source review.
7. **Founder approvals are visible and reasoned.** The approvals UI blocks approval until required constitutional reasoning questions are completed; the audit page checks the hash-chain head. These are source-level controls, not runtime proof.

## Confirmed information-exposure issue

The upstream `office-scheduler.yml` runs in a public source repository and calls the production `/api/cron/floor` endpoint using `CRON_SECRET`. It writes the complete HTTP response to the GitHub Actions log with `cat response.txt` and also appends the complete response to the job summary.

The inspected `runOfficeCron` response contains more than a success code: it includes planned/executed/escalated/blocked/failed counts, per-duty `ran` entries with owner and note fields, and a free-form detail string. If those fields contain internal operational or customer context, they become visible to anyone who can read the public repository's Actions logs/summaries.

Required remediation:
- Do not print the raw response body or append it wholesale to the GitHub Step Summary.
- Parse only the HTTP status and a minimal allowlisted, non-sensitive result code; do not output duty notes, customer identifiers, task content, detail strings or internal counts unless separately classified as public.
- Prefer a generic “tick completed/failed” status and a private operator dashboard for detailed run results.
- Review historical Actions logs/summaries and restrict/delete exposed artifacts where policy and platform controls permit.
- Add a workflow test that rejects raw response-body logging and a server contract test that classifies response fields.

## Current disposition

Vantage-ARS remains **production-sensitive and excluded from ATLAS workflows**. Its founder/governor/delegation design has substantive source-level safeguards, but the production deployment/scheduler workflows must remain separate from ATLAS, and the public workflow-log disclosure must be corrected before any ATLAS read-only integration is considered.

No workflow, cron endpoint, database, production site, Cloudflare resource or secret was accessed or modified.
