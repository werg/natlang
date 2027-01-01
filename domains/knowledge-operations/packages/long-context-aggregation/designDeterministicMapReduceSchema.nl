---
description: Design an exact record parser, strict JSON classification schema, coarse batch size, and deterministic reducer for long-context counting, comparison, or ranking questions.
args:
  question: string
  contextHeadAndStats: string
returns: { recordPattern: string; allowedLabels: string[]; batchPromptContract: string; reducerFormula: string; coverageAssertions: string[] }
---
Design a rock-solid Map-Reduce plan for `question` using `contextHeadAndStats`:

1. **Exact record parsing (`recordPattern`):** Specify the exact regex/delimiter capturing record ID, user/date metadata, and payload text without splitting multi-line entries across chunks.
2. **Strict Map contract (`allowedLabels`, `batchPromptContract`):** Enumerate the exact allowed label vocabulary and compact JSON output format for coarse parallel `askBatch` calls (~25–40 items per batch).
3. **Deterministic Reduce (`reducerFormula`, `coverageAssertions`):** Specify exact JS/Python tallying, filtering (date/user subsets), tie-breaking, and assertions (`classifiedCount === totalRecords`, zero unknown labels).
