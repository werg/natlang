---
description: Cross-foot multi-table financial reconciliations (subtotals, totals, ledger-to-summary ties, FX conversions, and variance decomposition) to catch sign, duplicate, or scale errors.
args:
  reconciliationScope: string
  computedTablesAndTotals: string
  sourceTotalsExcerpt: string
returns: { crossFootPassed: boolean; discrepancies: string[]; rootCauseHypotheses: string[]; correctionsNeeded: string[] }
---
Verify `computedTablesAndTotals` against `sourceTotalsExcerpt` for `reconciliationScope`:

1. **Cross-foot checks (`crossFootPassed`, `discrepancies`):** Check that row sums match reported row totals, column sums match reported column totals, ledger sums tie to summary statements, and opening + inflows - outflows == closing balance.
2. **Diagnose mismatches (`rootCauseHypotheses`, `correctionsNeeded`):** Isolate inverted credit/debit signs, inverted FX rates, duplicate rows, excluded credit notes/adjustments, or scale mismatches, and specify exact numeric fixes.
