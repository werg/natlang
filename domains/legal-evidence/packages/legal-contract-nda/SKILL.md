# Contract & NDA Clause Auditing Playbook

Use `spanCitations` (`buildClauseAuditPacket`, `indexContractSpans`, `searchSpansByTerms`, `validateVerdictMap`), `auditJson` (`buildAuditJson`, `formatAuditJson`, `writeValidatedAuditJson`), and `citationVerification` (`buildCitationIndex`, `retrieveRelevantCitations`, `detectExceptionAndNegationCues`, `verifyStructuredEntailment`, `verifyVerdictBatch`) directly inside `eval` instead of dumping whole contracts repeatedly via `cat` in bash.

```ts
const hypotheses = JSON.parse(String(await read('hypotheses.json')));
const spans = JSON.parse(String(await read('spans.json')));
const packet = spanCitations.buildClauseAuditPacket(hypotheses, spans, { topK: 4, neighborWindow: 1 });
// After adjudicating every clause_id -> { label, evidence_spans }:
await auditJson.writeValidatedAuditJson(write, 'audit.json', verdicts, clauseIds, new Set(spans.map(s => s.span_id)));
```

1. **Build a bounded audit packet first.** Call `spanCitations.buildClauseAuditPacket(hypotheses, spans)` in `eval` to surface top matching spans plus adjacent neighbor carve-outs (`except`, `unless`, `notwithstanding`, `subject to`, `shall not`) per clause without bloating context. Inspect full text via `await compressOutput(ndaText, goal, { representation: 'text' })` only when a clause needs broader contract context.
2. **Distinguish `entailed`, `contradicted`, and `not_mentioned` strictly:**
   - `entailed`: the contract text explicitly affirms the hypothesis (including equivalent legal phrasing).
   - `contradicted`: the contract explicitly denies, prohibits, or creates a direct opposite obligation to the hypothesis (e.g., permits sharing with affiliates/advisors when the hypothesis forbids third-party sharing, or excludes oral/unmarked info when the hypothesis requires no marking).
   - `not_mentioned`: the contract is silent on the topic; base every verdict strictly on explicit contract text.
3. **Ground every non-abstention verdict in exact `span_id` integers from `spans.json`.** Cite the minimal, exact span IDs that carry the operative language. For `not_mentioned`, set `evidence_spans` to `[]`.
4. **Emit a FLAT top-level `audit.json` map validated via `auditJson.writeValidatedAuditJson`.** Top-level JSON MUST map each `clause_id` directly to `{ "label": ..., "evidence_spans": [...] }` — NEVER wrap verdicts inside `{ "doc_id": ..., "verdicts": { ... } }`.

## Graduated Experience

<!-- kb:kb_1ee811d37a77 -->
- **[pkg:legal-contract-nda | lift=0.25]** NDA audit: read the workspace files `hypotheses.json`, `spans.json`, and `nda.txt` directly in `eval` with `await read(...)`. Build `audit.json` with one entry per `clause_id` (`entailed`/`contradicted`/`not_mentioned`), cite exact integer `span_id` values from `spans.json` (`[]` for `not_mentioned`), validate with `spanCitations.validateVerdictMap(verdicts, clauseIds, new Set(spans.map(s => s.span_id)))`, and persist via `await write('audit.json', JSON.stringify(verdicts, null, 2))`.
