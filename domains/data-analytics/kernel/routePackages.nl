---
description: Route a data analytics, SQL, or financial reporting task to the minimal matching domain packages.
args:
  taskSummary: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: string[]
---
Select the smallest set of domain packages from `candidatePackages` genuinely needed to complete `taskSummary`, using `matchedReasons`.

1. Select `sql-sqlite-analytics` whenever the workspace or task involves a SQLite database (`.sqlite`, `.db`), relational tables, joins, or writing `query.sql`.
2. Select `data-spreadsheet-finance` whenever the workspace or task involves CSV/JSON ledgers, FX conversion, budgets, margins, or writing `report.json`.
3. Include both only when a single task genuinely bridges SQLite extraction and spreadsheet/financial reconciliation; drop incidental matches on generic words like "data" or "report".
4. Return only package names appearing in `candidatePackages`, ordered most central first.
