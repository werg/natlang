---
description: Assess regression blast radius before applying a patch to shared code, ensuring public APIs, callers, and existing invariants remain intact.
args:
  proposedPatchSummary: string
  affectedFilesAndCallers: string
returns: { blastRadiusSummary: string; preservedInvariants: string[]; regressionChecks: string[] }
---
Evaluate `proposedPatchSummary` against `affectedFilesAndCallers`:

1. **Blast radius (`blastRadiusSummary`):** Identify all internal and external callers, subclasses, serialization schemas, or CLI flags touched by the patch.
2. **Invariants (`preservedInvariants`):** List every existing contract (signature, return shape, error behavior, performance bound, file layout) that MUST remain unchanged.
3. **Regression checks (`regressionChecks`):** Specify the exact test commands covering both the newly fixed behavior and surrounding unchanged modules.
