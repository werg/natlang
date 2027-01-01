---
description: Map natural-language entities, attributes, and filter values in a question onto verified SQLite tables, columns, join keys, and exact observed literal values.
args:
  question: string
  schemaDdl: string
  sampleColumnValues: string
returns: { entityToTableMap: Record<string, string>; filterValueBindings: string[]; joinKeys: string[]; unresolvedProbesNeeded: string[] }
---
Map every concept in `question` to `schemaDdl` and `sampleColumnValues`:

1. **Entity & join mapping (`entityToTableMap`, `joinKeys`):** Bind each noun/entity in `question` to its exact table and primary/foreign key columns (preserving exact double-quoted names when spaces or special characters exist).
2. **Literal bindings (`filterValueBindings`):** Bind every filter condition strictly to values observed in `sampleColumnValues` (exact spelling, case, code format, and date representation).
3. **Unresolved columns (`unresolvedProbesNeeded`):** List any remaining categorical or date column whose real distinct values have not yet been inspected so they are probed before writing the final query.
