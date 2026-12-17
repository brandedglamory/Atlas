# Hybrid SAT Solver Portal evidence and claims review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: static inspection only. No SAT solver, benchmark, external demo page or data source was executed or contacted.

## What the pinned project contains

The reviewed project is a static HTML/CSS/JavaScript page. Its inline JavaScript handles presentation behavior such as theme and card filtering. No SAT solver implementation, solver binaries, benchmark runner, dataset, machine-readable result file, experiment log, environment specification or reproducibility script was found in the reviewed project path.

The page is a presentation shell, not an executable benchmarking system.

## Unsupported or inconsistent claims

1. **Headline counts are not backed by artifacts.** The page states 12 benchmark sets, 8 solvers tested and 850+ problem instances. No solver inventory, benchmark source, run logs or dataset manifest supports these claims.
2. **The per-set instance counts do not match the headline.** The 12 cards list 72, 65, 58, 42, 78, 63, 47, 35, 56, 49, 68 and 72 instances. These sum to **705**, not 850+.
3. **The solver comparison is decorative.** The chart uses generic labels Solver A–E and CSS bar heights, with no actual solver names, measurements, units per data point, error bars, hardware description or source provenance.
4. **The overall comparison is also static.** The chart bars are hardcoded in HTML/CSS; they are not loaded from benchmark output.
5. **External result links are not reproducible evidence.** The 12 cards point to `hybrid-sat-solver-benchmark-268.created.app/1` through `/12`. Those pages are not included in the pinned repository and were not verified or contacted in this review.
6. **The live-demo URL is a placeholder.** The README uses `https://your-username.github.io/hybrid-sat-solver-portal/`, which is not a deployed project URL.
7. **Contact/domain ownership is unverified.** The page displays `contact@satbenchmark.org` and `www.satbenchmark.org`; the repository does not establish ownership or control of that domain.
8. **No solver or dataset provenance.** There are no pinned SAT solver versions, command lines, benchmark seeds, dataset licences, hardware/OS details, timeout policy, proof validation or raw result files.

## Required evidence before publishing performance claims

- Identify each solver by name, version, source repository and licence.
- Include the exact benchmark corpus, instance hashes, licence and provenance.
- Publish the runner source, build/container digest, hardware/OS, CPU/memory limits, seeds, solver flags and timeout policy.
- Preserve raw per-instance output and validated SAT/UNSAT proofs or independently checkable certificates where applicable.
- Provide a script that reproduces the aggregate tables and charts from raw results.
- Define how timeouts, crashes, unknown results and missing instances are counted.
- Reconcile the per-set total with the headline count and label any estimates or exclusions explicitly.
- Replace the external `created.app` links with verified, versioned artifacts or clearly label them as unavailable.
- Remove the placeholder live-demo URL and verify ownership of any public contact/domain before publication.

## ATLAS disposition

Hybrid SAT Solver Portal remains **static demo only; metrics unverified**. It may be hosted as a clearly labelled static information page after a content review, but its current figures must not enter ATLAS telemetry, ranking, solver selection, performance claims or operational dashboards. No benchmark results are asserted as real.
