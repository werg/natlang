# SQLite Analytics Playbook

Use `sqliteVerifier.ts` (`inspectSqliteDatabase`, `verifySqliteQuery`, `writeAndVerifySqlFile`) and `sqlHelper.ts` (`quoteIdentifier`, `buildCardinalityProbeSql`, `detectSqlTraps`, `normalizeResultRows`) in `eval` alongside `reviewSqlPlan.nl` before finalizing the requested `.sql` file (`answer.sql` or `query.sql` per the task prompt).

```ts
const schema = await sqliteVerifier.inspectSqliteDatabase(sh, dbFile, { sampleLimit: 3 });
const check = await sqliteVerifier.verifySqliteQuery(sh, dbFile, candidateSql);
const saved = await sqliteVerifier.writeAndVerifySqlFile(env, dbFile, outputSqlPath, candidateSql);
```
For large schemas or verbose query diagnostics, compact with `await compressOutput(schema.summaryText, question, { representation: 'text' })`.

1. **Inspect schema and real sample values first.** Run `SELECT name, sql FROM sqlite_master WHERE type='table'` and inspect `PRAGMA table_info(...)`, `PRAGMA foreign_key_list(...)`, `LIMIT 5` sample rows, and `DISTINCT` values for filter columns before drafting SQL.
2. **Project ONLY the exact columns asked by the question.** Execution-accuracy SQL verifiers compare the exact returned tuple set. Return strictly the requested column(s) in the requested order—omit extra diagnostic, ID, count, or label columns unless the question explicitly asks for them. Follow any provided `evidence` formula literally (`AVG` vs `SUM`/`COUNT`, `CAST(... AS REAL)`, `LIMIT 1` for single-winner superlatives like "highest"/"most").
3. **Guard join cardinality and SQLite division/NULL semantics:**
   - Before joining two tables in an aggregation, verify whether the join key is unique on the joined side (`COUNT(*) vs COUNT(DISTINCT key)`). If joining a 1-to-many table before `SUM(...)`, pre-aggregate in a CTE to prevent double-counting.
   - SQLite uses truncating integer division (`3 / 2 = 1`). Multiply by `1.0` or `CAST(x AS REAL)` before dividing, and guard denominators with `NULLIF(denom, 0)` and explicit `IS NOT NULL` filters.
4. **Write one clean, verified read-only statement to the exact requested SQL file.** Write a single read-only `SELECT` (or `WITH ... SELECT`) statement to the exact filename named in the task prompt (`answer.sql` or `query.sql`), run it against `database.sqlite`, and confirm the returned column count, row count, and sample values match the question verbatim.

## Graduated Experience

<!-- kb:kb_91e106251f46 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** Write the final read-only SELECT into the task's requested SQL file (`answer.sql` or `query.sql`) as the last step, then execute it against `database.sqlite` and confirm non-empty, exact-column output.

<!-- kb:kb_6a8518f63fc4 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** SQLite analytics: inspect the actual database schema first with `SELECT name FROM sqlite_master WHERE type='table'`, then inspect `PRAGMA table_info` and sample rows before writing the final SQL file.

<!-- kb:kb_f4ba86454f8e -->
- **[pkg:sql-sqlite-analytics | lift=0.25]** BIRD-SQL: the real database file is the exact filename listed by ls (e.g. database.sqlite), never a guessed database.sqlite. Run sqlite3 "<exact-filename>" ".tables" and PRAGMA table_info(<table>), then write the single read-only SELECT into query.sql and run it back.

<!-- kb:kb_2ee2bf7b9c01 -->
- **[pkg:sql-sqlite-analytics | lift=0.25]** SQLite analytics: use sqliteVerifier.inspectSqliteDatabase(sh, dbFile) to inspect schema, then writeAndVerifySqlFile(env, dbFile, "query.sql", sql) to persist and verify.
