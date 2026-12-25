---
description: Plan schema inspection, cardinality and NULL/rounding guards, and deterministic verification for a data analytics task.
args:
  taskPrompt: string
  observedSchema: string
  sampleRows: string
returns: "{ schemaChecks: string[]; joinAndCardinalityGuards: string[]; nullAndRoundingRules: string[]; verificationSteps: string[] }"
---
Given `taskPrompt`, `observedSchema`, and `sampleRows`:

1. List exact `schemaChecks` (e.g. `sqliteVerifier.inspectSqliteDatabase(sh, dbFile)` plus `compressOutput` if schemas are huge) to verify table names, primary/foreign keys, column affinities, and distinct categorical values before writing SQL or aggregation code.
2. List `joinAndCardinalityGuards` to prevent accidental many-to-many row fan-out, dropped unmatched rows (INNER vs LEFT JOIN), or duplicate transaction keys before summing.
3. List `nullAndRoundingRules` covering `NULLIF` division-by-zero guards, `COALESCE` vs `COUNT(*)`/`COUNT(col)` semantics, integer-division casting (`CAST(... AS REAL)`), currency/parenthesized-negative parsing, and exact rounding precision.
4. List concrete `verificationSteps` (e.g. `sqliteVerifier.verifySqliteQuery` and `sqliteVerifier.writeAndVerifySqlFile`) to run against the read-only data before finalizing `query.sql` or `report.json`, checking row count, sort order, tie-breaking, and non-null outputs.
