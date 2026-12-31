---
description: Classify a coarse batch of text records against an explicit label schema in a single direct JSON call.
args:
  taskInstruction: string
  allowedLabelsJson: string
  recordsJson: string
returns: "{ results: { id: string; label: string }[] }"
readout: json
withhold: [delegate, bash, python, list_files, search_files, read_file, write_file, edit_file]
budget:
  maxTurns: 3
  turnTokens: 2048
---
Classify every item in `recordsJson` (JSON array of `{ id, text }`) according to `taskInstruction` using ONLY labels from `allowedLabelsJson`:

1. Read `taskInstruction` and `allowedLabelsJson` carefully; every returned `label` MUST match one of the allowed labels verbatim.
2. Classify every record in `recordsJson` directly in input order, preserving every ID one-to-one with no omissions or duplicates.
3. Reply directly with ONLY the compact raw JSON object `{ "results": [ { "id": "...", "label": "..." }, ... ] }`.
