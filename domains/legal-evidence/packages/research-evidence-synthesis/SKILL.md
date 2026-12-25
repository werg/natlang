# Multi-Document Evidence Synthesis Playbook

Use `evidenceIndex.ts` exports in `eval` (`rankCandidateDocuments`, `formatNumberedSentences`, `validateClaimVerdicts`) alongside `synthesizeCrossDocEvidence.nl` before writing `verdicts.json`.

1. **Retrieve across all provided documents first.** Do not stop at the first partially overlapping title; multiple documents in `corpus_subset.json` may share entities while only one (or a pair of sentences across two documents) actually tests the exact quantitative or causal relation in the claim.
2. **Check directionality, quantifiers, populations, and negation carefully.** A study showing a decrease or no effect when the claim states an increase is `CONTRADICT`; a study about a related mechanism that never establishes or refutes the claim's specific relation is `NOT_ENOUGH_INFO`.
3. **Cite exact `doc_id` and 0-based `sentences` indices.** For `SUPPORT` or `CONTRADICT`, include every minimal supporting/refuting `{ "doc_id": <int>, "sentences": [<int>, ...] }` entry drawn verbatim from `corpus_subset.json`. For `NOT_ENOUGH_INFO`, set `evidence: []`.
4. **Validate `verdicts.json` programmatically — do not skip this step.** Call `validateClaimVerdicts(verdicts, claimIds, documents)` and assert `ok === true` before writing. If `ok` is false, fix the cited `(doc_id, sentence_index)` pairs / labels and re-validate; never write a file that fails validation. Confirm every `claim_id` is answered, labels are strictly `SUPPORT`, `CONTRADICT`, or `NOT_ENOUGH_INFO`, and every cited `(doc_id, sentence_index)` is in-bounds.
