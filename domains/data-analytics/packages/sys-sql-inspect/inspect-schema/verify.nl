---
description: Verify the schema inspection output is complete and valid.
args:
  tables: string
  columns: string
returns: "{ valid: boolean; issues: string[] }"
---
Check that the tables list is non-empty and the columns list is non-empty.
Return { valid: true } if both are present, otherwise { valid: false, issues: [...] }.