---
description: Diagnose why a candidate SQLite query returned empty rows, unexpected NULLs, exploded counts/sums, wrong sort order, or execution errors, and plan the targeted SQL fix.
args:
  question: string
  candidateSql: string
  observedOutputOrError: string
  schemaProfile: string
returns: { failureMode: "syntax_or_column" | "empty_result" | "join_fanout" | "integer_division" | "null_contamination" | "wrong_grain_or_filter" | "ordering_or_tie"; rootCause: string; diagnosticProbeSql: string; revisedSqlPlan: string }
---
Diagnose `candidateSql` against `question`, `observedOutputOrError`, and `schemaProfile`:

1. **Classify `failureMode`:** Identify whether the mismatch comes from wrong table/column names, case/whitespace mismatch in a `WHERE` filter causing 0 rows, many-to-many join fan-out inflating sums/counts, SQLite integer division truncating ratios to `0`, `NULL` propagation in arithmetic/`NOT IN`, wrong aggregation grain (`GROUP BY` / `HAVING`), or missing tie-breaker / wrong `ORDER BY` direction.
2. **Propose a 1-shot `diagnosticProbeSql`:** Write one compact read-only SQL probe (e.g. `SELECT DISTINCT col ... LIMIT 20` or row-count comparison before/after join) to confirm the hypothesis directly on the database.
3. **State `revisedSqlPlan`:** Describe the exact structural SQL fix (e.g. pre-aggregating in a CTE, switching `NOT IN` to `NOT EXISTS`, casting `REAL`, matching exact categorical literal).
