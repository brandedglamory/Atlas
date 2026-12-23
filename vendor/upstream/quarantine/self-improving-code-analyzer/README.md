# Self-Improving Code Analyzer — Quarantined Upstream Snapshot

**Status: version and source mismatch unresolved; not a supported ATLAS package.**

The upstream catalog identifies this project as `self-improving-code-analyzer-v14`, but the current repository snapshot contains a separate `mathlib_core` utility package and a limited local test suite. The catalog v14 package identity, API surface, dependency graph and release provenance have not been reconciled with these checked-in files.

Do not install the similarly named TestPyPI package or treat it as the same artifact as this source tree. No package publication, deployment or production dependency is approved from this directory.

## Required reconciliation

- Identify and pin the exact upstream repository and commit for catalog v14.
- Compare exported APIs, source files, package metadata and dependencies with this snapshot.
- Verify licences and supply-chain provenance.
- Run the local tests in an isolated environment and add compatibility tests for any claimed v14 API.
- Publish a versioned package only after the identity and compatibility review passes.

## Current local utility

`mathlib_core/mathlib.py` is the checked-in implementation; `tests/test_mathlib.py` is its local test suite. This description does not imply compatibility with the external v14 package.
