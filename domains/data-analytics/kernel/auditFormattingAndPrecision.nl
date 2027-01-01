---
description: Audit exact deliverable formatting, column selection/ordering, rounding precision, scale units, tie-breaking, and file cleanliness before writing final analytical outputs.
args:
  taskPrompt: string
  computedResultPreview: string
  targetOutputPath: string
returns: { contractMatches: boolean; formattingFixes: string[]; precisionAndUnitChecks: string[]; finalWriteChecklist: string[] }
---
Audit `computedResultPreview` against `taskPrompt` for `targetOutputPath`:

1. **Exact schema & projection (`formattingFixes`):** Verify exact requested columns (never include unrequested extra sort/count columns unless asked!), exact row ordering, explicit tie-breakers, and exact JSON/CSV/SQL/text formatting.
2. **Units & precision (`precisionAndUnitChecks`):** Verify percentage (`25.4` vs `0.254`), scale (`thousands`/`millions` vs raw dollars), sign conventions, rounding mode (round ONLY at presentation, never intermediate sums!), and exact numeric types.
3. **Final check (`contractMatches`, `finalWriteChecklist`):** Confirm `targetOutputPath` exists, is valid/non-empty, matches the prompt contract verbatim, and zero scratch files remain.
