---
description: Classify a coarse batch of text records against an explicit label schema in a single model call.
args:
  taskInstruction: string
  allowedLabelsJson: string
  recordsJson: string
returns: "{ results: { id: string; label: string }[] }"
---
Classify every item in `recordsJson` (JSON array of `{ id, text }`) according to `taskInstruction` using ONLY labels from `allowedLabelsJson`:

1. Read `taskInstruction` and `allowedLabelsJson` carefully; every returned `label` MUST match one of the allowed labels verbatim.
2. Process every single record in `recordsJson` in input order without skipping or merging IDs.
3. Return `{ results: [ { id, label }, ... ] }` with one entry per input record and no extra commentary.
