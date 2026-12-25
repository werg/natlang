# Contract & NDA Clause Auditing Playbook

Use `citationVerification.ts` (`buildCitationIndex`, `retrieveRelevantCitations`, `detectExceptionAndNegationCues`, `verifyStructuredEntailment`, `verifyVerdictBatch`) and `spanCitations.ts` (`indexContractSpans`, `searchSpansByTerms`, `validateVerdictMap`) in `eval` alongside `adjudicateNdaClause.nl`, `await askBatch(prompts, { concurrency: 4, instruction })` for parallel clause checks, and `await compressOutput(text, goal, { representation: 'text' })` for large contracts before writing `audit.json`.

1. **Read the entire contract via indexed spans — never guess from headers alone.** Carve-outs, exceptions ("except", "unless", "notwithstanding"), definitions of Confidential Information, and survival clauses often appear in a different section from the main obligation.
2. **Distinguish `entailed`, `contradicted`, and `not_mentioned` strictly:**
   - `entailed`: the contract text explicitly affirms the hypothesis (including equivalent legal phrasing).
   - `contradicted`: the contract explicitly denies, prohibits, or creates a direct opposite obligation to the hypothesis (e.g., permits sharing with affiliates/advisors when the hypothesis forbids third-party sharing, or excludes oral/unmarked info when the hypothesis requires no marking).
   - `not_mentioned`: the contract is silent on the topic — do not infer obligations from general legal norms or boilerplate!
3. **Ground every non-abstention verdict in exact `span_id` integers from `spans.json`.** Cite the minimal, exact span IDs that carry the operative language. For `not_mentioned`, `evidence_spans` MUST be `[]`.
4. **Validate `audit.json` programmatically in `eval` — do not skip this step.** Build the verdict map, then call `validateVerdictMap(verdicts, clauseIds, new Set(spans.map(s => s.span_id)))` and assert `ok === true` before writing. If `ok` is false, fix the cited `span_id`s / labels and re-validate; never write a file that fails validation. Confirm every requested `clause_id` is present, labels use the exact lowercase enum, and every cited `span_id` exists in `spans.json`.

## Graduated Experience

<!-- kb:kb_1ee811d37a77 -->
- **[pkg:legal-contract-nda | lift=0.25]** NDA audit: the workspace files are hypotheses.json, spans.json, nda.txt — NEVER .ndf. Do NOT grep for keywords; read the files directly. Build audit.json with one entry per clause_id (entailed/contradicted/not_mentioned), cite exact integer span_id values from spans.json ([] for not_mentioned), then validate with validateVerdictMap(verdicts, clauseIds, new Set(spans.map(s=>s.span_id))) and write the file.
