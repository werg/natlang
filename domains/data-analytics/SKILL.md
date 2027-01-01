# Data Analytics Domain Playbook

Solve SQL, spreadsheet/financial reconciliation, and quantitative verification tasks by composing mounted `.nl` thinking procedures first, using crisp TypeScript helpers (`sqliteVerifier`, `sqlHelper`, `financeMath`, `answerWriterHelpers`) strictly for exact read-only DB probing, accounting arithmetic, and schema validation.

## Core Thinking Loop

1. **Inspect Real Data & Schema First (`inspectSchema.nl`, `interpretFinancialTable.nl`, `sqliteVerifier.profileSqliteDatabase`):** Verify exact table names, columns, foreign keys, categorical string literals, multi-row headers, currency symbols, and unit/scale notes (`in thousands`, `in millions`) before writing any query or formula.
2. **Plan Guards Explicitly (`planQueryAndVerify.nl`, `translateQuestionToSql.nl`, `reviewSqlPlan.nl`, `planQuantitativeDerivation.nl`):** Guard against many-to-many join fan-out, `INNER` vs `LEFT JOIN` drops, integer division, `NULL` / divide-by-zero (`NULLIF`), duplicate transactions, and unit/scale mismatches.
3. **Compute Deterministically & Verify (`diagnoseSqlResultMismatch.nl`, `auditFinancialReport.nl`, `verifyAnswer.nl`):** Run read-only SQL or exact Python (`fractions.Fraction` / `decimal.Decimal`) / `financeMath` calculations against the actual data. Never eyeball arithmetic or round intermediate sums.
4. **Audit Output Before Writing (`auditAnalyticalResult.nl`, `writeAnswer.nl`):** Confirm exact output path, column names/order, row count, sort/tie-breaking, unit scale, and precision, leaving zero stray files behind.
