---
description: Plan span-grounded legal or multi-document evidence auditing with explicit contradiction checks and abstention thresholds.
args:
  taskPrompt: string
  documentInventory: string
  claimsOrHypotheses: string
returns: "{ retrievalStrategy: string[]; contradictionChecks: string[]; abstentionCriteria: string[]; citationValidationRules: string[] }"
---
Given `taskPrompt`, `documentInventory`, and `claimsOrHypotheses`:

1. Plan a deterministic `retrievalStrategy` (e.g., programmatic span slicing, keyword/clause indexing, parallel `askBatch` over document chunks) so no relevant clause, carve-out, or cross-document footnote is missed.
2. Specify `contradictionChecks` that look explicitly for exceptions, negations, "except", "notwithstanding", survival periods, or conflicting empirical findings across documents.
3. Define strict `abstentionCriteria` separating genuine `not_mentioned` / `NOT_ENOUGH_INFO` from weak paraphrased entailment or contradiction — never invent evidence when the text is silent.
4. List `citationValidationRules` confirming every cited span ID or `(doc_id, sentence_index)` exists in the source index and that abstained items carry empty citation lists.
