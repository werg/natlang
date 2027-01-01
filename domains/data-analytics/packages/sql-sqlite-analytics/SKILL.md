# SQLite Analytics Playbook

Compose the `.nl` thinking procedures (`translateQuestionToSql.nl`, `reviewSqlPlan.nl`, `diagnoseSqlResultMismatch.nl`) with the crisp execution helpers in `sqliteVerifier.ts` and `sqlHelper.ts`:

```ts
const profile = await sqliteVerifier.profileSqliteDatabase(sh, dbFile);
const values = await sqliteVerifier.probeColumnValues(sh, dbFile, tableName, [colA, colB]);
const check = await sqliteVerifier.verifySqliteQuery(sh, dbFile, candidateSql, { expectedColumns: 1 });
const saved = await sqliteVerifier.writeAndVerifySqlFile(env, dbFile, requestedOutputSqlPath, candidateSql);
```

1. **Profile the real database first:** Run `sqliteVerifier.profileSqliteDatabase(sh, dbFile)` and `sqliteVerifier.probeColumnValues(...)` so every table name, column name, foreign key, and categorical literal is observed rather than guessed. Compact huge schemas with `await compressOutput(profile.summaryText, question, { representation: 'text' })`.
2. **Translate & audit via `.nl` procedures:** Call `translateQuestionToSql.nl` to structure CTEs and exact filters, then `reviewSqlPlan.nl` + `sqlHelper.detectSqlTraps(sql)` to catch join fan-out, integer division, `NULLIF` omissions, and non-SQLite dialect syntax before running.
3. **Diagnose anomalies systematically:** If execution produces 0 rows, `NULL`s, or unexpected magnitudes, call `diagnoseSqlResultMismatch.nl` and run its targeted probe rather than trial-and-error guessing.
4. **Verify & write atomically:** Execute `sqliteVerifier.writeAndVerifySqlFile` so the persisted `.sql` file is guaranteed to be a single valid read-only statement matching observed passing output.
