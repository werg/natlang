/**
 * Deterministic multi-hop synthesis helpers for HotpotQA-style answer.json tasks.
 *
 * These helpers do the mechanical, non-judgment work:
 *  - extracting keywords from a question,
 *  - grepping a docs index + doc files for those keywords,
 *  - returning ranked candidate docs with the matching snippets,
 *  - and building the canonical answer.json payload.
 *
 * The semantic chaining (which hop leads to which) stays in the caller;
 * these helpers only narrow the search space and validate the output.
 */

export interface DocIndexEntry {
  docId: string;
  title: string;
  file: string;
}

export interface DocSnippet {
  docId: string;
  title: string;
  file: string;
  snippet: string;
  score: number;
}

/**
 * Extract candidate keywords from a question string.
 * Keeps alphabetic/numeric tokens of length >= 3, drops stopwords.
 */
export function extractKeywords(question: string): string[] {
  const stop = new Set([
    'the', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from',
    'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'this', 'that',
    'these', 'those', 'what', 'who', 'where', 'when', 'why', 'how', 'which', 'whom',
    'whose', 'do', 'does', 'did', 'have', 'has', 'had', 'will', 'would', 'can', 'could',
    'should', 'shall', 'may', 'might', 'must', 'i', 'you', 'he', 'she', 'we', 'they',
    'me', 'him', 'her', 'us', 'them', 'my', 'your', 'his', 'our', 'their', 'about',
    'into', 'over', 'under', 'after', 'before', 'between', 'through', 'during',
    'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
    'only', 'own', 'same', 'than', 'too', 'very', 'just', 'also', 'as', 'if', 'or',
    'and', 'but', 'so', 'yet', 'not', 'no', 'nor', 'here', 'there', 'then', 'now',
  ]);
  const tokens = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 3 && !stop.has(t));
  return [...new Set(tokens)];
}

/**
 * Parse a docs/index.json payload into a normalized doc list.
 * Accepts either a JSON array of { doc_id, title, file, ... } or a { docs: [...] } wrapper.
 * Returns [] on any parse/shape failure.
 */
export function parseDocIndex(text: string): DocIndexEntry[] {
  try {
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.docs) ? parsed.docs : null);
    if (!arr) return [];
    const out: DocIndexEntry[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const docId = String(o.doc_id ?? o.id ?? '').trim();
      const file = String(o.file ?? o.path ?? '').trim();
      if (!docId || !file) continue;
      out.push({ docId, title: String(o.title ?? '').trim(), file });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Score a single doc's text against a keyword list.
 * Returns the number of distinct keywords present (case-insensitive).
 */
export function scoreDocText(text: string, keywords: string[]): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    if (kw.length >= 3 && lower.includes(kw.toLowerCase())) score++;
  }
  return score;
}

/**
 * Find the best-matching docs for a question by scoring each doc's text
 * against the extracted keywords. Returns docs ranked by score (desc),
 * then by docId. Only docs with score > 0 are returned.
 *
 * @param indexText  raw docs/index.json text
 * @param docTexts   map from docId -> raw doc text (already read)
 * @param question   the question string
 * @param maxResults max number of docs to return (default 5)
 */
export function findRelevantDocs(
  indexText: string,
  docTexts: Record<string, string>,
  question: string,
  maxResults: number = 5,
): DocSnippet[] {
  const keywords = extractKeywords(question);
  const index = parseDocIndex(indexText);
  const scored: DocSnippet[] = [];
  for (const entry of index) {
    const text = docTexts[entry.docId];
    if (!text) continue;
    const score = scoreDocText(text, keywords);
    if (score <= 0) continue;
    const snippet = text.trim().split('\n').filter(l => l.trim()).slice(0, 3).join(' ').slice(0, 400);
    scored.push({ docId: entry.docId, title: entry.title, file: entry.file, snippet, score });
  }
  scored.sort((a, b) => b.score - a.score || a.docId.localeCompare(b.docId));
  return scored.slice(0, maxResults);
}

/**
 * Build the canonical answer.json payload from a raw answer string.
 * Deduplicates and trims supporting_docs.
 */
export function buildAnswerJson(answer: string, supportingDocs?: string[]): { answer: string; supporting_docs?: string[] } {
  const payload: { answer: string; supporting_docs?: string[] } = { answer: answer.trim() };
  if (supportingDocs && supportingDocs.length > 0) {
    payload.supporting_docs = [...new Set(supportingDocs.map(d => d.trim()).filter(Boolean))];
  }
  return payload;
}

/** Serialize the answer payload to the exact JSON text written to answer.json. */
export function serializeAnswerJson(answer: string, supportingDocs?: string[]): string {
  return JSON.stringify(buildAnswerJson(answer, supportingDocs));
}

/** Validate a parsed answer.json payload. */
export function validateAnswerJson(payload: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['answer.json must be a JSON object'] };
  }
  const obj = payload as Record<string, unknown>;
  const keys = Object.keys(obj);
  const allowed = new Set(['answer', 'supporting_docs']);
  for (const k of keys) {
    if (!allowed.has(k)) errors.push('unexpected key: ' + k);
  }
  if (keys.length === 0) errors.push('answer.json must contain at least "answer"');
  const ans = obj.answer;
  if (typeof ans !== 'string' || ans.trim().length === 0) {
    errors.push('answer must be a non-empty string');
  }
  if (obj.supporting_docs !== undefined) {
    if (!Array.isArray(obj.supporting_docs) || obj.supporting_docs.some(d => typeof d !== 'string' || d.trim().length === 0)) {
      errors.push('supporting_docs must be an array of non-empty strings');
    }
  }
  return { ok: errors.length === 0, errors };
}
