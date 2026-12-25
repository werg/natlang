/**
 * Unified clause/span citation indexing and structured entailment/contradiction verification
 * for legal contracts and multi-document evidence auditing.
 *
 * Mounted via `domains/legal-evidence/kernel/` so every legal-evidence workflow can index spans
 * or sentences with exact offsets, retrieve high-signal clauses plus neighboring carve-outs,
 * detect exception/negation cues, and verify structured entailment/contradiction verdicts.
 */

export type UnifiedVerdictLabel =
  | 'entailed'
  | 'contradicted'
  | 'not_mentioned'
  | 'SUPPORT'
  | 'CONTRADICT'
  | 'NOT_ENOUGH_INFO';

export type NormalizedVerdict = 'entailed' | 'contradicted' | 'not_mentioned';

export interface CitationUnit {
  id: string;
  docId?: string | number;
  spanId?: number;
  sentenceIndex?: number;
  startOffset?: number;
  endOffset?: number;
  text: string;
}

export interface CitationIndex {
  units: CitationUnit[];
  byId: Record<string, CitationUnit>;
  invertedIndex: Record<string, string[]>;
  docFrequency: Record<string, number>;
}

export interface RankedCitationMatch {
  unit: CitationUnit;
  score: number;
  matchedTerms: string[];
  hasExceptionCue: boolean;
  exceptionCues: string[];
}

export interface StructuredEvidenceCheck {
  ok: boolean;
  label: UnifiedVerdictLabel;
  normalizedVerdict: NormalizedVerdict | null;
  citedCount: number;
  missingIds: string[];
  errors: string[];
  warnings: string[];
  exceptionCuesInCited: string[];
  overlapScore: number;
}

export interface BatchVerdictInput {
  id: string;
  claim: string;
  label: UnifiedVerdictLabel;
  citedIds: readonly string[];
}

const STOPWORDS = new Set<string>([
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'shall', 'will', 'have', 'has', 'had',
  'are', 'was', 'were', 'been', 'being', 'not', 'but', 'any', 'all', 'its', 'their', 'such',
  'into', 'than', 'then', 'when', 'where', 'which', 'while', 'upon', 'under', 'over', 'also',
  'may', 'can', 'could', 'would', 'should', 'must', 'other', 'each', 'more', 'most', 'only',
]);

const EXCEPTION_CUE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'except', regex: /\bexcept(?:ing|ed)?\b/i },
  { label: 'unless', regex: /\bunless\b/i },
  { label: 'notwithstanding', regex: /\bnotwithstanding\b/i },
  { label: 'subject_to', regex: /\bsubject\s+to\b/i },
  { label: 'provided_that', regex: /\bprovided\s+(?:that|however)\b/i },
  { label: 'prohibition', regex: /\b(?:shall\s+not|may\s+not|must\s+not|prohibited|forbidden|never)\b/i },
  { label: 'exclusion', regex: /\b(?:exclud(?:e|ed|es|ing)|does\s+not\s+include|not\s+included)\b/i },
  { label: 'negation_finding', regex: /\b(?:no\s+significant|did\s+not|failed\s+to|no\s+effect|no\s+association|contrary\s+to|unlike|whereas|however)\b/i },
  { label: 'without', regex: /\bwithout\b/i },
];

/** Normalize either contract (`entailed`/`contradicted`/`not_mentioned`) or evidence (`SUPPORT`/`CONTRADICT`/`NOT_ENOUGH_INFO`) labels. */
export function normalizeVerdictLabel(label: string): NormalizedVerdict | null {
  if (label === 'entailed' || label === 'SUPPORT') return 'entailed';
  if (label === 'contradicted' || label === 'CONTRADICT') return 'contradicted';
  if (label === 'not_mentioned' || label === 'NOT_ENOUGH_INFO') return 'not_mentioned';
  return null;
}

/** Extract normalized content tokens from text (filtering common stopwords). */
export function extractContentTokens(text: string): string[] {
  const matched = text.toLowerCase().match(/[a-z0-9]{3,}/g);
  const raw: string[] = matched ? [...matched] : [];
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const tok = raw[i]!;
    if (!STOPWORDS.has(tok)) out.push(tok);
  }
  return out;
}

/** Detect explicit legal/empirical exception, carve-out, and negation cues in a clause or sentence. */
export function detectExceptionAndNegationCues(text: string): string[] {
  const hits: string[] = [];
  for (const entry of EXCEPTION_CUE_PATTERNS) {
    if (entry.regex.test(text)) hits.push(entry.label);
  }
  return hits;
}

/** Index raw document text into offset-tracked paragraph or sentence `CitationUnit` records. */
export function indexTextIntoSpans(
  rawText: string,
  options: { docId?: string | number; mode?: 'paragraph' | 'sentence'; idPrefix?: string } = {},
): CitationUnit[] {
  const mode = options.mode ?? 'sentence';
  const prefix = options.idPrefix ?? (options.docId !== undefined ? `doc${String(options.docId)}:` : 'span:');
  const pattern = mode === 'paragraph' ? /[^\r\n]+(?:\r?\n(?![ \t]*\r?\n)[^\r\n]+)*/g : /[^.!?\r\n]+[.!?]?/g;
  const matches = Array.from(rawText.matchAll(pattern));
  const units: CitationUnit[] = [];

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i]!;
    const raw = m[0] ?? '';
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leading = raw.indexOf(trimmed);
    const startOffset = (m.index ?? 0) + Math.max(0, leading);
    const endOffset = startOffset + trimmed.length;
    const idx = units.length;
    units.push({
      id: `${prefix}${idx}`,
      ...(options.docId !== undefined ? { docId: options.docId } : {}),
      spanId: idx,
      sentenceIndex: idx,
      startOffset,
      endOffset,
      text: trimmed,
    });
  }
  return units;
}

/** Build an inverted token + document-frequency index over citation units for fast retrieval and verification. */
export function buildCitationIndex(units: readonly CitationUnit[]): CitationIndex {
  const byId: Record<string, CitationUnit> = {};
  const invertedMap = new Map<string, string[]>();
  const docFrequency: Record<string, number> = {};
  const list: CitationUnit[] = [];

  for (const unit of units) {
    if (!unit.id) throw new Error('CitationUnit.id must be a non-empty string.');
    byId[unit.id] = unit;
    list.push(unit);
    const uniqueTokens = new Set(extractContentTokens(unit.text));
    for (const tok of uniqueTokens) {
      docFrequency[tok] = (docFrequency[tok] ?? 0) + 1;
      const postings = invertedMap.get(tok);
      if (postings) postings.push(unit.id);
      else invertedMap.set(tok, [unit.id]);
    }
  }

  const invertedIndex: Record<string, string[]> = {};
  for (const [tok, ids] of invertedMap.entries()) {
    invertedIndex[tok] = ids;
  }

  return { units: list, byId, invertedIndex, docFrequency };
}

/**
 * Retrieve the top-K relevant citation units for a claim/hypothesis using IDF-weighted token overlap,
 * flagging exception/carve-out cues and optionally expanding neighboring spans so carve-outs are never missed.
 */
export function retrieveRelevantCitations(
  index: CitationIndex,
  claimOrHypothesis: string,
  options: { topK?: number; neighborWindow?: number; boostExceptions?: boolean } = {},
): RankedCitationMatch[] {
  const topK = Math.max(1, Math.floor(options.topK ?? 8));
  const neighborWindow = Math.max(0, Math.min(3, Math.floor(options.neighborWindow ?? 1)));
  const boostExceptions = options.boostExceptions !== false;
  const totalDocs = Math.max(1, index.units.length);
  const queryTokens = [...new Set(extractContentTokens(claimOrHypothesis))];
  if (queryTokens.length === 0) return [];

  const candidateScores = new Map<string, { score: number; matched: string[] }>();
  for (const tok of queryTokens) {
    const postings = index.invertedIndex[tok];
    if (!postings || postings.length === 0) continue;
    const df = index.docFrequency[tok] ?? postings.length;
    const idf = Math.log(1 + totalDocs / (1 + df)) + 0.5;
    for (const id of postings) {
      const existing = candidateScores.get(id);
      if (existing) {
        existing.score += idf;
        existing.matched.push(tok);
      } else {
        candidateScores.set(id, { score: idf, matched: [tok] });
      }
    }
  }

  const ranked: RankedCitationMatch[] = [];
  for (const [id, info] of candidateScores.entries()) {
    const unit = index.byId[id];
    if (!unit) continue;
    const cues = detectExceptionAndNegationCues(unit.text);
    const score = info.score * (boostExceptions && cues.length > 0 ? 1.1 : 1.0);
    ranked.push({
      unit,
      score: Math.round(score * 1000) / 1000,
      matchedTerms: info.matched,
      hasExceptionCue: cues.length > 0,
      exceptionCues: cues,
    });
  }

  ranked.sort((a, b) => b.score - a.score || a.unit.id.localeCompare(b.unit.id));
  const primary = ranked.slice(0, topK);

  if (neighborWindow === 0 || primary.length === 0) {
    return primary;
  }

  const posById = new Map<string, number>();
  for (let i = 0; i < index.units.length; i++) {
    posById.set(index.units[i]!.id, i);
  }

  const included = new Set<string>(primary.map((p) => p.unit.id));
  const expanded: RankedCitationMatch[] = [...primary];

  for (const item of primary) {
    const pos = posById.get(item.unit.id);
    if (pos === undefined) continue;
    for (let delta = -neighborWindow; delta <= neighborWindow; delta++) {
      if (delta === 0) continue;
      const nPos = pos + delta;
      if (nPos < 0 || nPos >= index.units.length) continue;
      const neighbor = index.units[nPos]!;
      if (neighbor.docId !== item.unit.docId) continue;
      if (included.has(neighbor.id)) continue;
      const cues = detectExceptionAndNegationCues(neighbor.text);
      if (cues.length > 0) {
        included.add(neighbor.id);
        expanded.push({
          unit: neighbor,
          score: Math.round(item.score * 0.5 * 1000) / 1000,
          matchedTerms: [],
          hasExceptionCue: true,
          exceptionCues: cues,
        });
      }
    }
  }

  return expanded;
}

/**
 * Verify a single structured entailment/contradiction/abstention verdict against a `CitationIndex`:
 * enforces exact label validity, empty citations on abstention, valid in-bounds citation IDs on
 * non-abstention, lexical grounding overlap, and carve-out/exception audit warnings.
 */
export function verifyStructuredEntailment(
  claimOrHypothesis: string,
  label: UnifiedVerdictLabel,
  citedIds: readonly string[],
  index: CitationIndex,
): StructuredEvidenceCheck {
  const normalizedVerdict = normalizeVerdictLabel(label);
  const errors: string[] = [];
  const warnings: string[] = [];
  const missingIds: string[] = [];
  const uniqueCited = [...new Set(citedIds.map((id) => String(id)))];

  if (!normalizedVerdict) {
    errors.push(`Invalid verdict label "${String(label)}".`);
  }

  if (uniqueCited.length !== citedIds.length) {
    warnings.push('Duplicate citation IDs detected; deduplicate cited IDs before writing output.');
  }

  if (normalizedVerdict === 'not_mentioned' && uniqueCited.length > 0) {
    errors.push(`Abstention label "${label}" must carry an empty citation list (found ${uniqueCited.length}).`);
  }

  if (normalizedVerdict && normalizedVerdict !== 'not_mentioned' && uniqueCited.length === 0) {
    errors.push(`Non-abstention label "${label}" requires at least one valid citation ID.`);
  }

  const citedUnits: CitationUnit[] = [];
  const cueSet = new Set<string>();
  for (const id of uniqueCited) {
    const unit = index.byId[id];
    if (!unit) {
      missingIds.push(id);
      errors.push(`Cited unit "${id}" does not exist in the citation index.`);
    } else {
      citedUnits.push(unit);
      for (const cue of detectExceptionAndNegationCues(unit.text)) {
        cueSet.add(cue);
      }
    }
  }

  const claimTokens = new Set(extractContentTokens(claimOrHypothesis));
  let overlapScore = 0;
  if (citedUnits.length > 0 && claimTokens.size > 0) {
    const citedTokens = new Set<string>();
    for (const u of citedUnits) {
      for (const tok of extractContentTokens(u.text)) citedTokens.add(tok);
    }
    let hits = 0;
    for (const tok of claimTokens) {
      if (citedTokens.has(tok)) hits += 1;
    }
    overlapScore = Math.round((hits / claimTokens.size) * 1000) / 1000;
    if (overlapScore === 0) {
      warnings.push('Zero content-token overlap between claim and cited text; verify cited IDs are not off-by-one.');
    }
  }

  if (normalizedVerdict === 'entailed' && cueSet.size > 0) {
    warnings.push(
      `Cited evidence for "${label}" contains exception/negation cues (${[...cueSet].sort().join(', ')}); confirm no carve-out flips the verdict to contradicted.`,
    );
  }

  return {
    ok: errors.length === 0,
    label,
    normalizedVerdict,
    citedCount: uniqueCited.length,
    missingIds,
    errors,
    warnings,
    exceptionCuesInCited: [...cueSet].sort(),
    overlapScore,
  };
}

/** Batch-verify a list of structured claim/clause verdicts against a `CitationIndex`. */
export function verifyVerdictBatch(
  entries: readonly BatchVerdictInput[],
  index: CitationIndex,
): { ok: boolean; checked: number; failed: number; results: Record<string, StructuredEvidenceCheck> } {
  const results: Record<string, StructuredEvidenceCheck> = {};
  let failed = 0;
  for (const entry of entries) {
    const check = verifyStructuredEntailment(entry.claim, entry.label, entry.citedIds, index);
    results[entry.id] = check;
    if (!check.ok) failed += 1;
  }
  return {
    ok: failed === 0,
    checked: entries.length,
    failed,
    results,
  };
}
