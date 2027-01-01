# SQLite & Relational Analytics Playbook

Compose the mounted `.nl` procedures (`translateQuestionToSql.nl`, `reviewSqlPlan.nl`, `diagnoseSqlResultMismatch.nl`, `designJoinAndAggregationGuards.nl`, `resolveAmbiguousMetricDefinition.nl`, `verifySqlEdgeCasesAndOrdering.nl`) with crisp helpers in `sqliteVerifier.ts` (`profileSqliteDatabase`, `probeColumnValues`, `verifySqliteQuery`, `writeAndVerifySqlFile`) and `sqlHelper.ts` (`detectSqlTraps`).

## First-Principles SQLite Craft

1. **Profile Schema & Probe Real Values First (Zero Guessing!):**
   - Inspect exact table/column names, primary/foreign keys, column types, and sample rows via `sqliteVerifier.profileSqliteDatabase(...)` (or preflight digest).
   - For EVERY categorical filter (`status`, `country`, `gender`, `category`, `type`, `school_type`, `date`), run `sqliteVerifier.probeColumnValues(...)` or `SELECT DISTINCT col FROM tbl LIMIT 30` so you match the **exact** stored spelling, casing, abbreviations (`'CA'` vs `'California'`, `'F'` vs `'Female'`, `'YES'` vs `'1'`), and date string format (`'YYYY-MM-DD'` vs `'YYYYMMDD'` vs `'MM/DD/YYYY'`).
   - Quote any identifier containing spaces, hyphens, or SQL keywords with double quotes (`"Free Meal Count (K-12)"`, `"Order"`).

2. **Eliminate Join Fan-Out & Projection Errors (`designJoinAndAggregationGuards.nl`):**
   - Whenever aggregating values across two tables, verify key uniqueness first. If two `1:N` child tables join to the same parent, aggregate EACH child table in its own CTE (`WITH a AS (... GROUP BY parent_id), b AS (... GROUP BY parent_id)`) BEFORE joining them!
   - Choose `INNER JOIN` vs `LEFT JOIN` intentionally: when asking "how many X per Y (including Y with zero X)", use `LEFT JOIN` + `COUNT(child.id)` (NOT `COUNT(*)`, which counts 1 for a `NULL` left-join row!) and put child filters in `ON`, not `WHERE`.
   - Select **ONLY** the exact columns the question asks for! Extra diagnostic columns cause exact-resultset verifiers to fail even when the logic is right!

3. **SQLite-Specific Semantics (`verifySqlEdgeCasesAndOrdering.nl`):**
   - **Integer division:** `5 / 2` evaluates to `2` in SQLite! ALWAYS write `CAST(num AS REAL) / NULLIF(denom, 0)` (or `1.0 * num / NULLIF(denom, 0)`).
   - **String vs numeric storage:** SQLite has dynamic typing — if a numeric column stores text like `'1,234'` or `'N/A'` or `''`, inspect distinct non-numeric values before casting (`CAST(REPLACE(col, ',', '') AS REAL)`).
   - **Ties & Top-K:** When a question asks for "the highest / lowest / top N" and ties may exist, check whether `ORDER BY metric DESC LIMIT 1` vs `WHERE metric = (SELECT MAX(metric) ...)` or `DENSE_RANK()` matches the question's phrasing ("which student(s)", "list all", vs "the single top").
   - **`NOT IN` with NULLs:** `x NOT IN (SELECT y ...)` returns **empty** if ANY `y` is `NULL`! Prefer `NOT EXISTS (...)` or `WHERE y IS NOT NULL`.
   - **Single clean statement:** Emit one clean read-only `SELECT`/`WITH` statement (no trailing debug queries, no temp tables), verified live via `sqliteVerifier.writeAndVerifySqlFile(...)`.
