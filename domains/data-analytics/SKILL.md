# Data Analytics Domain Playbook

Solve relational SQL/SQLite analytics, financial/spreadsheet reconciliation, and quantitative/mathematical verification tasks from first principles by composing mounted `.nl` thinking procedures with crisp TypeScript helpers (`sqliteVerifier`, `sqlHelper`, `financeMath`, `answerWriterHelpers`) strictly for read-only DB probing, exact accounting arithmetic, and schema validation.

## First-Principles Analytical Loop

1. **Profile Ground-Truth Data Before Assuming Anything (`inspectSchema.nl`, `mapNaturalLanguageToSchemaValues.nl`, `interpretFinancialTable.nl`):**
   - Never assume table names, column names, join keys, categorical string spellings, date encodings, or table scale units (`in thousands`, `in millions`, `%` vs decimal).
   - Inspect exact SQLite DDL + foreign keys + sample values (`sqliteVerifier.profileSqliteDatabase` / `probeColumnValues`), or exact CSV/Excel multi-row headers, currency symbols, parenthetical negatives `(123)`, and footnote qualifiers before computing.
   - Check column uniqueness and join cardinality (`1:1`, `1:N`, `M:N`) immediately so aggregations NEVER double-count.

2. **Disambiguate Definitions & Guard Arithmetic (`resolveAmbiguousMetricDefinition.nl`, `designJoinAndAggregationGuards.nl`, `resolveAccountingBasisAndPeriod.nl`, `planQuantitativeDerivation.nl`):**
   - Translate every business or math phrase precisely: denominator of rates/percentages (`CAST(num AS REAL) / NULLIF(denom, 0)`), inclusive vs exclusive date ranges, `COUNT(*)` vs `COUNT(col)` vs `COUNT(DISTINCT col)`, `INNER` vs `LEFT JOIN` (do zero-activity entities belong in the result?), and pre-aggregation via CTEs when joining two `1:N` child tables.
   - In financial/accounting tasks, confirm accrual vs cash basis, sign conventions (expenses/outflows, credit notes, parenthetical negatives), fiscal period alignment, YoY/QoQ/margin/bps formulas, and FX conversion timing.
   - In quantitative/math tasks, derive symbolically or structurally first, then verify numerically with exact arithmetic (`fractions.Fraction`, `decimal.Decimal`) and an independent brute-force/Monte-Carlo/boundary cross-check (`designIndependentCrossCheck.nl`, `auditUnitsBoundsAndSymmetry.nl`).

3. **Execute & Audit Against Real Data (`diagnoseSqlResultMismatch.nl`, `verifySqlEdgeCasesAndOrdering.nl`, `verifyMultiTableCrossFoot.nl`, `reconcileEdgeCasesAndNulls.nl`):**
   - Always execute read-only SQL queries against the real database and inspect row count, column count, column order, `NULL`s, duplicates, and magnitude sanity.
   - If a query returns `0` rows, `NULL`, or suspiciously large numbers, probe the actual filter values and intermediate CTE counts rather than guessing blindly.

4. **Format & Validate Final Output (`auditAnalyticalResult.nl`, `auditFormattingAndPrecision.nl`, `validateDeliverableContract.nl`, `writeAnswer.nl`):**
   - Verify exact output filename (`answer.sql`, `answer.txt`, `answer.json`, `report.json`), exact column projection (do NOT add extra helper columns when an exact column list is expected!), exact rounding/units/sign, and zero temporary files left behind.
