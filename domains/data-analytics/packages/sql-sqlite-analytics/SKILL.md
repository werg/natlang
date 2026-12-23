# SQLite Analytics Playbook

Use `sqlHelper.ts` exports in `eval` (`quoteIdentifier`, `buildSchemaProbeSql`, `buildCardinalityProbeSql`, `detectSqlTraps`, `normalizeResultRows`) alongside `reviewSqlPlan.nl` before finalizing `query.sql`.

1. **Inspect schema and real sample values first.** Never guess table names, column names, or string casing. Run `SELECT name, sql FROM sqlite_master WHERE type='table'` and inspect `PRAGMA table_info(...)` and `PRAGMA foreign_key_list(...)`, plus `LIMIT 5` sample rows and `DISTINCT` values for filter columns.
2. **Guard join cardinality.** Before joining two tables in an aggregation, verify whether the join key is unique on the joined side (`COUNT(*) vs COUNT(DISTINCT key)`). If joining a 1-to-many table before `SUM(...)`, pre-aggregate in a CTE to prevent double-counting.
3. **Avoid SQLite NULL, integer-division, and rounding traps:**
   - SQLite divides two integers with truncating integer division (`3 / 2 = 1`). Always multiply by `1.0` or `CAST(x AS REAL)` before dividing.
   - Guard denominators with `NULLIF(denom, 0)` and exclude or handle `NULL` values explicitly (`WHERE col IS NOT NULL`, `COUNT(col)` vs `COUNT(*)`).
   - Match the exact rounding precision (`ROUND(val, 2)` or `ROUND(val, 4)`) and column projection order requested in the prompt.
4. **Enforce deterministic ordering and clean single-statement output.** When the question asks for top-K or sorted output, include explicit tie-breakers in `ORDER BY`. Write one clean, read-only `SELECT` (or `WITH ... SELECT`) statement to `query.sql` and execute it against `database.sqlite` in read-only mode to verify non-empty, exact results.

## Graduated Experience

<!-- kb:kb_91e106251f46 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** Write the final read-only SELECT into query.sql as the very last step, then verify it by running it against database.sqlite and confirming non-empty output. Do not leave query.sql as a placeholder comment.

<!-- kb:kb_6a8518f63fc4 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** BIRD-SQL analytics: inspect the actual database schema first with `SELECT name FROM sqlite_master WHERE type='table'`, then inspect `PRAGMA table_info` and sample rows before writing `query.sql`.
