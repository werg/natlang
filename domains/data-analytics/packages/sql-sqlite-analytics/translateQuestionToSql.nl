---
description: Translate a natural-language analytics question plus profiled SQLite schema and observed categorical values into a clean, CTE-structured read-only SQLite query plan.
args:
  question: string
  schemaProfile: string
  observedValues: string
  requestedOutputColumns: string
returns: { grainAndTables: string; joinStrategy: string; filterAndNullRules: string[]; candidateSql: string; verificationAssertions: string[] }
---
Design a read-only SQLite query answering `question` using `schemaProfile`, `observedValues`, and `requestedOutputColumns`:

1. **Grain & table selection (`grainAndTables`):** Identify the exact entity grain of the answer and every table required. Prefer CTEs (`WITH ...`) to aggregate many-side tables to the parent key BEFORE joining to another many-side table so counts and sums never fan out.
2. **Join strategy (`joinStrategy`):** Specify explicit `INNER JOIN` vs `LEFT JOIN` with exact `ON` keys from the real schema, never implicit comma joins. Quote identifiers containing spaces or reserved words with double quotes.
3. **Filters, casts & NULLs (`filterAndNullRules`):** Use ONLY exact string literals observed in `observedValues` (matching case and whitespace). Cast numerators with `CAST(... AS REAL)` before division, wrap denominators with `NULLIF(denom, 0)`, and use SQLite-compatible date/string functions (`strftime`, `substr`, `printf`).
4. **Candidate query & checks (`candidateSql`, `verificationAssertions`):** Emit one clean, single-statement `SELECT`/`WITH` query with exact requested columns, explicit `ORDER BY` tie-breakers, and concrete post-execution assertions (non-empty rows, expected column count, no unexpected `NULL`s, plausible magnitude).
