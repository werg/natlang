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
  if (
    verdicts &&
    typeof verdicts === 'object' &&
    'verdicts' in verdicts &&
    expectedClauseIds.some((cid) => !(cid in verdicts))
  ) {
    errors.push(
      'Do not wrap clause entries inside a nested "verdicts" key; map each clause_id directly at the top level.',
    );
  }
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

export interface ClauseHypothesisInput {
  clause_id?: string;
  id?: string;
  text?: string;
  hypothesis?: string;
}

export interface ClauseAuditCandidateSpan {
  span_id: number;
  text: string;
  score: number;
  exceptionCues: string[];
}

export interface ClauseAuditPacketEntry {
  clause_id: string;
  hypothesis: string;
  candidateSpans: ClauseAuditCandidateSpan[];
}

export interface ClauseAuditPacket {
  totalSpans: number;
  clauses: ClauseAuditPacketEntry[];
  summaryText: string;
}

const EXCEPTION_CUE_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'notwithstanding', re: /\bnotwithstanding\b/i },
  { label: 'except', re: /\bexcept(?:ing|ed)?\b/i },
  { label: 'unless', re: /\bunless\b/i },
  { label: 'excluding', re: /\bexclud(?:e|es|ed|ing)\b/i },
  { label: 'provided_that', re: /\bprovided\s+(?:that|however)\b/i },
  { label: 'subject_to', re: /\bsubject\s+to\b/i },
  { label: 'other_than', re: /\bother\s+than\b/i },
  { label: 'shall_not', re: /\b(?:shall|may|will)\s+not\b/i },
  { label: 'without', re: /\bwithout\b/i },
];

const PACKET_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'all', 'any', 'each', 'shall', 'may', 'must',
  'will', 'not', 'under', 'into', 'onto', 'upon', 'have', 'has', 'had', 'its', 'their', 'party', 'parties',
  'receiving', 'disclosing', 'recipient', 'agreement', 'confidential', 'information',
]);

function tokenizeClauseText(text: string): Set<string> {
  const words: string[] = Array.from(String(text ?? '').toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
  const out = new Set<string>();
  for (const w of words) {
    if (!PACKET_STOP_WORDS.has(w)) out.add(w);
  }
  return out;
}

function findExceptionCues(text: string): string[] {
  const cues: string[] = [];
  for (const pat of EXCEPTION_CUE_PATTERNS) {
    if (pat.re.test(text)) cues.push(pat.label);
  }
  return cues;
}

/**
 * Build a compact, span-grounded audit packet for all hypotheses in ONE in-memory call inside `eval`.
 * Retrieves top lexical candidate spans plus adjacent neighbor spans (`neighborWindow`, default 1)
 * and tags exception/carve-out cues so large contracts never need repeated `cat` dumps in bash.
 */
export function buildClauseAuditPacket(
  hypotheses: readonly ClauseHypothesisInput[] | Readonly<Record<string, string>>,
  spans: readonly IndexedSpan[],
  options: { topK?: number; neighborWindow?: number; maxChars?: number } = {},
): ClauseAuditPacket {
  const topK = Math.max(1, Math.min(12, Math.floor(options.topK ?? 4)));
  const neighborWindow = Math.max(0, Math.min(2, Math.floor(options.neighborWindow ?? 1)));
  const maxChars = Math.max(1_000, Math.floor(options.maxChars ?? 6_000));

  const normHypotheses: Array<{ clause_id: string; hypothesis: string }> = Array.isArray(hypotheses)
    ? hypotheses
        .map((h) => ({
          clause_id: String(h.clause_id ?? h.id ?? '').trim(),
          hypothesis: String(h.hypothesis ?? h.text ?? '').trim(),
        }))
        .filter((h) => Boolean(h.clause_id))
    : Object.entries(hypotheses).map(([clause_id, hypothesis]) => ({
        clause_id: clause_id.trim(),
        hypothesis: String(hypothesis ?? '').trim(),
      }));

  const sortedSpans = [...spans].sort((a, b) => a.span_id - b.span_id);
  const spanIndexById = new Map<number, number>();
  const spanTokens = sortedSpans.map((s, idx) => {
    spanIndexById.set(s.span_id, idx);
    return tokenizeClauseText(s.text);
  });

  const clauses: ClauseAuditPacketEntry[] = [];
  const lines: string[] = [`Contract audit packet (${sortedSpans.length} total spans, ${normHypotheses.length} clauses):`];

  for (const h of normHypotheses) {
    const qTokens = tokenizeClauseText(h.hypothesis);
    const scored = sortedSpans.map((s, idx) => {
      const toks = spanTokens[idx]!;
      let overlap = 0;
      for (const qt of qTokens) {
        if (toks.has(qt)) overlap += 1;
      }
      const score = qTokens.size > 0 ? overlap / qTokens.size : 0;
      return { idx, span: s, score };
    });
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.span.span_id - b.span.span_id));
    const seedHits = scored.filter((x) => x.score > 0).slice(0, topK);
    const selectedIndices = new Set<number>();
    const scoreByIdx = new Map<number, number>();
    for (const hit of seedHits) {
      scoreByIdx.set(hit.idx, hit.score);
      for (let off = -neighborWindow; off <= neighborWindow; off++) {
        const nIdx = hit.idx + off;
        if (nIdx >= 0 && nIdx < sortedSpans.length) {
          selectedIndices.add(nIdx);
        }
      }
    }
    const orderedIdxs = [...selectedIndices].sort((a, b) => a - b);
    const candidateSpans: ClauseAuditCandidateSpan[] = orderedIdxs.map((idx) => {
      const s = sortedSpans[idx]!;
      return {
        span_id: s.span_id,
        text: s.text,
        score: Number((scoreByIdx.get(idx) ?? 0).toFixed(3)),
        exceptionCues: findExceptionCues(s.text),
      };
    });
    clauses.push({ clause_id: h.clause_id, hypothesis: h.hypothesis, candidateSpans });

    lines.push(`\n[${h.clause_id}] ${h.hypothesis}`);
    if (candidateSpans.length === 0) {
      lines.push('  (no lexical matches — verify whether not_mentioned)');
    } else {
      for (const cs of candidateSpans) {
        const cueTag = cs.exceptionCues.length ? ` [CUES:${cs.exceptionCues.join(',')}]` : '';
        const clipped = cs.text.length > 260 ? `${cs.text.slice(0, 257)}...` : cs.text;
        lines.push(`  span ${cs.span_id}${cueTag}: ${clipped}`);
      }
    }
  }

  const full = lines.join('\n');
  const summaryText = full.length > maxChars ? `${full.slice(0, Math.max(0, maxChars - 32))}\n... [truncated]` : full;
  return { totalSpans: sortedSpans.length, clauses, summaryText };
}
