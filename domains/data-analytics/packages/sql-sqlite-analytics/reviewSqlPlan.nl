---
description: Review a candidate SQLite query against schema structure, cardinality, NULL semantics, integer division, and output formatting requirements before writing the final SQL file.
args:
  question: string
  schemaSummary: string
  candidateSql: string
returns: { safe: boolean; cardinalityRisks: string[]; nullAndDivisionRisks: string[]; dialectAndFormattingIssues: string[]; revisedSqlGuidance: string }
---
Audit `candidateSql` against `question` and `schemaSummary`:

1. **Join cardinality (`cardinalityRisks`):** Check for implicit cross joins, joining two many-side child tables without pre-aggregating in CTEs, missing `DISTINCT` on entity counts, or `INNER JOIN` dropping zero-count entities when `LEFT JOIN` is required.
2. **NULL & division semantics (`nullAndDivisionRisks`):** Check for unguarded division by zero (`NULLIF(denom, 0)`), SQLite integer division (`a / b` instead of `CAST(a AS REAL) / NULLIF(b, 0)`), `NOT IN (SELECT ...)` with nullable subqueries (prefer `NOT EXISTS`), and `COUNT(*)` vs `COUNT(col)`.
3. **Dialect & output contract (`dialectAndFormattingIssues`):** Reject non-SQLite syntax (`ILIKE`, `DATEDIFF`, `TOP N`, `EXTRACT`, `FULL OUTER JOIN`), verify exact column count/order, explicit `ORDER BY` tie-breaking, and single read-only statement form.
4. Set `safe: true` only if all three risk lists are empty; otherwise explain the exact fix in `revisedSqlGuidance`.
