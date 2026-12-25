---
description: Inspect the real SQLite schema (tables, columns, DDL) before writing a query.
args:
  dbFile: string
  table: string
returns: "{ tables: Array<{ name: string; sql: string }>; columns: Array<{ cid: number; name: string; type: string; notnull: number; dflt_value: string | null; pk: number }> }"
---
Inspect the real schema of the database file at "dbFile".

1. Run the read-only table list query (SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name).
2. For the table named "table", run PRAGMA table_info("table") to get its columns.
3. Return the list of tables (name + sql) and the column list for the specified table.

Do NOT write query.sql or any other file. Do NOT execute mutating statements.