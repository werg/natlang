# SQLite Analytics Playbook

Use `sqliteVerifier` (`profileSqliteDatabase`, `probeColumnValues`, `inspectSqliteSchemaCompact`, `verifySqliteQuery`, `writeAndVerifySqlFile`) and `sqlHelper` (`quoteIdentifier`, `buildCardinalityProbeSql`, `buildDistinctValuesProbeSql`, `buildJoinFanoutProbeSql`, `detectSqlTraps`) directly inside `eval` instead of running 10+ ad-hoc `sqlite3` shell commands.

```ts
const profile = await sqliteVerifier.profileSqliteDatabase(sh, dbFile);
const values = await sqliteVerifier.probeColumnValues(sh, dbFile, tableName, [colA, colB]);
const check = await sqliteVerifier.verifySqliteQuery(sh, dbFile, candidateSql, { expectedColumns: 1 });
const saved = await sqliteVerifier.writeAndVerifySqlFile(env, dbFile, requestedOutputSqlPath, candidateSql);
```
For huge schemas or verbose query outputs, compact with `await compressOutput(profile.summaryText, question, { representation: 'text' })`.

1. **Profile the whole database in one turn.** Call `sqliteVerifier.profileSqliteDatabase(sh, dbFile)` to get all tables, columns, PKs, FKs, and exact row counts in one bounded summary, then call `sqliteVerifier.probeColumnValues(sh, dbFile, table, filterCols)` to inspect exact categorical literals and NULL rates before drafting SQL. Run exploratory queries via `sqliteVerifier.verifySqliteQuery(sh, dbFile, sql)` (which safely handles quoting for column names with spaces/punctuation) rather than nested double-quoted `sh("sqlite3 ...")` strings.
2. **Project ALL and ONLY the exact columns asked by the question.** Execution-accuracy SQL verifiers compare the exact returned tuple set. For multi-part questions (e.g., "Who is X? List Y"), project every requested column in the order asked. When listing entities from a table where two distinct records can share a name (check `COUNT(DISTINCT id)` vs `COUNT(DISTINCT name)`), keep the entity's primary `id` alongside its name if homonyms exist; otherwise omit unrequested diagnostic/count columns. Follow any provided formula literally (`AVG` vs `SUM`/`COUNT`, `CAST(... AS REAL)`, `LIMIT 1` for single-winner superlatives like "highest"/"most").
3. **Eliminate join fanout, implicit cross joins, and SQLite division/NULL traps:**
   - Never write comma-separated multi-table `FROM a, b` (implicit Cartesian cross join) or divide `COUNT(a.id) / COUNT(b.id)` across joined tables without `DISTINCT` (both count the joined rows and collapse to `1.0`). For independent counts/ratios across two tables, use independent scalar subqueries `(SELECT COUNT(*) ...) / CAST(NULLIF((SELECT COUNT(*) ...), 0) AS REAL)` or pre-aggregated CTEs.
   - Before joining a 1-to-many table into `SUM(...)`/`AVG(...)`, verify join cardinality (`sqlHelper.buildJoinFanoutProbeSql`) or pre-aggregate in a CTE.
   - SQLite truncates integer division (`3 / 2 = 1`). Multiply by `1.0` or `CAST(x AS REAL)` before dividing, and guard denominators with `NULLIF(denom, 0)` and explicit `IS NOT NULL` filters.
4. **Dry-run verify and write one clean read-only statement.** Call `sqliteVerifier.verifySqliteQuery(sh, dbFile, candidateSql, { expectedColumns, checkDuplicateRows: true })`, resolve every `trapWarnings` / `sanityWarnings` item (empty rows, all-NULL columns, unexpected duplicates, unit ratio), then persist via `sqliteVerifier.writeAndVerifySqlFile(env, dbFile, outputPath, candidateSql)`.

## Graduated Experience

<!-- kb:kb_91e106251f46 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** Write the final read-only SELECT into the task's exact requested SQL file (e.g. `answer.sql`) as the last step, then execute it against the workspace's SQLite database file and confirm non-empty, exact-column output.

<!-- kb:kb_6a8518f63fc4 -->
- **[pkg:sql-sqlite-analytics | lift=0.38]** SQLite analytics: discover real table names and columns first with `sqliteVerifier.inspectSqliteSchemaCompact(sh, dbFile)`, then check sample rows and filter values before writing the requested SQL file.

<!-- kb:kb_71e70c96c711 -->
- **[pkg:sql-sqlite-analytics | lift=0.34]** BIRD-SQL analytics: write one verified read-only SQLite query into answer.sql. Use buildPercentageRatioSql(numeratorExpr, denominatorExpr, alias, decimals) from sqlHelper.ts for percentage/ratio questions (e.g. percentage of Post Office zip codes), then writeAndVerifySqlFile(env, dbFile, "answer.sql", sql).

<!-- kb:kb_7b1fa72e8df8 -->
- **[pkg:sql-sqlite-analytics | lift=0.30]** BIRD-SQL single-pass: one batched sqlite3 -readonly -json call (sqlite_master + PRAGMA table_info + sample rows), then writeAndVerifySqlFile(env, dbFile, 'answer.sql', sql). Do NOT re-inspect or re-run after a verified write.
