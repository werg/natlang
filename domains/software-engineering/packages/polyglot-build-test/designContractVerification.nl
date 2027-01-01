---
description: Design a compact, high-signal contract verification suite for a task when no local test harness exists or existing tests miss critical edge cases.
args:
  taskSpec: string
  language: string
  targetFile: string
  implementedSummary: string
returns: { contractChecks: string[]; edgeCaseInputs: string[]; invariantAssertions: string[]; recommendedSnippetOutline: string }
---
Design targeted deterministic verification checks for `targetFile` (`language`) against `taskSpec` and `implementedSummary`:

1. **Core contract checks (`contractChecks`):** Verify every required export name, function/class signature, CLI interface, return type, and output formatting rule stated in `taskSpec`.
2. **Adversarial edge cases (`edgeCaseInputs`):** Include empty/minimal inputs, single-element and large-scale boundary inputs, negative/zero values, duplicates, ties, malformed inputs, and special characters or whitespace where applicable.
3. **Invariants (`invariantAssertions`):** State exact properties that must hold (monotonicity, conservation/totals, idempotency, exact exception types on invalid inputs, no mutation of caller inputs).
4. **Execution outline (`recommendedSnippetOutline`):** Describe a single self-contained verification check runnable via `polyglotBuildTest.runPythonContractCheck` or `polyglotBuildTest.runNodeEsmContractCheck` (or native compiler/test command) that leaves zero scratch files on disk.
