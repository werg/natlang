// Crisp deterministic helper for PubMedQA-style clinical evidence synthesis.
// Pure JSON/string builders — no Node fs imports.

/** Validate a verdicts.json payload against the claims and abstracts. */
export function validatePubmedVerdicts(
  verdicts: Array<{ claim_id: string; label: string; evidence_doc_id: string }>,
  claims: Array<{ claim_id: string }>,
  abstracts: Array<{ doc_id: string }>,
): string[] {
  const errors: string[] = [];
  const claimIds = new Set(claims.map((c) => c.claim_id));
  const docIds = new Set(abstracts.map((a) => a.doc_id));
  const seen = new Set<string>();
  for (const v of verdicts) {
    if (!claimIds.has(v.claim_id)) errors.push(`unknown claim_id ${v.claim_id}`);
    if (seen.has(v.claim_id)) errors.push(`duplicate claim_id ${v.claim_id}`);
    seen.add(v.claim_id);
    if (!['YES', 'NO', 'MAYBE'].includes(v.label)) errors.push(`invalid label ${v.label}`);
    if (!docIds.has(v.evidence_doc_id)) errors.push(`unknown evidence_doc_id ${v.evidence_doc_id}`);
  }
  for (const id of claimIds) if (!seen.has(id)) errors.push(`missing claim_id ${id}`);
  return errors;
}

/** Build the verdicts.json payload string. */
export function buildPubmedVerdictsJson(
  verdicts: Array<{ claim_id: string; label: string; evidence_doc_id: string }>,
): string {
  return JSON.stringify({ verdicts }, null, 2);
}
