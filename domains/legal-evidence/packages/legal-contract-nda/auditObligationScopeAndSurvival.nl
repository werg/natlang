---
description: Audit party directionality (mutual vs unilateral), temporal scope (term vs survival), return/destruction duties, and permitted disclosure conditions in contracts.
args:
  clauseExcerpts: string
  targetObligations: string
returns: { partyDirectionality: string; temporalAndSurvivalRules: string[]; obligationFindings: string[] }
---
Audit `clauseExcerpts` against `targetObligations`:

1. **Party binding (`partyDirectionality`):** Confirm whether duties bind only the Receiving Party, only the Disclosing Party, or both mutually — never misattribute a unilateral restriction to the opposite party.
2. **Duration & survival (`temporalAndSurvivalRules`):** Separate agreement duration from post-termination confidentiality survival, trade-secret indefinite survival, and return/destruction-with-archival-copy carve-outs.
3. **Findings (`obligationFindings`):** Summarize exact grounded conclusions with span references for each target obligation.
