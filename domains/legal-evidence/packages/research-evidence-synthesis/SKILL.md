# Multi-Document Scientific & Biomedical Evidence Synthesis Playbook

Compose the mounted `.nl` procedures (`triageClaimDocuments.nl`, `synthesizeCrossDocEvidence.nl`, `adjudicateBiomedicalEvidence.nl`, `evaluateStudyDesignAndDirectionality.nl`, `resolveConflictingFindings.nl`, `verifySentenceCitationMinimality.nl`) with crisp indexing and validation in `evidenceIndex.ts` (`buildClaimEvidencePacket`, `rankCandidateDocuments`, `formatNumberedSentences`, `validateClaimVerdicts`).

## First-Principles Scientific Evidence Verification

1. **Build ALL Compact Numbered Evidence Packets in ONE `eval` Call:**
   - Call `evidenceIndex.buildClaimEvidencePacket(claims, documents, { topK: 3 })` inside `eval` so candidate abstracts/documents appear with exact 0-based sentence indices without dumping raw corpus JSON to bash stdout.
   - **Never spawn serial per-claim nested `.nl` subcalls.** Adjudicate the compact packets in 1–2 batched turns (or parallelize via `askBatch(...)`), and expand retrieval (`topK: 6` or targeted keyword search) ONLY for claims whose top-3 candidates look inconclusive.

2. **Apply Strict Scientific Evidentiary Criteria (`evaluateStudyDesignAndDirectionality.nl`, `resolveConflictingFindings.nl`):**
   - **`SUPPORT`:** One or more cited sentences directly establish the claimed mechanism, direction, quantitative comparison, or causal/associative effect for the stated entity/population.
   - **`CONTRADICT` / `REFUTE`:** Cited sentences directly show the **opposite direction** (inhibits vs activates, decreases vs increases, protective vs harmful), report **no significant effect / null result** where an effect is claimed, or directly contradict a numeric/threshold/exclusivity quantifier (`only`, `all`, `always`, `doubles`).
   - **`NOT_ENOUGH_INFO` / `NEUTRAL`:** Candidate documents mention the same gene/drug/disease/topic but do **not** test or report the specific claim, or only mention it as background hypothesis/future work without evidence. Always set `evidence: []`!
   - **Subtle Biomedical Traps:**
     - Watch negation cues (`fails to`, `lacks`, `independent of`, `unaffected by`, `did not alter`, `contrary to`).
     - Watch directionality inversions (A activates B vs B activates A; overexpression vs knockout/inhibition; risk factor vs protective factor).
     - Watch numeric/magnitude mismatches (e.g., claim says `50%` or `3-fold`, paper reports `15%` or `no change`).

3. **Minimal Exact Sentence Citations (`verifySentenceCitationMinimality.nl`):**
   - For `SUPPORT` or `CONTRADICT`, cite the **minimal** set of exact `{ "doc_id": <int>, "sentences": [<int>, ...] }` directly from `corpus_subset.json` (0-based indices!). Usually 1–3 decisive results/conclusion sentences per supporting document — never cite every sentence in an abstract.
   - Validate via `evidenceIndex.validateClaimVerdicts(verdicts, claimIds, documents)` asserting `ok === true` before writing `verdicts.json`.
