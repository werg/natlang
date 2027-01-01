---
description: Diagnose TypeScript compiler or test runner diagnostics and prioritize the first real type or module-resolution defect.
args:
  tscOutput: string
  packageJsonSummary: string
returns: { firstError: string; likelyCause: string; suggestedCommands: string[] }
---
Inspect `tscOutput` and `packageJsonSummary`:

1. Extract the first causal `firstError` (ignoring cascading errors from the same missing import or broken type).
2. Explain `likelyCause` clearly (e.g. `NodeNext` missing `.js` specifier, strict `undefined` handling, mismatched overload/generic, stale build artifact in `dist/`).
3. Return ordered `suggestedCommands` to typecheck, rebuild if needed, and run the targeted test suite cleanly.
