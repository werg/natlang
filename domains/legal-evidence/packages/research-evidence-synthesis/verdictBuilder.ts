// Crisp deterministic helper for the research-evidence-synthesis package.
// Pure string/JSON builders — no Node fs imports.

/** Build the verdicts.json payload from per-claim verdicts. */
export function buildVerdictsJson(
  verdicts: Array<{ claim_id: number; label: string; evidence: Array<{ doc_id: number; sentences: number[] }> }>,
): string {
  return JSON.stringify(
    verdicts.map((v) => ({
      claim_id: v.claim_id,
      label: v.label,
      evidence: v.evidence.map((e) => ({ doc_id: e.doc_id, sentences: e.sentences })),
    })),
    null,
    2,
  );
}

/** Validate that every verdict has a valid label and evidence shape. */
export function validateVerdicts(
  verdicts: Array<{ claim_id: number; label: string; evidence: Array<{ doc_id: number; sentences: number[] }> }>,
  claimIds: number[],
): string[] {
  const errors: string[] = [];
  const ids = new Set(claimIds);
  const seen = new Set<number>();
  for (const v of verdicts) {
    if (!ids.has(v.claim_id)) errors.push(`unknown claim_id ${v.claim_id}`);
    if (seen.has(v.claim_id)) errors.push(`duplicate claim_id ${v.claim_id}`);
    seen.add(v.claim_id);
    if (!['SUPPORT', 'CONTRADICT', 'NOT_ENOUGH_INFO'].includes(v.label)) errors.push(`invalid label ${v.label}`);
    if (v.label === 'NOT_ENOUGH_INFO' && v.evidence.length > 0) errors.push(`NOT_ENOUGH_INFO must have empty evidence`);
    if (v.label !== 'NOT_ENOUGH_INFO' && v.evidence.length === 0) errors.push(`${v.label} must have evidence`);
  }
  for (const id of ids) if (!seen.has(id)) errors.push(`missing claim_id ${id}`);
  return errors;
}
