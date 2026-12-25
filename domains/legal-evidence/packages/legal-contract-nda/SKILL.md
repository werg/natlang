# Contract & NDA Clause Auditing Playbook

Use `citationVerification` (`citationVerification.buildCitationIndex`, `citationVerification.retrieveRelevantCitations`, `citationVerification.detectExceptionAndNegationCues`, `citationVerification.verifyStructuredEntailment`, `citationVerification.verifyVerdictBatch`) and `spanCitations` (`spanCitations.indexContractSpans`, `spanCitations.searchSpansByTerms`, `spanCitations.validateVerdictMap`) in `eval` alongside `adjudicateNdaClause.nl`, `await askBatch(prompts, { concurrency: 4, instruction })` for parallel clause checks, and `await compressOutput(text, goal, { representation: 'text' })` for large contracts before writing `audit.json`.

1. **Read the entire contract via indexed spans.** Inspect carve-outs, exceptions ("except", "unless", "notwithstanding"), definitions of Confidential Information, and survival clauses across all sections alongside the main obligation.
2. **Distinguish `entailed`, `contradicted`, and `not_mentioned` strictly:**
   - `entailed`: the contract text explicitly affirms the hypothesis (including equivalent legal phrasing).
   - `contradicted`: the contract explicitly denies, prohibits, or creates a direct opposite obligation to the hypothesis (e.g., permits sharing with affiliates/advisors when the hypothesis forbids third-party sharing, or excludes oral/unmarked info when the hypothesis requires no marking).
   - `not_mentioned`: the contract is silent on the topic; base every verdict strictly on explicit contract text.
3. **Ground every non-abstention verdict in exact `span_id` integers from `spans.json`.** Cite the minimal, exact span IDs that carry the operative language. For `not_mentioned`, set `evidence_spans` to `[]`.
4. **Validate and write `audit.json` programmatically in `eval`.** Build the verdict map, call `spanCitations.validateVerdictMap(verdicts, clauseIds, new Set(spans.map(s => s.span_id)))`, and assert `ok === true` before writing via `await write('audit.json', JSON.stringify(verdicts, null, 2))`. When `ok` is false, fix the cited `span_id`s or labels and re-validate until `ok === true`. Confirm every requested `clause_id` is present, labels use the exact lowercase enum, and every cited `span_id` exists in `spans.json`.

## Graduated Experience

<!-- kb:kb_1ee811d37a77 -->
- **[pkg:legal-contract-nda | lift=0.25]** NDA audit: read the workspace files `hypotheses.json`, `spans.json`, and `nda.txt` directly in `eval` with `await read(...)`. Build `audit.json` with one entry per `clause_id` (`entailed`/`contradicted`/`not_mentioned`), cite exact integer `span_id` values from `spans.json` (`[]` for `not_mentioned`), validate with `spanCitations.validateVerdictMap(verdicts, clauseIds, new Set(spans.map(s => s.span_id)))`, and persist via `await write('audit.json', JSON.stringify(verdicts, null, 2))`.
