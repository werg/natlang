---
description: Resolve apparent contradictions across multiple candidate documents by separating primary experimental results from background hypotheses, differing populations, or genuine refutations.
args:
  claimText: string
  candidateDocumentsWithNumberedSentences: string
returns: { consensusLabel: string; decisiveDocIds: number[]; resolutionRationale: string }
---
Resolve multi-document evidence for `claimText` across `candidateDocumentsWithNumberedSentences`:

1. **Distinguish findings from framing:** Prioritize explicit Results/Conclusions sentences over Introduction background remarks or speculative Discussion sentences.
2. **Check scope alignment:** Confirm which document(s) actually test the exact entity, intervention, and outcome named in `claimText`.
3. **Output (`consensusLabel`, `decisiveDocIds`, `resolutionRationale`):** Choose the single best-grounded label and cite only the decisive document(s).
