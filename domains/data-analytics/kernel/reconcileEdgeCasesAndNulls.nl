---
description: Audit NULL semantics, empty-group handling, duplicate rows, zero denominators, and outlier/missing-value edge cases in an analytical computation or SQL query.
args:
  question: string
  dataProfileAndSample: string
  candidateComputation: string
returns: { nullAndEmptyRisks: string[]; duplicateAndFanoutRisks: string[]; exactGuardsToApply: string[]; diagnosticQueriesOrChecks: string[] }
---
Audit `candidateComputation` against `question` and `dataProfileAndSample` from first principles:

1. **NULL & empty-group traps (`nullAndEmptyRisks`):** Check whether `NULL`s silently disappear in `!=`, `NOT IN`, `AVG`, or `COUNT(col)`; whether `LEFT JOIN` + `WHERE right.col = ...` accidentally turns into an `INNER JOIN`; and whether empty denominators need `NULLIF(denom, 0)` or `COALESCE(..., 0)`.
2. **Duplicates & fan-out (`duplicateAndFanoutRisks`):** Check whether `1:N` or `M:N` joins multiply sums/counts, whether duplicate rows in raw tables require `DISTINCT` or entity-key deduplication, and whether `LIMIT 1` hides exact ties.
3. **Concrete guards & checks (`exactGuardsToApply`, `diagnosticQueriesOrChecks`):** Specify minimal CTE/SQL/Python guards and one-line diagnostic assertions proving the counts and magnitudes reconcile.
