# Multi-Document Evidence Synthesis Playbook

Use `evidenceIndex` exports in `eval` (`evidenceIndex.buildClaimEvidencePacket`, `evidenceIndex.rankCandidateDocuments`, `evidenceIndex.formatNumberedSentences`, `evidenceIndex.validateClaimVerdicts`) alongside `synthesizeCrossDocEvidence.nl` before writing `verdicts.json`.

1. **Build a compact numbered evidence packet first.** Call `evidenceIndex.buildClaimEvidencePacket(claims, documents, { topK: 3 })` inside `eval` so every candidate document is presented with exact 0-based sentence indices without dumping raw corpus JSON into bash stdout. Inspect additional documents whenever top-3 candidates leave a claim uncertain.
2. **Check directionality, quantifiers, populations, and negation carefully.** A study showing a decrease or no effect when the claim states an increase is `CONTRADICT`; a study about a related mechanism that leaves the claim's specific relation unestablished is `NOT_ENOUGH_INFO`.
3. **Cite exact `doc_id` and 0-based `sentences` indices.** For `SUPPORT` or `CONTRADICT`, include every minimal supporting/refuting `{ "doc_id": <int>, "sentences": [<int>, ...] }` entry drawn verbatim from `corpus_subset.json`. For `NOT_ENOUGH_INFO`, set `evidence: []`.
4. **Validate and write `verdicts.json` programmatically inside `eval`.** Call `evidenceIndex.validateClaimVerdicts(verdicts, claimIds, documents)` and assert `ok === true` before writing with `await write('verdicts.json', JSON.stringify(verdicts, null, 2))` (prefer `write(...)` over shell heredocs). When `ok` is false, fix the cited `(doc_id, sentence_index)` pairs or labels and re-validate until `ok === true`. Confirm every `claim_id` is answered, labels are strictly `SUPPORT`, `CONTRADICT`, or `NOT_ENOUGH_INFO`, and every cited `(doc_id, sentence_index)` is in-bounds.

## Graduated Experience

<!-- kb:kb_429d09359963 -->
- **[pkg:research-evidence-synthesis | lift=0.50]** Evidence citation discipline: before writing `verdicts.json`, re-read every cited `(doc_id, sentence)` in `corpus_subset.json` and confirm that exact sentence directly establishes or refutes the claim. For `CONTRADICT`, cite the specific sentence stating the opposite direction or negating the claim's effect; for `NOT_ENOUGH_INFO`, set `evidence: []`.

<!-- kb:kb_9a710844d7d4 -->
- **[pkg:research-evidence-synthesis | lift=0.25]** Single-pass verdict emission: after reading `claims.json` and `corpus_subset.json` in `eval`, build the `{claim_id, label, evidence}` array, validate it with `evidenceIndex.validateClaimVerdicts(verdicts, claimIds, documents)`, write it directly via `await write('verdicts.json', JSON.stringify(verdicts, null, 2))`, and finish.
