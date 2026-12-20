---
description: Synthesize evidence across candidate documents to verify or refute a factual claim with exact sentence citations.
args:
  claimId: string
  claimText: string
  numberedDocumentsText: string
returns: "{ claim_id: string; label: \"SUPPORT\" | \"CONTRADICT\" | \"NOT_ENOUGH_INFO\"; evidence: Array<{ doc_id: number; sentences: number[] }>; rationale: string }"
---
Verify `claimText` (`claimId`) strictly against the numbered sentences in `numberedDocumentsText`:

1. Compare every factual element of `claimText` (subject, direction of effect, magnitude/quantifier, population, condition) against the candidate document sentences.
2. Return `"SUPPORT"` if one or more sentences directly establish the claim, `"CONTRADICT"` if one or more sentences directly refute or state an incompatible finding, and `"NOT_ENOUGH_INFO"` if the documents only discuss related topics without confirming or refuting the claim.
3. For `"SUPPORT"` or `"CONTRADICT"`, populate `evidence` with exact `{ doc_id, sentences }` pairs using the 0-based sentence indices from `numberedDocumentsText`. For `"NOT_ENOUGH_INFO"`, return `evidence: []`.
4. Summarize the cross-document resolution concisely in `rationale`.
