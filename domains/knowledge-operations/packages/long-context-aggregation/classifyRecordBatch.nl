---
description: Classify a coarse batch of text records against an explicit label schema in a single direct model call.
args:
  taskInstruction: string
  allowedLabelsJson: string
  recordsJson: string
returns: "{ results: { id: string; label: string }[] }"
withhold: [delegate, bash, python, list_files, search_files, read_file, write_file, edit_file]
budget:
  maxTurns: 2
---
Classify every item in `recordsJson` (JSON array of `{ id, text }`) according to `taskInstruction` using ONLY labels from `allowedLabelsJson`:

1. Read `taskInstruction` and `allowedLabelsJson` carefully; every returned `label` MUST match one of the allowed labels verbatim.
2. Classify every record in `recordsJson` directly in your own reasoning in input order, preserving every ID one-to-one.
3. Call `return_result` immediately in this single turn with `{ results: [ { id, label }, ... ] }`.
