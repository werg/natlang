# Contract & NDA Clause Auditing Playbook

Use `spanCitations.ts` exports in `eval` (`indexContractSpans`, `searchSpansByTerms`, `validateVerdictMap`) alongside `adjudicateNdaClause.nl` before writing `audit.json`.

1. **Read the entire contract via indexed spans — never guess from headers alone.** Carve-outs, exceptions ("except", "unless", "notwithstanding"), definitions of Confidential Information, and survival clauses often appear in a different section from the main obligation.
2. **Distinguish `entailed`, `contradicted`, and `not_mentioned` strictly:**
   - `entailed`: the contract text explicitly affirms the hypothesis (including equivalent legal phrasing).
   - `contradicted`: the contract explicitly denies, prohibits, or creates a direct opposite obligation to the hypothesis (e.g., permits sharing with affiliates/advisors when the hypothesis forbids third-party sharing, or excludes oral/unmarked info when the hypothesis requires no marking).
   - `not_mentioned`: the contract is silent on the topic — do not infer obligations from general legal norms or boilerplate!
3. **Ground every non-abstention verdict in exact `span_id` integers from `spans.json`.** Cite the minimal, exact span IDs that carry the operative language. For `not_mentioned`, `evidence_spans` MUST be `[]`.
4. **Validate `audit.json` programmatically in `eval`** using `indexContractSpans(...)` and `validateVerdictMap(...)` before writing the final JSON object (`{"verdicts": {"<clause_id>": {"label": "entailed"|"contradicted"|"not_mentioned", "evidence_spans": [<int>, ...]}}}`), confirming every requested `clause_id` is present, labels use the exact lowercase enum, and every cited `span_id` exists in `spans.json`.
