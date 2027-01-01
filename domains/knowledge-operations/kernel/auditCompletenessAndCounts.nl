---
description: Audit record coverage, exact aggregate counts, tie-breaking, missing IDs, and format constraints before emitting a knowledge-operations deliverable.
args:
  taskPrompt: string
  inputRecordCount: number
  processedSummaryAndCandidateAnswer: string
returns: { completeAndConsistent: boolean; coverageGaps: string[]; tieOrFormattingRisks: string[]; requiredCorrections: string[] }
---
Audit `processedSummaryAndCandidateAnswer` against `taskPrompt` and `inputRecordCount`:

1. **Coverage check (`coverageGaps`):** Confirm 100% of input records/IDs were accounted for (no silently dropped chunks, truncated files, or unparsed trailing lines).
2. **Ties & format (`tieOrFormattingRisks`):** Check whether top/bottom counts have ties, whether exact label casing/wording matches the prompt's allowed taxonomy, and whether numeric/date formats match the requested granularity.
3. **Decision (`completeAndConsistent`, `requiredCorrections`):** Return `true` only when counts reconcile 100% and output formatting matches the contract verbatim.
