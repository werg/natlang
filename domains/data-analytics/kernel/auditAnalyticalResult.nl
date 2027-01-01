---
description: Audit a computed analytical, SQL, or financial result for unit/scale consistency, precision, cardinality, sort order, and exact output contract compliance before finalizing.
args:
  taskPrompt: string
  proposedOutput: string
  observedEvidence: string
  outputPath: string
returns: { approved: boolean; scaleAndUnitCheck: string; contractIssues: string[]; sanityWarnings: string[]; fixInstruction: string }
---
Audit `proposedOutput` destined for `outputPath` against `taskPrompt` and `observedEvidence`:

1. **Unit & scale check (`scaleAndUnitCheck`):** Confirm whether the answer should be raw dollars, thousands, millions, a percentage (`0–100`), a decimal ratio (`0–1`), or an exact reduced fraction, matching the table header, footnote qualifiers, and question wording.
2. **Contract & schema check (`contractIssues`):** Verify exact file path, JSON keys/types, CSV/SQL column count and order, decimal rounding precision, single-line vs multi-line format, and absence of markdown fences or extra prose.
3. **Domain sanity check (`sanityWarnings`):** Flag implausible magnitudes (negative counts, percentages outside `[0, 100]` unless growth/change, unexpected `NULL`/`NaN`, suspiciously large sums from join fan-out, dropped ties when `ORDER BY ... LIMIT` has ties).
4. **Decision:** Set `approved: true` only when `contractIssues` is empty and all sanity warnings are resolved; otherwise provide one concrete `fixInstruction`.
