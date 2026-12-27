import { validateVerdictMap, type ClauseVerdictEntry } from './spanCitations.js';

export interface AuditVerdict {
  label: 'entailed' | 'contradicted' | 'not_mentioned';
  evidence_spans: number[];
}

export interface AuditJson {
  doc_id: number;
  verdicts: Record<string, AuditVerdict>;
}

/** Validate verdicts against clause ids and valid span ids, then build the audit.json payload. */
export function buildAuditJson(
  docId: number,
  verdicts: Record<string, ClauseVerdictEntry>,
  clauseIds: readonly string[],
  validSpanIds: ReadonlySet<number>,
): AuditJson {
  const { ok, errors } = validateVerdictMap(verdicts, clauseIds, validSpanIds);
  if (!ok) throw new Error('audit.json validation failed: ' + errors.join('; '));
  const out: Record<string, AuditVerdict> = {};
  for (const cid of clauseIds) {
    const v = verdicts[cid];
    out[cid] = { label: v.label, evidence_spans: [...v.evidence_spans] };
  }
  return { doc_id: docId, verdicts: out };
}
