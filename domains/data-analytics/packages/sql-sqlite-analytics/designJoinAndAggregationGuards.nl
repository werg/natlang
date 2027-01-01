---
description: Design fan-out-proof CTE joins, DISTINCT/GROUP BY grain boundaries, NULL-safe LEFT JOIN filters, and SQLite arithmetic casts before writing SQL.
args:
  question: string
  tableSchemasAndKeyStats: string
  proposedTablesAndMetrics: string
returns: { entityGrain: string; joinCardCheck: string[]; cteArchitecture: string[]; nullAndDivisionGuards: string[] }
---
Design join and aggregation invariants for `question` using `tableSchemasAndKeyStats` and `proposedTablesAndMetrics`:

1. **Entity grain (`entityGrain`, `joinCardCheck`):** State the exact output grain (1 row per what?) and verify whether each join edge is `1:1`, `N:1`, `1:N`, or `M:N`. Flag any path where joining two `1:N` branches would duplicate rows before `SUM`/`COUNT`.
2. **CTE architecture (`cteArchitecture`):** Pre-aggregate any `1:N` branch to the parent grain in separate CTEs before joining; choose `LEFT JOIN` (with child predicates in `ON` and `COUNT(child.pk)`) when zero-count parents must survive, or `INNER JOIN` when only matched rows belong.
3. **Arithmetic & NULL guards (`nullAndDivisionGuards`):** Enforce `CAST(... AS REAL)` before division, `NULLIF(denom, 0)` on denominators, `NOT EXISTS` instead of NULL-hazardous `NOT IN`, and explicit cleaning if numeric columns contain string/empty values.
