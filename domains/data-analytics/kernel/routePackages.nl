---
description: Route a data analytics, SQL, financial spreadsheet, or quantitative verification task to the minimal matching domain packages.
args:
  taskSummary: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: string[]
---
Select the smallest set of domain packages from `candidatePackages` genuinely needed to complete `taskSummary`, using `matchedReasons`:

1. Select `sql-sqlite-analytics` (and `sys-sql-inspect` when deep schema inspection is needed) whenever the task involves a SQLite database (`.sqlite`, `.db`), relational tables, joins, or writing `.sql`.
2. Select `data-spreadsheet-finance` whenever the task involves CSV/Excel/JSON financial tables, ledgers, FX conversion, budgets, margins, ratios, or `report.json`.
3. Select `math-verification` whenever the task requires symbolic, exact-rational, combinatorics, probability, or quantitative derivation written to `answer.txt`.
4. Include `sys-answer-writer` whenever the task writes a structured final answer or report file requiring format verification.
5. Return only package names appearing in `candidatePackages`, ordered most central first.
