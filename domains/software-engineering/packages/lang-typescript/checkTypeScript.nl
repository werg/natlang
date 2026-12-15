---
title: Diagnose TypeScript Build or Test Failure
---
(errorOutput: string, tsconfigSummary: string) -> { category: "types" | "imports" | "runtime" | "test"; nextAction: string }

Classify `errorOutput` given `tsconfigSummary` and choose the single highest-signal next step.

1. Use `"imports"` for ESM/NodeNext extension or module-resolution errors, `"types"` for compiler type mismatches, `"test"` for assertion failures, and `"runtime"` for thrown runtime exceptions.
2. Keep `nextAction` to one concrete command or file inspection step.
