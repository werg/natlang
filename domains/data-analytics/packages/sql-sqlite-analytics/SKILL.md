# SQLite Analytics Playbook

Use `sqliteVerifier.ts` (`inspectSqliteSchemaCompact`, `inspectSqliteDatabase`, `verifySqliteQuery`, `writeAndVerifySqlFile`) and `sqlHelper.ts` (`quoteIdentifier`, `buildCardinalityProbeSql`, `detectSqlTraps`, `normalizeResultRows`) in `eval` alongside `reviewSqlPlan.nl` before finalizing the exact `.sql` filename requested by the task prompt (e.g. `answer.sql`).

```ts
const schema = await sqliteVerifier.inspectSqliteSchemaCompact(sh, dbFile);
const check = await sqliteVerifier.verifySqliteQuery(sh, dbFile, candidateSql);
const saved = await sqliteVerifier.writeAndVerifySqlFile(env, dbFile, requestedOutputSqlPath, candidateSql);
```
For large schemas or verbose query diagnostics, compact with `await compressOutput(schema.summaryText, question, { representation: 'text' })`.

1. **Inspect schema and real sample values first.** Call `sqliteVerifier.inspectSqliteSchemaCompact(sh, dbFile)` (one fast command for all tables, columns, PKs, and FKs), then inspect `LIMIT 5` sample rows and `DISTINCT` values for filter columns before drafting SQL.
2. **Project ONLY the exact columns asked by the question.** Execution-accuracy SQL verifiers compare the exact returned tuple set. Return strictly the requested column(s) in the requested order—omit extra diagnostic, ID, count, or label columns unless the question explicitly asks for them. Follow any provided `evidence` formula literally (`AVG` vs `SUM`/`COUNT`, `CAST(... AS REAL)`, `LIMIT 1` for single-winner superlatives like "highest"/"most").
3. **Guard join cardinality and SQLite division/NULL semantics:**
   - Before joining two tables in an aggregation, verify whether the join key is unique on the joined side (`COUNT(*) vs COUNT(DISTINCT key)`). If joining a 1-to-many table before `SUM(...)`, pre-aggregate in a CTE to prevent double-counting.
   - SQLite uses truncating integer division (`3 / 2 = 1`). Multiply by `1.0` or `CAST(x AS REAL)` before dividing, and guard denominators with `NULLIF(denom, 0)` and explicit `IS NOT NULL` filters.
4. **Write one clean, verified read-only statement to the exact requested SQL file.** Write a single read-only `SELECT` (or `WITH ... SELECT`) statement to the exact filename named in the task prompt (such as `answer.sql`), run it against the workspace's actual SQLite database file, and confirm non-empty rows, zero all-NULL columns, and exact column count/order before finishing.

## Graduated Experience

<!-- kb:kb_91e106251f46 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** Write the final read-only SELECT into the task's exact requested SQL file (e.g. `answer.sql`) as the last step, then execute it against the workspace's SQLite database file and confirm non-empty, exact-column output.

<!-- kb:kb_6a8518f63fc4 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** SQLite analytics: discover real table names and columns first with `sqliteVerifier.inspectSqliteSchemaCompact(sh, dbFile)`, then check sample rows and filter values before writing the requested SQL file.
