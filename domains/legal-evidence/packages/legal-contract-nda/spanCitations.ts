export type ClauseLabel = 'entailed' | 'contradicted' | 'not_mentioned';

export interface IndexedSpan {
  span_id: number;
  start: number;
  end: number;
  text: string;
}

export interface ClauseVerdictEntry {
  label: ClauseLabel;
  evidence_spans: number[];
}

const VALID_LABELS = new Set<string>(['entailed', 'contradicted', 'not_mentioned']);

/** Build a fast lookup map from span_id to IndexedSpan. */
export function indexContractSpans(spans: readonly IndexedSpan[]): Map<number, IndexedSpan> {
  const map = new Map<number, IndexedSpan>();
  for (const s of spans) {
    if (!Number.isInteger(s.span_id) || s.span_id < 0) {
      throw new Error(`Invalid span_id: ${String(s.span_id)}`);
    }
    map.set(s.span_id, s);
  }
  return map;
}

/** Return spans containing any of the given case-insensitive search terms, sorted by span_id. */
export function searchSpansByTerms(spans: readonly IndexedSpan[], terms: readonly string[]): IndexedSpan[] {
  const needles = terms.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (needles.length === 0) return [];
  return spans
    .filter((s) => {
      const lower = s.text.toLowerCase();
      return needles.some((needle) => lower.includes(needle));
    })
    .sort((a, b) => a.span_id - b.span_id);
}

/** Validate an audit verdict map against expected clause IDs and valid span indices. */
export function validateVerdictMap(
  verdicts: Readonly<Record<string, ClauseVerdictEntry>>,
  expectedClauseIds: readonly string[],
  validSpanIds: ReadonlySet<number>,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  for (const cid of expectedClauseIds) {
    const entry = verdicts[cid];
    if (!entry) {
      errors.push(`Missing verdict for clause "${cid}".`);
      continue;
    }
    if (!VALID_LABELS.has(entry.label)) {
      errors.push(`Invalid label "${String(entry.label)}" for clause "${cid}".`);
      continue;
    }
    if (!Array.isArray(entry.evidence_spans)) {
      errors.push(`evidence_spans must be an array for clause "${cid}".`);
      continue;
    }
    if (entry.label === 'not_mentioned' && entry.evidence_spans.length > 0) {
      errors.push(`Clause "${cid}" is not_mentioned so evidence_spans must be empty.`);
    }
    if (entry.label !== 'not_mentioned' && entry.evidence_spans.length === 0) {
      errors.push(`Clause "${cid}" is ${entry.label} and requires at least one cited span_id.`);
    }
    for (const sid of entry.evidence_spans) {
      if (!Number.isInteger(sid) || !validSpanIds.has(sid)) {
        errors.push(`Clause "${cid}" cites unknown span_id ${String(sid)}.`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
