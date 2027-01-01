---
description: Interpret a financial table and its accompanying narrative/footnotes to identify multi-row headers, unit scales, sign conventions, period totals, and the exact cells/formula needed for a question.
args:
  question: string
  tablePreview: string
  narrativeContext: string
returns: { tableStructure: string; detectedScale: string; targetCellsOrRows: string[]; formulaPlan: string; trapsToAvoid: string[] }
---
Analyze `tablePreview` and `narrativeContext` to answer `question` without unit, header, or aggregation mistakes:

1. **Header & row structure (`tableStructure`):** Identify whether the table has multi-row headers (e.g. unit banner row + fiscal year/quarter row), indented subtotal/total rows, or footnote markers attached to labels or numbers.
2. **Unit & scale (`detectedScale`):** Check both table headers and surrounding narrative for scale qualifiers (`in thousands`, `in millions`, `in billions`, `percent`, `per share`) and note whether any line items (like EPS or ratios) use a different unit than the main table.
3. **Target cell selection (`targetCellsOrRows`):** Match the exact line item and period requested by `question`. Distinguish an individual component row from an aggregate/total row, and separate sub-period rows from summary total rows so totals are never double-counted in averages or sums.
4. **Formula & traps (`formulaPlan`, `trapsToAvoid`):** State the exact arithmetic formula (preserving full precision until final rounding), sign conventions (parenthesized negatives `(123)` = `-123`, expense signs vs net income), and required output scale/format.
