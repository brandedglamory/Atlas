# OMGithub privileged workflow security review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Reviewed files:

- `tools/omgithub/.github/workflows/opencode.yml` (blob `f5014114c1d752934acbf4ec8cf0dd77edbcc471`)
- `tools/omgithub/.omgithub/scripts/opencode-prepare.mjs` (blob `f51c2580c0219edd5f8204128c593564b5cd76b3`)
- `tools/omgithub/.omgithub/scripts/account-credentials.mjs` (blob `5838b7eaa71e98055c563bca1c4892241628bd82`)
- `tools/omgithub/.omgithub/scripts/session-lifecycle.mjs`
- `tools/omgithub/.omgithub/scripts/session-checkpoint.mjs`
- `tools/omgithub/.omgithub/scripts/run-slots.mjs`
- `ROADMAP.md`

Status: static review only. No upstream workflow was dispatched, no runner was started, no secret was read, no tunnel was opened, and no upstream repository or deployment was modified.

## Existing positive controls

1. **Issue label gate.** The workflow runs for a newly opened issue only when the `OpenCode` label is present. The preparation script re-fetches the issue and checks that it is open, is not a pull request, and still has that label.
2. **Default author gate.** `OPENCODE_ACCESS` defaults to `writers`; the preparation script checks the issue author's GitHub permission and accepts only write, maintain or admin. The `everyone` override is an explicit repository variable.
3. **Target branch validation.** Issue metadata is parsed and branch names are rejected when they contain unsafe ref syntax. The selected branch is fetched and its commit SHA is validated before the run is approved.
4. **Workflow checkout separation.** The installed runner code is checked out at `github.workflow_sha` with persisted credentials disabled, then copied outside the project directory. The target repository is checked out separately.
5. **Ephemeral-runner cleanup.** The lifecycle code tracks child processes, terminates process groups, removes temporary SSH files, and releases imported account credentials. Checkpoint export excludes common credential files and redacts known secret formats.
6. **OIDC audience binding.** Callback and account-credential requests obtain a GitHub Actions OIDC identity with the configured OMGithub origin as audience, rather than embedding a long-lived callback token in the workflow file.
7. **Concurrency control.** The preparation job limits active OpenCode runners to two and uses a per-issue concurrency group.

These are useful controls, but they do not make the workflow a low-privilege or isolated execution environment.

## Material risks and gaps

### 1. Broad write-capable job tokens

The preparation job declares `id-token: write`, `contents: write`, `issues: write`, and `actions: write`. The visible preparation code needs OIDC callback authentication, issue/repository reads, issue failure comments, workflow redispatch and cancellation of older runs; `contents: write` is not justified by those visible operations.

The main OpenCode job declares `id-token: write`, `contents: write`, `issues: write`, `actions: write`, and `pull-requests: write`. The target checkout uses `persist-credentials: true`, exports `GH_TOKEN`, and runs the agent and its child processes in the same hosted-runner environment. The OpenCode configuration sets the tool permission default to `"*": "allow"`.

Consequences: a prompt-injected or compromised agent process can potentially use the repository write token and any inherited permissions directly. The job has more authority than a build/test process should receive.

### 2. Automatic repository writes before a human digest approval

The checkpoint lifecycle creates and pushes `opencode-checkpoints/<issue>` branches automatically. It excludes workflow files and known credential paths, but it is still a repository write containing source snapshots and conversation checkpoints.

The pinned workflow does not show a separate human approval step bound to the exact validated patch digest before a write-capable token is available to the agent. The upstream `ROADMAP.md` still lists the following as unchecked requirements:

- explicit approval of the exact validated patch digest before any repository write;
- create a pull request only;
- never push to a protected branch or auto-merge.

The checkpoint push is distinct from a production-code merge, and no direct auto-merge step was found in the reviewed workflow. However, the job's live write token is available during model execution, and repository branch protection could not be independently verified through the installed GitHub connection. Do not treat the roadmap requirement as implemented.

### 3. Secrets are present in the agent's process environment

The OpenCode job receives provider/API credentials and account-auth configuration. The account-credential loader obtains account secrets through the OIDC-authenticated service, writes selected values into `GITHUB_ENV`, masks values, and stores temporary files with restrictive file permissions. The cleanup path attempts to release imported credentials.

Those controls reduce accidental logging, but all child processes running under the same account can still read inherited environment variables and accessible files. A model/tool prompt injection or malicious project script could attempt to exfiltrate provider credentials or MCP tokens. Masking is not an access-control boundary.

### 4. Egress is not default-deny

The workflow installs and invokes external tools, accesses GitHub and OMGithub, calls model/provider endpoints, can clone shared skills and an AgentsWeb client, and may start WARP or DataImpulse proxy paths. When WARP is unavailable and the residential-proxy fallback is disabled, the workflow explicitly reports that it will use the runner network for non-device hosts.

This is a fail-open egress path, not an enforced allowlist. Arbitrary project child processes share the runner's network access. No repository-wide, per-process egress policy was proven by the static review.

### 5. Interactive SSH tunnel expands the trust boundary

When the AgentsWeb public key secret is configured, the workflow can install/launch an SSH server, create a tunnel through `agentsweb.space`, and post connection details to the issue. The job is time-bounded and attempts cleanup, but this creates a remotely reachable interactive path into a runner that also contains provider credentials and a write-capable GitHub token.

The SSH-only path and ordinary agent path need separate credentials, permissions and runner isolation. A public issue comment must not be treated as an authorization boundary.

### 6. OIDC service-side verification is not established here

The workflow requests an OIDC identity and sets the expected audience. This review cannot establish that the callback/credential service verifies issuer, audience, repository, workflow identity, ref, actor, run ID, attempt number, and replay state for every endpoint. That server-side contract requires a separate review and negative tests.

### 7. Manual dispatch actor is not separately allowlisted

The preparation script checks the issue author's repository permission. For `workflow_dispatch`, it does not visibly compare the workflow dispatcher identity with a separate allowlist. GitHub itself restricts manual workflow dispatch to users with write access, but a distinct operator allowlist and audit record would make the trust decision explicit.

## Required remediation before any ATLAS integration

1. Split execution from repository writes. Run the model/build phase with no repository write token, no Actions write, no PR write, and no OIDC unless strictly required.
2. Produce a validated patch artifact and immutable SHA-256 digest. Require an authenticated human approval that names the exact digest, repository, target ref and run.
3. Move repository writes to a separate protected-environment job. That job must re-fetch the approved artifact, verify the digest and target SHA, and create a pull request only. It must never push to the protected branch or auto-merge.
4. Remove `contents: write` from preparation. Give each job only the permissions it actually uses; move workflow cancellation/dispatch into a small isolated job with `actions: write`.
5. Set `persist-credentials: false` for the target checkout. Use a short-lived, narrowly scoped GitHub App installation token only in the approved PR-creation job.
6. Keep provider/MCP credentials behind a narrow server-side proxy or task-scoped broker. Do not expose reusable provider credentials to the model or arbitrary project child processes.
7. Enforce default-deny egress at the runner/network boundary. Fail closed if the approved proxy is unavailable; do not fall back to direct runner networking.
8. Run SSH debugging on a separate runner with no provider credentials and no repository write token. Require explicit maintainer authorization, short TTL, and private delivery of connection details.
9. Verify OIDC claims and replay protections on every callback/credential endpoint with negative tests for wrong repository, workflow, ref, actor, audience, run, attempt and replay.
10. Confirm protected-branch rules and mandatory human review using owner-visible GitHub settings; the current connection could not read branch-protection details.
11. Review public Actions logs, releases and checkpoint artifacts for prompt, source, account, MCP or provider data. Keep sensitive run artifacts private and apply retention controls.

## ATLAS disposition

OMGithub remains **privileged automation quarantine** and must not be embedded in the ATLAS runtime or share ATLAS credentials. The workflow has meaningful issue-author, label, OIDC, branch-validation and cleanup controls, but its model job still combines powerful GitHub write permissions, provider credentials, broad tool permissions and non-default-deny egress. The exact-digest human approval and PR-only write gate remain open requirements.

No upstream code, workflow, secret, account, repository setting, runner, tunnel or deployment was changed by this review.
