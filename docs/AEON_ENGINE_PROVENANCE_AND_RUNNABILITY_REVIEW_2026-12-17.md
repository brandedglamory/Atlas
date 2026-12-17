# AEON Engine provenance and runnability review

Date: 2026-12-17  
Aggregated source baseline: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`  
Original source repository: `Chalouw137/EAON-AI-Engine`  
Original source commit: `d7145d8eee15d5057896298c829ad8e6c1cc826b`

Status: static review only. No Python module was imported or executed, no pickle was deserialized, and no upstream source or deployment was changed.

## Provenance verified

The original public repository at the pinned commit contains only:

- `README.md` (blob `829fecf25c2310185ed7d10dfee975cdda60bfa9`)
- `aeon.py` (blob `c41674c6551f613e4baafaa5a2fe36bcdc26ecad`)
- `ai_model.pkl` (blob `fe146511887190d31f033ee4006422667841d5f1`)

The aggregated `services/aeon-engine/aeon.py` has the exact same Git blob SHA as the original `aeon.py`. This establishes the source file's provenance. The original repository does not contain `aeon/core/app.py`, `main.py`, a `requirements.txt`, or a Python package tree. The generated package stubs and entrypoint in the aggregate must not be described as recovered upstream implementation.

## Confirmed runnability defects

1. **Missing imported module.** The aggregated `main.py` imports `AeonApp` from `aeon.core.app`, but the pinned source tree has no `aeon/core/app.py`. The root file `aeon.core.app.py` is only a dotted filename and itself imports the missing module.
2. **Wrong class name and constructor.** The original source defines `AEONApp` (all caps) with a required `root` argument. The generated entrypoint imports `AeonApp` (different name) and calls it with no argument.
3. **Broken first GUI launcher.** The first original GUI block ends with `root.mainloop` without invoking it. A later duplicate GUI block calls `root.mainloop()`, but both implementations remain in the same source file.
4. **Duplicate implementations.** The original file defines `AEONApp` twice. The later definition shadows the earlier one and adds a scikit-learn decision tree, NumPy and pickle persistence.
5. **Dependency mismatch.** The aggregated `requirements.txt` does not include `scikit-learn` or `numpy`, although the later implementation imports both. The README also instructs users to install a `requirements.txt` that is absent from the original repository.
6. **Unsafe model deserialization.** The later implementation calls `pickle.load` on `ai_model.pkl`. Python pickle is executable serialization; loading an untrusted or replaced model artifact can execute arbitrary code. The file was not deserialized during this review.
7. **Misleading AI/API claims.** The README describes GPT integration, but the inspected source implements hard-coded rule triggers and a local decision-tree classifier. No OpenAI API request appears in the reviewed application file. The README's feature claims are not evidence of a working model integration.

## Safe disposition

- Do not attempt to fabricate `aeon/core/app.py` and label it as recovered upstream code.
- Do not execute the application or deserialize `ai_model.pkl` in ATLAS CI, a shared runner, or production.
- Keep AEON as a provenance-preserved, non-executable legacy prototype until an owner supplies the missing design intent and approves a clean rewrite or an independently reviewed adapter.
- If a future rewrite is authorized, separate the GUI from the core logic, define typed context/protocol interfaces, remove pickle persistence or replace it with a safe data-only format, pin and test dependencies, and add unit tests for triggers, feedback and state persistence.
- Update the README only after behavior and dependencies are verified; do not claim GPT integration unless a real, tested provider path exists.
- Any model artifact should be treated as untrusted input and verified by a trusted digest before use; a digest alone does not make Python pickle safe.

## ATLAS disposition

AEON remains **quarantined / not buildable as an application from the pinned tree**. Provenance of the original `aeon.py` is now known, but the missing package module was never present upstream. No runnable or production-ready AEON module is claimed.
