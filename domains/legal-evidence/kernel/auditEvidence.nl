---
description: Plan span-grounded legal or multi-document evidence auditing with explicit contradiction checks and abstention thresholds.
args:
  taskPrompt: string
  documentInventory: string
  claimsOrHypotheses: string
returns: "{ retrievalStrategy: string[]; contradictionChecks: string[]; abstentionCriteria: string[]; citationValidationRules: string[] }"
---
Given `taskPrompt`, `documentInventory`, and `claimsOrHypotheses`:

1. Plan a deterministic `retrievalStrategy` (e.g., `citationVerification.buildCitationIndex` + `retrieveRelevantCitations` with neighbor carve-out expansion, parallel `await askBatch(prompts, { concurrency: 4, instruction })` over claims/chunks, and `await compressOutput(text, goal, { representation: 'text' })` for oversized documents) so no relevant clause, carve-out, or cross-document footnote is missed.
2. Specify `contradictionChecks` using `citationVerification.detectExceptionAndNegationCues` to inspect exceptions, negations, "except", "notwithstanding", survival periods, or conflicting empirical findings across documents.
3. Define strict `abstentionCriteria` separating genuine `not_mentioned` / `NOT_ENOUGH_INFO` from weak paraphrased entailment or contradiction — keep abstained citations strictly empty.
4. List `citationValidationRules` running `citationVerification.verifyVerdictBatch` (or `verifyStructuredEntailment`) so every cited span ID or `(doc_id, sentence_index)` exists in the source index, has lexical grounding, and flags exception/carve-out warnings before writing output.
