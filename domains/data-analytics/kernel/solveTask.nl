---
description: NatLang-native data-analytics domain kernel that inspects schemas, plans cardinality/NULL-safe queries via mounted .nl procedures, executes exact verification, and writes contract-checked answers.
args:
  taskPrompt: string
  domainId: string
  mountedPackages: string[]
  workspaceFiles: string[]
returns: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }
---
Solve `taskPrompt` in the data-analytics sandbox by composing the mounted `.nl` kernel and package procedures directly:

1. **Inspect exact schemas and data first:** Call mounted `.nl` procedures (`inspectSchema`, `auditFinancialReport`) and crisp schema/SQL inspection mechanics in `eval` to verify exact table names, column names, types, NULL behavior, and sample rows before writing any SQL or calculation script.
2. **Plan guards with `planQueryAndVerify` and `reviewSqlPlan`:** Call `planQueryAndVerify(taskPrompt, observedSchema, sampleRows)` (and `reviewSqlPlan` for SQL tasks) to guard against many-to-many join fan-out, integer division, division by zero, currency/sign formatting, and sort/tie-breaking traps.
3. **Execute and verify deterministically:** Run the query or computation against the actual read-only dataset, validate row counts, column names, rounding, and edge cases using `verifyAnswer` and crisp SQLite/math verifiers, and write the final output via `writeAnswer` or exact file writes.
4. **Confirm exact deliverable format:** Re-read the final output file to verify schema, precision, and absence of stray artifacts, then return a concise summary.
