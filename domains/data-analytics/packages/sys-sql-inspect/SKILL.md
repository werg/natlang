# Read-Only SQLite Schema Inspection Playbook

Compose `inspectSchema.nl` and `mapNaturalLanguageToSchemaValues.nl` with `runReadOnlyQuery` (`isSafeDbFile`, `isReadOnlyQuery`) and `sqlInspectHelpers` (`validateQueryAgainstSchema`).

## First-Principles Schema Discovery
1. **Verify DB Path & Safety First:** Only open existing relative SQLite paths passing `runReadOnlyQuery.isSafeDbFile`, and run strictly read-only queries (`SELECT` / `WITH` / `PRAGMA table_info` / `PRAGMA foreign_key_list`).
2. **Map Every Phrase to Real Schema & Values (`mapNaturalLanguageToSchemaValues.nl`):**
   - Inspect `sqlite_master` DDL, foreign keys, primary keys, and row counts for every table before drafting joins.
   - Probe `SELECT DISTINCT <col> FROM <tbl> LIMIT 30` on EVERY categorical/status/date column referenced in the question so filters never fail silently on `'YES'` vs `'Y'` vs `1`, casing, trailing spaces, or date formatting.
   - Validate candidate SQL against the live schema with `sqlInspectHelpers.validateQueryAgainstSchema` before writing deliverables.
