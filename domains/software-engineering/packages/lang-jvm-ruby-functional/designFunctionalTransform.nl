---
description: Design a pure, total, stack-safe functional data transformation or state machine with explicit base cases and deterministic ordering.
args:
  taskSpec: string
  typesAndTestsExcerpt: string
returns: { dataModel: string; pureTransitionRules: string[]; baseAndBoundaryCases: string[]; verificationChecks: string[] }
---
Design a pure functional solution for `taskSpec` grounded in `typesAndTestsExcerpt`:

1. **Algebraic `dataModel`:** Define exact sum/product types, immutable records, and invariant-preserving smart constructors.
2. **Pure `pureTransitionRules`:** Express state updates and reductions without hidden mutable state, ensuring exhaustive handling of every variant and tail-recursive/accumulator traversal for large inputs.
3. **Boundary cases (`baseAndBoundaryCases`):** Explicitly verify empty collections, single-element inputs, cycles/duplicates, Unicode/grapheme boundaries, and deterministic tie-breaking.
4. **Verification (`verificationChecks`):** List exact unit and property-based assertions (idempotence, round-trip invertibility, conservation).
