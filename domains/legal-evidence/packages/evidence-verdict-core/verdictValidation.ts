// Crisp deterministic helpers for the evidence-verdict-core package.
// Pure string/JSON builders — no Node fs imports.

/** Validate claim verdicts and verify every cited (doc_id, sentence_index) is in-bounds. */
export function validateClaimVerdicts(
  verdicts: readonly { claim_id: string | number; label: string; evidence: Array<{ doc_id: number; sentences: number[] }> }[],
  expectedClaimIds: readonly (string | number)[],
  documents: readonly { doc_id: number; abstract: string[] }[],
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const docById = new Map<number, { doc_id: number; abstract: string[] }>(documents.map((d) => [d.doc_id, d]));
  const byClaim = new Map<string, { claim_id: string | number; label: string; evidence: Array<{ doc_id: number; sentences: number[] }> }>();
  for (const v of verdicts) {
    byClaim.set(String(v.claim_id), v);
  }
  for (const cid of expectedClaimIds) {
    const entry = byClaim.get(String(cid));
    if (!entry) {
      errors.push('Missing verdict for claim_id=' + String(cid) + '.');
      continue;
    }
    if (!['SUPPORT', 'CONTRADICT', 'NOT_ENOUGH_INFO'].includes(entry.label)) {
      errors.push('Invalid label "' + String(entry.label) + '" for claim_id=' + String(cid) + '.');
      continue;
    }
    if (!Array.isArray(entry.evidence)) {
      errors.push('evidence must be an array for claim_id=' + String(cid) + '.');
      continue;
    }
    if (entry.label === 'NOT_ENOUGH_INFO' && entry.evidence.length > 0) {
      errors.push('claim_id=' + String(cid) + ' is NOT_ENOUGH_INFO so evidence must be empty.');
    }
    if (entry.label !== 'NOT_ENOUGH_INFO' && entry.evidence.length === 0) {
      errors.push('claim_id=' + String(cid) + ' is ' + entry.label + ' and requires cited document sentences.');
    }
    for (const ev of entry.evidence) {
      const doc = docById.get(ev.doc_id);
      if (!doc) {
        errors.push('claim_id=' + String(cid) + ' cites unknown doc_id=' + String(ev.doc_id) + '.');
        continue;
      }
      if (!Array.isArray(ev.sentences) || ev.sentences.length === 0) {
        errors.push('claim_id=' + String(cid) + ' cites doc_id=' + ev.doc_id + ' with empty sentences.');
        continue;
      }
      for (const sIdx of ev.sentences) {
        if (!Number.isInteger(sIdx) || sIdx < 0 || sIdx >= doc.abstract.length) {
          errors.push('claim_id=' + String(cid) + ' cites out-of-bounds sentence ' + String(sIdx) + ' in doc_id=' + ev.doc_id + '.');
        }
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
