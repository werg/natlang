# Contract, NDA, ToS & Legal Adjudication Playbook

Compose the mounted `.nl` thinking procedures (`adjudicateNdaClause.nl`, `auditCommercialClause.nl`, `judgeTosClause.nl`, `adjudicateRightsCase.nl`, `analyzeCarveOutsAndDefinitions.nl`, `auditObligationScopeAndSurvival.nl`, `verifyExactSpanGrounding.nl`) with deterministic verifiers (`spanCitations`, `cuadAudit`, `tosAudit`, `findExcerpts`).

## First-Principles Contract & Legal Craft

1. **NDA / Span-Citation Audits (`adjudicateNdaClause.nl` + `spanCitations`):**
   - Build ALL compact span packets in a single `eval` call via `spanCitations.buildClauseAuditPackets(hypotheses, spans, { topK: 6 })` (and inspect the full `Definitions` / `Exclusions` / `Term & Survival` spans whenever a hypothesis touches confidentiality scope, permitted disclosures, or duration).
   - **Never loop sequentially over clauses calling `adjudicateNdaClause(...)` one by one** (serial nested LLM calls blow latency budgets on multi-clause NDAs). Adjudicate the full batch of compact span packets in 1–2 turns (or parallelize independent clauses with `askBatch(...)`).
   - Apply strict legal entailment rules:
     - **`entailed`**: The contract explicitly grants, requires, or affirms the hypothesis (including via a clear definitions exclusion or carve-out).
     - **`contradicted`**: The contract explicitly forbids, denies, or imposes an incompatible requirement (e.g., "shall not disclose to any third party without prior written consent" contradicts "may freely share with third parties"; "no license is granted" contradicts "grants a license").
     - **`not_mentioned`**: The contract is silent on the specific right/duty (`spans: []`). Never infer `contradicted` merely because a permission wasn't mentioned!
   - Always check carve-outs (`except`, `unless`, `notwithstanding`, `provided that`), unilateral vs mutual party obligations, and survival clauses (`analyzeCarveOutsAndDefinitions.nl`, `auditObligationScopeAndSurvival.nl`).
   - Validate programmatically with `spanCitations.validateVerdictMap(verdicts, hypothesisIds, spans)` before writing `audit.json`.

2. **Commercial Contract Clause Audits (`auditCommercialClause.nl` + `cuadAudit`):**
   - Use `findExcerpts` to locate candidate passages, then judge presence strictly against each category's legal definition (anti-assignment, cap on liability, uncapped liability, governing law, non-compete, change of control, IP ownership, renewal/termination).
   - Copy `evidence_excerpts` **strictly verbatim** from `contract.txt` (never paraphrase, trim mid-word, or invent quotes) and assert `cuadAudit.validateCuadAudit(...)` before writing `audit.json`.

3. **Terms-of-Service Unfairness Audits (`judgeTosClause.nl` + `tosAudit`):**
   - Judge every clause in `clauses.json` strictly against the exact unfairness definitions in `unfair_categories.json` (standard/balanced clauses map to `[]` — do not over-flag fair boilerplate!).
   - Distinguish unilateral modification without notice, arbitration/jurisdiction traps, broad content removal, limitation of liability, and automatic renewal; validate via `tosAudit.validateTosAudit`.

4. **Human-Rights / Statutory Adjudication (`adjudicateRightsCase.nl`):**
   - Map documented case facts and judicial reasoning strictly to enumerated article IDs in `echr_articles.json` (never invent or reformat article IDs) and distinguish holdings from background/dicta before validating and writing `verdict.json`.
