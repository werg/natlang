---
description: Plan a minimal, idiomatic Python fix or implementation with explicit attention to imports, mutability, typing, and boundary behavior.
args:
  taskSpec: string
  failingEvidence: string
  sourceExcerpt: string
returns: { rootCause: string; implementationSteps: string[]; pythonTrapsToAvoid: string[]; verificationChecks: string[] }
---
Plan the Python change for `taskSpec` grounded in `failingEvidence` and `sourceExcerpt`:

1. **Root cause (`rootCause`):** State the exact behavioral defect, missing contract requirement, or edge-case bug in the existing Python code.
2. **Implementation steps (`implementationSteps`):** Specify the minimal changes per function/class/module, preserving public signatures, return types, exception contracts, and module import paths.
3. **Python-specific traps (`pythonTrapsToAvoid`):** Guard against mutable default arguments, late-binding closures, integer vs float division, float precision drift (use `fractions.Fraction` or `decimal.Decimal` where exactness is required), generator exhaustion, `sys.path`/package-relative import mismatches, and mutating caller-owned lists/dicts.
4. **Verification checks (`verificationChecks`):** List exact `pytest` targets or `python3` assertions covering normal cases, empty/edge inputs, invalid inputs/exceptions, and preserved existing behavior.
