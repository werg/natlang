---
description: Audit computed financial reconciliation totals, unit scales, currency conversions, margins, and accounting cross-foot identities before emitting a final report.
args:
  briefRequirements: string
  computedSummaryJson: string
  dataQualityNotes: string
returns: { consistent: boolean; scaleIssues: string[]; discrepancies: string[]; formattingIssues: string[] }
---
Audit `computedSummaryJson` against `briefRequirements` and `dataQualityNotes`:

1. **Scale & unit consistency (`scaleIssues`):** Verify every reported metric matches its stated unit/scale (raw vs thousands vs millions, percentage vs basis points vs decimal ratio) and never downgrades or silently rescales narrative-stated units.
2. **Accounting identities (`discrepancies`):** Verify that subtotals sum to grand totals within rounding tolerance, `net_income == revenue - cogs - opex`, `variance == actual - budget`, parenthesized negatives were parsed with negative sign, FX conversion occurred before summation, and zero-denominator ratios are handled as specified (`null` or `0.0`).
3. **Schema & precision (`formattingIssues`):** Check required JSON keys/types, decimal rounding precision (`roundHalfUp`), and reported counts of excluded or deduplicated rows.
4. Set `consistent: true` only when `scaleIssues`, `discrepancies`, and `formattingIssues` are all empty.
