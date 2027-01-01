# Legal & Evidence Synthesis Domain Playbook

Solve contract/NDA auditing, Terms-of-Service unfairness review, case-law/human-rights adjudication, and multi-document scientific/factual evidence verification by composing mounted `.nl` thinking procedures first, using crisp TypeScript helpers (`spanCitations`, `cuadAudit`, `tosAudit`, `evidenceIndex`, `verdictValidation`) strictly for deterministic span indexing, verbatim substring checks, and schema validation.

## Core Thinking Loop

1. **Ground Every Claim in Primary Text (`auditEvidence.nl`, `triageClaimDocuments.nl`):** Never rely on memory or guess clause wording, article IDs, or sentence indices. Build compact indexed evidence packets in `eval` so every span, excerpt, or `(doc_id, sentence)` citation is verified verbatim.
2. **Apply Strict Legal & Evidentiary Standards via `.nl` Procedures:**
   - NDA / entailment: `adjudicateNdaClause.nl` (`entailed` vs `contradicted` vs `not_mentioned` — distinguish silence from explicit prohibition, and inspect carve-outs and survival clauses).
   - Commercial clauses (CUAD): `auditCommercialClause.nl` (exact verbatim `evidence_excerpts` verified with `cuadAudit.excerptInContract`).
   - Terms of Service unfair clauses: `judgeTosClause.nl` (judge each clause strictly against the enumerated category definitions; fair clauses get `[]`).
   - Case-law holdings & human-rights/statutory cases: `resolveLegalHolding.nl` and `adjudicateRightsCase.nl` (distinguish holdings from dicta and cite only enumerated article IDs).
   - Scientific / factual claim synthesis: `triageClaimDocuments.nl`, `synthesizeCrossDocEvidence.nl`, and `adjudicateBiomedicalEvidence.nl` (check directionality, quantifiers, population, and negation).
3. **Validate Programmatically & Write Clean JSON (`auditVerdictPayload.nl`):** Run exact deterministic validators (`spanCitations.validateVerdictMap`, `cuadAudit.validateCuadAudit`, `tosAudit.validateTosAudit`, `evidenceIndex.validateClaimVerdicts`) before writing `audit.json` or `verdicts.json`.
