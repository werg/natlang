---
description: Audit a Python function or module against subtle stdlib and scientific-stack contracts (return types, pandas/numpy dtypes, matplotlib backends, RNG isolation, exceptions, and resource cleanup).
args:
  specExcerpt: string
  implementationCode: string
  installedLibraries: string
returns: { contractMismatches: string[]; libraryTrapsFound: string[]; requiredEdits: string[]; edgeCaseAssertions: string[] }
---
Audit `implementationCode` against `specExcerpt` given `installedLibraries`:

1. **Contract fidelity (`contractMismatches`):** Check exact function/class/parameter names, default values, positional/keyword compatibility, return types (`DataFrame` columns/index/dtypes, `Axes` vs `Figure`, `tuple` vs `list`, `int` vs `np.int64`), and raised exception types on invalid input.
2. **Library & runtime traps (`libraryTrapsFound`):** Check pandas 2.x/numpy 2.x API compatibility, `ddof=0` vs `ddof=1`, `NaN`/empty-input handling, headless `Agg` backend for `matplotlib`, `newline=''` for `csv`, explicit `encoding='utf-8'`, resource closing, and caller-argument immutability.
3. **Actionable fixes (`requiredEdits`, `edgeCaseAssertions`):** List minimal concrete edits and runnable Python assertions proving every contract item passes.
