# Multi-Document Evidence Synthesis Playbook

Use `evidenceIndex.ts` exports in `eval` (`rankCandidateDocuments`, `formatNumberedSentences`, `validateClaimVerdicts`) alongside `synthesizeCrossDocEvidence.nl` before writing `verdicts.json`.

1. **Retrieve across all provided documents first.** Do not stop at the first partially overlapping title; multiple documents in `corpus_subset.json` may share entities while only one (or a pair of sentences across two documents) actually tests the exact quantitative or causal relation in the claim.
2. **Check directionality, quantifiers, populations, and negation carefully.** A study showing a decrease or no effect when the claim states an increase is `CONTRADICT`; a study about a related mechanism that never establishes or refutes the claim's specific relation is `NOT_ENOUGH_INFO`.
3. **Cite exact `doc_id` and 0-based `sentences` indices.** For `SUPPORT` or `CONTRADICT`, include every minimal supporting/refuting `{ "doc_id": <int>, "sentences": [<int>, ...] }` entry drawn verbatim from `corpus_subset.json`. For `NOT_ENOUGH_INFO`, set `evidence: []`.
4. **Validate `verdicts.json` programmatically — do not skip this step.** Call `validateClaimVerdicts(verdicts, claimIds, documents)` and assert `ok === true` before writing. If `ok` is false, fix the cited `(doc_id, sentence_index)` pairs / labels and re-validate; never write a file that fails validation. Confirm every `claim_id` is answered, labels are strictly `SUPPORT`, `CONTRADICT`, or `NOT_ENOUGH_INFO`, and every cited `(doc_id, sentence_index)` is in-bounds.

## Graduated Experience

<!-- kb:kb_429d09359963 -->
- **[pkg:research-evidence-synthesis | lift=0.50]** Evidence citation discipline: before writing `verdicts.json`, re-read every cited `(doc_id, sentence)` in `corpus_subset.json` and confirm that exact sentence directly supports or contradicts the claim (never a sentence that merely mentions the topic). For `CONTRADICT`, cite the specific sentence stating the opposite direction or negating the claim's effect; for `NOT_ENOUGH_INFO`, always set `evidence: []`.

<!-- kb:kb_9a710844d7d4 -->
- **[pkg:research-evidence-synthesis | lift=0.25]** Single-pass verdict emission: after reading `claims.json` and `corpus_subset.json` once, immediately write `verdicts.json` in a single `env.exec` call as a valid JSON array of `{claim_id, label, evidence}` objects, verify it with `evidenceIndex.validateClaimVerdicts` (or `citationVerification`), and finish.
