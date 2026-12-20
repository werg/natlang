---
description: Review a candidate SQLite analytics plan for schema mismatches, join fan-out, and NULL or rounding traps.
args:
  question: string
  schemaDdl: string
  candidateSql: string
  sampleDiagnostics: string
returns: "{ joinSafe: boolean; projectionMatchesQuestion: boolean; risks: string[]; revisedSteps: string[] }"
---
Inspect `question`, `schemaDdl`, `candidateSql`, and `sampleDiagnostics`:

1. Verify every table and column name in `candidateSql` exists verbatim in `schemaDdl` (respecting spaces/special characters quoted with double quotes).
2. Set `joinSafe: false` if a JOIN can multiply rows before a `SUM`/`COUNT` aggregation without a deduplicating CTE or verified 1-to-1 key.
3. Set `projectionMatchesQuestion: false` if column count, ordering, NULL filtering, integer-division casting, or `ROUND(...)` precision disagrees with `question`.
4. List every concrete defect in `risks` and concrete deterministic verification actions in `revisedSteps`.
