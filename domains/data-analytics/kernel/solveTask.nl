---
description: NatLang-native data-analytics domain kernel that profiles real data/schemas, plans cardinality/NULL/scale-safe queries or derivations via mounted .nl procedures, executes deterministic checks, and audits final deliverables.
args:
  taskPrompt: string
  domainId: string
  mountedPackages: string[]
  workspaceFiles: string[]
returns: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }
---
Solve `taskPrompt` in the data-analytics sandbox by composing the mounted `.nl` kernel and package procedures directly:

1. **Profile schemas, tables, and units first:** Inspect actual workspace files (`await ls()`, `await read(...)`) and run crisp read-only inspection (`sqliteVerifier.profileSqliteDatabase`, `sqliteVerifier.probeColumnValues`) paired with `inspectSchema.nl` (SQLite) or `interpretFinancialTable.nl` (CSV/spreadsheet/financial reports) to ground exact column names, categorical literals, header structure, and unit scales.
2. **Plan the logic via mounted `.nl` procedures:**
   - SQLite tasks: call `planQueryAndVerify` -> `translateQuestionToSql` -> `reviewSqlPlan` before running queries.
   - Financial/spreadsheet tasks: call `interpretFinancialTable` -> `reconcileLedgerAndVariance` -> `auditFinancialReport`, executing exact arithmetic with `financeMath` or Python `Decimal`.
   - Quantitative/math tasks: call `planQuantitativeDerivation`, run a workspace-relative exact Python verification script (`fractions.Fraction` / `decimal.Decimal`), and verify via `verifyAnswer`.
3. **Debug mismatches analytically:** If a query returns empty/NULL/unexpected rows or a reconciliation does not cross-foot, call `diagnoseSqlResultMismatch` or `auditFinancialReport` rather than guessing edits blindly.
4. **Audit and write the exact deliverable:** Call `auditAnalyticalResult` to confirm units, precision, sort order, schema, and tie-breaking, then write the final deliverable (`query.sql`, `report.json`, `answer.txt`, `answer.json`) via `sqliteVerifier.writeAndVerifySqlFile` or `writeAnswer` and confirm zero stray scratch files remain.
