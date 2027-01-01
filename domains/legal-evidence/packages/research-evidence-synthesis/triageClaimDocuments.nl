---
description: Triage candidate documents for a factual or scientific claim to identify primary evidence, cross-document conflicts, and whether additional corpus search is needed before rendering a verdict.
args:
  claimId: string
  claimText: string
  candidatePacketText: string
returns: { primaryDocIds: number[]; keySentenceEvidence: string[]; conflictsObserved: string[]; needMoreCorpusSearch: boolean; searchTermsIfNeeded: string[] }
---
Review `candidatePacketText` for `claimText` (`claimId`):

1. **Separate primary vs tangential documents (`primaryDocIds`):** Identify which documents actually test or state the exact relation, mechanism, entity, or population in `claimText` vs documents that merely share keywords.
2. **Extract key sentences (`keySentenceEvidence`):** Quote or pinpoint the exact `(doc_id, sentence_index)` items that directly confirm, qualify, or negate `claimText`.
3. **Detect cross-document conflicts (`conflictsObserved`):** Flag if two documents report opposite directions, different populations, or conditional effects.
4. **Decide search sufficiency (`needMoreCorpusSearch`, `searchTermsIfNeeded`):** Set `needMoreCorpusSearch: true` with concrete alternative terms (synonyms, gene/drug aliases, mechanism names) if top-K candidates leave the claim unresolved.
