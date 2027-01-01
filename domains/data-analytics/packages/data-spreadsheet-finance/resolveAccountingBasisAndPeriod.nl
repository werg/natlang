---
description: Resolve fiscal periods, unit scales, currency/FX direction, sign conventions, and GAAP/accounting metric definitions from financial tables and footnotes before computing.
args:
  question: string
  tableHeaderAndFootnotes: string
returns: { periodMapping: string; baseUnitAndScale: string; signAndFxConventions: string[]; exactMetricFormula: string }
---
Resolve accounting semantics for `question` from `tableHeaderAndFootnotes`:

1. **Periods & basis (`periodMapping`):** Distinguish quarterly (`3M`), YTD (`9M`), annual (`FY`/`12M`), and point-in-time balance-sheet dates; verify accrual vs cash-flow basis.
2. **Scale & signs (`baseUnitAndScale`, `signAndFxConventions`):** Normalize every column/line item's scale (`units`, `thousands`, `millions`, `billions`, `per-share`), parenthetical negatives `(x)`, expense signs, and FX quote direction.
3. **Formula (`exactMetricFormula`):** Write the unambiguous mathematical expression (numerator, denominator, unit output such as `%`, `bps`, or base currency) before executing arithmetic.
