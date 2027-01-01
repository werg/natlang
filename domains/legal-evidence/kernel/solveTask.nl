---
description: NatLang-native legal-evidence domain kernel that indexes primary texts, applies typed .nl adjudication and evidence-synthesis procedures, validates every citation deterministically, and writes schema-checked verdicts.
args:
  taskPrompt: string
  domainId: string
  mountedPackages: string[]
  workspaceFiles: string[]
returns: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }
---
Solve `taskPrompt` in the legal-evidence sandbox by composing the mounted `.nl` kernel and package procedures directly:

1. **Inspect inputs & index evidence deterministically in ONE `eval` pass:** Read `README.md`/brief files and input JSON/text files inside `eval`. Use crisp indexing helpers (`spanCitations.buildClauseAuditPackets`, `evidenceIndex.buildClaimEvidencePacket`, `findExcerpts`) to build compact numbered span/sentence packets for ALL clauses or claims at once rather than dumping raw documents into shell stdout.
2. **Adjudicate in batched passes (NEVER serial per-clause nested loops):**
   - Do NOT loop sequentially over 10+ hypotheses calling a nested `.nl` procedure one clause at a time (that burns latency and triggers wall-clock timeouts). Instead, adjudicate compact packets directly in 1–2 batched turns, or parallelize independent clause/claim packets with `askBatch(...)` when needed.
   - NDA/entailment audits: follow `adjudicateNdaClause` criteria (`entailed` vs `contradicted` vs `not_mentioned` — distinguish silence from explicit prohibition, inspect carve-outs and survival clauses, cite exact integer span indices).
   - Commercial clause audits (CUAD): apply `auditCommercialClause` criteria and verify verbatim quotes with `cuadAudit.excerptInContract`.
   - Terms-of-Service unfairness audits: apply `judgeTosClause` criteria and validate with `tosAudit.validateTosAudit`.
   - Case-law holding alignment & ECHR/rights cases: apply `resolveLegalHolding` / `adjudicateRightsCase` criteria using only enumerated article IDs.
   - Multi-document factual/scientific/biomedical verification: apply `triageClaimDocuments` / `synthesizeCrossDocEvidence` / `adjudicateBiomedicalEvidence` criteria (check directionality, quantifiers, population, negation, and exact 0-based sentence indices).
3. **Enforce strict abstention and citation fidelity:** Never invent excerpts, article IDs, or sentence indices. When text is silent or only tangentially related, choose the exact abstention label (`not_mentioned`, `absent`, `NOT_ENOUGH_INFO`, `NEUTRAL`, `[]`) with empty evidence.
4. **Validate deterministically and write immediately:** Run the matching crisp validator (`spanCitations.validateVerdictMap`, `cuadAudit.validateCuadAudit`, `tosAudit.validateTosAudit`, `evidenceIndex.validateClaimVerdicts`) plus `auditVerdictPayload` only if structural ambiguity remains, write the exact deliverable JSON via `write(...)`, and return once verified.
