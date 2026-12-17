# CodeGenie source completeness and execution-boundary review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: static inspection only. No Python code was imported or executed, no dependencies were installed, no generated ZIP was produced, and no generated application was previewed.

## Source completeness

The pinned `services/codegenie` path does not contain the application files promised by its README:

- `streamlit_app.py`: not found
- `codegenie/__init__.py`: not found
- `codegenie/auto_builder.py`: not found
- `codegenie/utils/diagram_generator.py`: not found
- `Dockerfile`: not found
- `tests/`: expected test path not found

The README instructs users to run `streamlit run streamlit_app.py`, `pytest -q`, and `docker build`, but the referenced source files are absent.

The only substantial Python artifact at the project root is a file named `uhm`. It contains a Python dictionary of intended project files as strings, including an embedded Streamlit app and builder module. The pinned file ends in the middle of an unterminated README triple-quoted string; it is not a complete executable package generator as stored. No invocation that materializes the intended project tree is present after the truncated content.

## Packaging defects

- `requirements.txt` includes `python` and `pysat.formula` as pip requirement entries. The latter is a Python module path, not a normal distribution requirement. `pip` is also listed as an application dependency.
- Dependencies are broadly unpinned and include a large set of frameworks not demonstrated by the four files present.
- The README references tests and a Dockerfile that are absent.
- The generated workflow and Dockerfile exist only as strings inside `uhm`; they are not active repository workflows/build definitions.
- No reproducible lockfile, SBOM, dependency provenance or successful build/test artifact was found in the pinned project path.

## Capability claims and execution boundary

The embedded builder source uses deterministic keyword matching and predefined templates to select Todo/Blog/Notes/Contacts/Library app types. No model/provider API call or provider key was found in the inspected source. The README's “AI-powered” claim is therefore not supported by the current implementation.

The embedded Streamlit UI uses `unsafe_allow_html=True` for fixed CSS/markup and renders generated HTML with `st.components.v1.html`. If the missing package is reconstructed, user-derived values and generated HTML must be treated as untrusted. A preview renderer must be isolated and sanitized; never execute generated application code in the Streamlit server process.

The embedded builder writes generated files under `generated_apps` and creates ZIP archives. That is a file-generation capability, not a secure code-execution sandbox. No evidence was found of a disposable execution environment, default-deny network egress, resource limits, tenant ownership, authentication, audit logging or human approval for generated artifacts.

## Required remediation before any reuse

1. Recover the complete source from its owner or explicitly approve a new implementation. Do not treat the truncated `uhm` file as a recovered package.
2. Remove the invalid requirement entries, pin direct dependencies, add a lockfile and generate an SBOM.
3. Add the actual Streamlit entrypoint, package modules, diagram generator, Dockerfile and tests; ensure README commands match real files.
4. Replace the “AI-powered” claim with accurate deterministic-template wording unless a real, tested model integration is implemented.
5. Treat all user prompts and generated files as untrusted. Escape template values, use Jinja autoescape for HTML, and sandbox previews on a separate origin.
6. If generated code is ever executed, use a separate disposable worker with CPU/memory/time limits, read-only base image, per-job filesystem, default-deny egress, no host mounts, no ATLAS credentials, and explicit human approval.
7. Add authentication, per-user/tenant quotas, abuse controls, audit trails, artifact provenance and retention limits before exposing a multi-user service.
8. Add tests for path traversal, ZIP slip, archive size limits, HTML/JavaScript injection, malicious templates, filesystem isolation, and tenant separation.

## ATLAS disposition

CodeGenie remains **blocked / incomplete source**. The current pinned tree is not a runnable application, and its “AI-powered code generator” claim is not supported by the stored implementation. Do not install, run, execute generated output, or connect it to the ATLAS execution plane.
