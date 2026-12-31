---
description: Classify a coarse batch of text records against an explicit label schema in a single direct JSON call without eval or shell tools.
args:
  taskInstruction: string
  allowedLabelsJson: string
  recordsJson: string
returns: "{ results: { id: string; label: string }[] }"
readout: json
withhold: [delegate, bash, python, list_files, search_files, read_file, write_file, edit_file]
budget:
  maxTurns: 3
---
Classify every item in `recordsJson` (JSON array of `{ id, text }`) according to `taskInstruction` using ONLY labels from `allowedLabelsJson`:

1. Read `taskInstruction` and `allowedLabelsJson` carefully; every returned `label` MUST match one of the allowed labels verbatim.
2. Classify every record in `recordsJson` directly in input order, preserving every ID one-to-one with no omissions or duplicates.
3. No tools or `eval` exist in this call — NEVER emit any tool call or `eval` block.
4. Reply directly in plain text with ONLY the raw JSON object `{ "results": [ { "id": "...", "label": "..." }, ... ] }`.
