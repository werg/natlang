---
description: Inspect the real SQLite schema (tables, columns, DDL).
args:
  dbFile: string
  table: string
returns: "{ tables: Array<{ name: string; sql: string }>; columns: Array<{ cid: number; name: string; type: string; notnull: number; dflt_value: string | null; pk: number }> }"
---
Run the read-only table list query against "dbFile" to get all non-internal tables.
Then run PRAGMA table_info("table") for the specified table to get its columns.
Return the tables and columns.