# Vantage-ARS public scheduler output redaction plan

Date: 2026-12-17

Status: remediation specification only. This document does not modify or authorize changes to the Vantage-ARS upstream repository, its production scheduler, endpoint, credentials, or deployment.

## Evidence basis

The ATLAS source review addendum records that the public-repository `office-scheduler.yml` calls the production `/api/cron/floor` endpoint and currently writes the complete response body to both the Actions log and job summary. The reviewed response shape includes operational counts, per-duty owner/note entries, and a free-form detail field.

This is a static-review finding. No production endpoint or workflow was contacted or executed for this plan.

## Required output contract

The public workflow must not print or publish the raw response body, response headers, request URL with query parameters, request payload, or credential-bearing values.

The only public outcome should be one of these fixed strings:

- `Scheduler check completed.`
- `Scheduler check failed (HTTP status: <3-digit status>).`

The workflow must not publish response-derived counts, duty identifiers, owner names, notes, customer information, task content, free-form detail, stack traces, or provider payloads. If the HTTP status is outside the success range, fail the job after emitting the fixed failure string. Do not include the response body in the failure message.

## Implementation requirements for the upstream owner

1. Keep the production scheduler and its credentials in the upstream repository only; never copy them into ATLAS.
2. Capture the HTTP status separately from the response body.
3. Discard the response body without printing it. If parsing is needed for a machine check, parse only a documented fixed enum field and reject unknown values; do not echo parser errors or source values.
4. Ensure shell tracing is disabled around the request and never enable `set -x` in a credential-bearing step.
5. Disable verbose HTTP/client output and avoid dumping environment variables or temporary files.
6. Write only the fixed public outcome string to the GitHub Step Summary.
7. Keep detailed operational outcomes in an authenticated private operator interface with its own authorization and audit controls.
8. Review historical Actions logs and summaries under the upstream repository owner's retention and access controls. Rotate any credential if there is evidence it was exposed; do not place credentials in this repository or in an issue comment.

## Acceptance tests

The upstream workflow change is acceptable only when all of the following are demonstrated against a disposable fixture, not the production endpoint:

- A fixture response containing distinctive sentinel strings in `owner`, `note`, and `detail` fields does not cause any sentinel to appear in captured stdout, stderr, or the job summary.
- A success response produces exactly the fixed success message and a successful job result.
- A non-success HTTP status produces only the fixed failure message and a failing job result.
- Malformed JSON, oversized bodies, connection failures, and timeouts fail closed without printing response content.
- A static workflow test rejects `cat response.txt`, `curl -v`, `tee` of the response body, direct body interpolation into `GITHUB_STEP_SUMMARY`, and unredacted error output.
- A test verifies that shell tracing is not enabled in the request step.
- No test invokes the production endpoint or requires a production secret.

## ATLAS disposition

Vantage-ARS remains excluded from ATLAS workflows and runtime. This document is a review artifact, not a remediation claim. The upstream owner must implement and validate the change in the source repository. Any future ATLAS adapter requires a separate read-only staging endpoint, explicit authorization, tenant isolation, data classification, and a reviewed contract.

## Release gate

Do not mark issue #51 complete until the upstream workflow diff, disposable-fixture test output, and historical-log review are independently available. Do not run the production scheduler as a test.