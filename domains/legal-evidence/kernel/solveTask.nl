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

1. **Inspect inputs & index evidence deterministically:** Read `README.md`/brief files and input JSON/text files inside `eval`. Use crisp indexing helpers (`spanCitations.buildClauseAuditPackets`, `evidenceIndex.buildClaimEvidencePacket`, `findExcerpts`) to build compact numbered span/sentence packets rather than dumping raw documents into shell stdout.
2. **Adjudicate with mounted `.nl` thinking procedures:**
   - NDA/entailment audits: `adjudicateNdaClause` + `auditEvidence`.
   - Commercial clause audits (CUAD): `auditCommercialClause` (verified verbatim with `cuadAudit.excerptInContract`).
   - Terms-of-Service unfairness audits: `judgeTosClause` (validated with `tosAudit.validateTosAudit`).
   - Case-law holding alignment & ECHR/rights cases: `resolveLegalHolding` and `adjudicateRightsCase`.
   - Multi-document factual/scientific/biomedical verification: `triageClaimDocuments` -> `synthesizeCrossDocEvidence` / `adjudicateBiomedicalEvidence`.
3. **Enforce strict abstention and citation fidelity:** Never invent excerpts, article IDs, or sentence indices. When text is silent or only tangentially related, choose the exact abstention label (`not_mentioned`, `absent`, `NOT_ENOUGH_INFO`, `NEUTRAL`, `[]`) with empty evidence.
4. **Validate before writing:** Call `auditVerdictPayload` plus the matching crisp validator (`spanCitations.validateVerdictMap`, `cuadAudit.validateCuadAudit`, `tosAudit.validateTosAudit`, `evidenceIndex.validateClaimVerdicts`), write the exact deliverable JSON via `write(...)`, and confirm every ID is answered with zero stray files.
