# Contract, NDA, ToS & Legal Adjudication Playbook

Compose the mounted `.nl` thinking procedures (`adjudicateNdaClause.nl`, `auditCommercialClause.nl`, `judgeTosClause.nl`, `adjudicateRightsCase.nl`) with deterministic verifiers (`spanCitations`, `cuadAudit`, `tosAudit`, `findExcerpts`):

1. **NDA / Span-Citation Audits (`adjudicateNdaClause.nl` + `spanCitations`):**
   - Build ALL compact span packets in a single `eval` call via `spanCitations.buildClauseAuditPackets(hypotheses, spans, { topK: 6 })`.
   - **Never loop sequentially over clauses calling `adjudicateNdaClause(...)` one by one** (serial nested LLM calls exceed wall-clock budgets on multi-clause NDAs). Adjudicate the full batch of compact span packets in 1–2 turns (or parallelize independent clauses with `askBatch(...)`).
   - Distinguish silence (`not_mentioned`, `spans: []`) from explicit prohibition (`contradicted`) and explicit permission/obligation (`entailed`); always inspect carve-outs (`except`, `unless`, `notwithstanding`).
   - Validate programmatically with `spanCitations.validateVerdictMap(verdicts, hypothesisIds, spans)` before writing `audit.json`.
2. **Commercial Contract Clause Audits (`auditCommercialClause.nl` + `cuadAudit`):**
   - Use `findExcerpts` to locate candidate passages, then judge presence strictly against each category definition with `auditCommercialClause.nl`.
   - Copy `evidence_excerpts` strictly verbatim from `contract.txt` (never paraphrase or invent excerpts) and assert `cuadAudit.validateCuadAudit(...)` before writing `audit.json`.
3. **Terms-of-Service Unfairness Audits (`judgeTosClause.nl` + `tosAudit`):**
   - Judge every clause in `clauses.json` against the exact definitions in `unfair_categories.json` (fair clauses map to `[]`), and validate via `tosAudit.validateTosAudit` before persisting `audit.json`.
4. **Human-Rights / Statutory Adjudication (`adjudicateRightsCase.nl`):**
   - Map documented case facts strictly to enumerated article IDs in `echr_articles.json` (never invent article IDs) and verify the JSON schema via `evidence-verdict-core` before writing `verdict.json`.
