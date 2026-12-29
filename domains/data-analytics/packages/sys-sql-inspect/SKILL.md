# Read-Only SQLite Inspection Playbook

Use `sqlInspectHelpers` (`buildTableListSql`, `buildColumnListSql`, `validateQueryAgainstSchema`) and `runReadOnlyQuery` (`isReadOnlyQuery`, `isSafeDbFile`, `buildSqlite3Command`) alongside `inspectSchema.nl` to inspect SQLite schemas safely without mutating the database.

1. Confirm the database filename is workspace-relative (`runReadOnlyQuery.isSafeDbFile(dbFile)`).
2. Inspect all tables and columns once in read-only mode before running ad-hoc filter probes; avoid repeating wide `PRAGMA table_info` or full-table dumps across multiple shell turns.
3. Validate that every candidate query is read-only (`runReadOnlyQuery.isReadOnlyQuery(sql)`) and references real schema tables (`sqlInspectHelpers.validateQueryAgainstSchema(sql, tables)`) before finalizing.

