---
description: Inspect executed SQLite query results for subtle correctness failures (0 rows, unexpected NULLs, extra/missing columns, tie drops, scale bugs, or integer truncation).
args:
  question: string
  candidateSql: string
  executedRowsPreview: string
  sqlTrapWarnings: string
returns: { verdict: 'pass' | 'revise'; issuesFound: string[]; targetedDiagnostics: string[]; revisedSqlGuidance: string }
---
Audit `candidateSql` and `executedRowsPreview` (with `sqlTrapWarnings`) against `question`:

1. **Sanity & contract check (`issuesFound`):** Flag 0-row results (likely filter literal/case/date mismatch), unexpected `NULL`s, integer-truncated `0`/`1` ratios, wrong column count/order, duplicated entities from join fan-out, or missing tie-breakers.
2. **Targeted diagnostics (`targetedDiagnostics`):** If anything looks suspect, propose 1–2 fast read-only probe queries (`SELECT DISTINCT ...`, CTE row counts) to isolate the exact discrepancy.
3. **Decision (`verdict`, `revisedSqlGuidance`):** Return `'pass'` only when the exact column shape, row count, values, and edge-case invariants all reconcile cleanly with `question`.
