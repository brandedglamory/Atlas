# ATLAS Recursive Intelligence & Autonomous Scientific Discovery

**Status:** governed research capability foundation; bounded and reversible. This implementation does not claim general intelligence, consciousness, autonomous scientific validity, or unbounded recursive self-improvement.

## Architecture

The runtime is a research subsystem, not an unrestricted self-editing agent. It is organized around the verification hierarchy:

1. **Immutable constitution** — fixed candidate limits, resource ceiling, invariant list, evaluator identity and required gates. Candidate DSL operations cannot target the constitution, verifier, evaluator, budget, invariants or promotion kernel.
2. **Bounded self-model diagnostics** — empirical conditional mutual-information estimates quantify observed information in declared self/world/context samples. The result is explicitly a finite-sample estimate, not complete introspection. Falsification probes compare a reference model with a deliberately broken model and require the checker to reject the broken case.
3. **Restricted mutation DSL** — JSON declarative operations only: set a parameter, add a tool descriptor, replace a prompt template, or add a test case. No eval, dynamic import, shell, arbitrary source code or direct filesystem mutation.
4. **Four independent gates** — G1 structural proof certificate, G2 property tests, G3 gain on a digest-pinned frozen evaluator, G4 candidate-conditional selection-error control. All gates are mandatory; missing or malformed evidence fails closed.
5. **Recovery** — checkpoint before the cycle, rollback on no eligible candidate or promotion-certificate mismatch, and append-only hash-chained cycle records.
6. **Scientific discovery** — the cycle interface supports hypothesis-led candidate experiments. Actual scientific claims must attach data, code, methods, proof or replication evidence and an evaluator outside the mutation loop; the current core does not pretend to run wet-lab experiments or independently replicate external science.
7. **Intelligence theory research** — self-opacity and constrained-agent concepts are represented as falsifiable research primitives. Consciousness remains explicitly unresolved.

## Cycle contract

A host supplies independent verifier, property-test, frozen-benchmark, selection-audit, checkpoint, rollback, mutation-application and append-only ledger adapters. The host controls the evaluator and budget; candidates cannot change either. The module will not execute candidate code.

A candidate is eligible only when:
- G1 returns `passed: true` and a SHA-256 proof-certificate digest;
- G2 returns `passed: true`;
- G3 returns the exact frozen evaluator digest and gain at or above the fixed threshold;
- G4 returns a passed conditional-error result within the constitutional ceiling.

Persistent application must return the exact G1 certificate digest. Otherwise the system rolls back. The host's ledger adapter must enforce append-only storage; `verifyHashChain` validates exported iteration records but is not a substitute for database write permissions or external anchoring.

## Explicit limitations

- A Lean/Coq/Isabelle proof checker is an adapter contract, not bundled proof automation. A certificate digest alone is not a proof; the verifier adapter must validate the certificate against the fixed formal specification.
- Statistical guarantees depend on the correctness of the supplied conditional-error procedure and its assumptions. The core rejects missing/over-budget results; it cannot manufacture a valid statistical test.
- The module does not claim an asymptotic escape from a bounded verification class.
- It does not change production policy, execute tools, or deploy mutations by itself.
- Scientific publication requires independently reviewable artifacts and replication outside the candidate-selection loop.

## Integration

The module is dependency-free beyond Node built-ins and is covered by `node --test tests/*.test.mjs`. Integrate adapters only behind authenticated, least-privilege server routes and isolated staging. Do not expose a candidate-controlled endpoint for changing verifier, evaluator, budget or ledger policy.
