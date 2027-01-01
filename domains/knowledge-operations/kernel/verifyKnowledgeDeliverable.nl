---
description: Verify that a knowledge-operations deliverable matches exact requested schema, answer granularity, citations, arithmetic totals, and formatting constraints before finalizing.
args:
  taskPrompt: string
  proposedDeliverable: string
  supportingEvidence: string
  outputPath: string
returns: { approved: boolean; granularityIssues: string[]; schemaOrCitationIssues: string[]; policyOrConstraintIssues: string[]; fixInstruction: string }
---
Audit `proposedDeliverable` (target `outputPath`) against `taskPrompt` and `supportingEvidence`:

1. **Answer granularity (`granularityIssues`):** Check that short-answer phrases match the exact scope asked (e.g. city name alone vs full address, exact year vs full date, exact singular/plural wording from source docs, exact letter choice if multiple-choice).
2. **Schema & citations (`schemaOrCitationIssues`):** Verify exact JSON keys (`answer`, `supporting_docs`, `predictions`, `decision`, etc.), no markdown fences or extra wrapper text, valid referenced document IDs, and arithmetic consistency.
3. **Policy & hard constraints (`policyOrConstraintIssues`):** Verify that every explicit policy rule, approval threshold, paragraph/word/divider constraint, and untrusted-input defense was respected.
4. Set `approved: true` only when all three issue lists are empty; otherwise give one concrete `fixInstruction`.
