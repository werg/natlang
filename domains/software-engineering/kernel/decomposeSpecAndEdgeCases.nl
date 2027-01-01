---
description: Decompose a software specification, starter files, and tests into exact public API contracts, algorithmic invariants, error rules, and edge cases before coding.
args:
  taskPrompt: string
  workspaceOverview: string
  starterAndTestExcerpts: string
returns: { publicApiContract: string[]; invariants: string[]; errorAndBoundaryCases: string[]; verificationPlan: string[] }
---
Analyze `taskPrompt`, `workspaceOverview`, and `starterAndTestExcerpts` from first principles before modifying any code:

1. **Exact `publicApiContract`:** Enumerate every required file path, module/package/namespace, exported function/class/method signature, parameter order and defaults, return type/shape, CLI flag/stdout/exit-code contract, and side-effect requirement. Cross-check starter stubs and test imports so zero symbol names or types are guessed.
2. **Core `invariants`:** State the mathematical, structural, concurrency, persistence, or ordering invariants that must hold across all valid inputs (e.g., immutability of caller inputs, deterministic tie-breaking, idempotency, conservation/bijection properties, exact precision vs tolerance).
3. **Comprehensive `errorAndBoundaryCases`:** List every non-trivial boundary condition implied by the spec or language semantics: empty/null/zero/negative/max inputs, Unicode/whitespace/newlines, duplicate/missing keys, invalid input exceptions vs error values, resource cleanup, and worst-case scale/complexity limits.
4. **Concrete `verificationPlan`:** Specify the exact build, test, and targeted edge-case checks to execute after implementation so every contract item is proven behaviorally.
