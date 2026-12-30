/**
 * Crisp helpers for multi-hop / deep-research answer.json emission.
 * Builds and validates the exact {"answer": "...", "supporting_docs": [...]} artifact.
 */

export interface AnswerJson {
  answer: string;
  supporting_docs?: string[];
}

/** Build the canonical answer.json payload from a raw answer string. */
export function buildAnswerJson(answer: string, supportingDocs?: string[]): AnswerJson {
  const payload: AnswerJson = { answer: answer.trim() };
  if (supportingDocs && supportingDocs.length > 0) {
    payload.supporting_docs = [...new Set(supportingDocs.map(d => d.trim()).filter(Boolean))];
  }
  return payload;
}

/** Serialize the answer payload to the exact JSON text written to answer.json. */
export function serializeAnswerJson(answer: string, supportingDocs?: string[]): string {
  return JSON.stringify(buildAnswerJson(answer, supportingDocs));
}

/**
 * Validate a parsed answer.json payload.
 * Returns { ok, errors } — ok is true only when the payload is a single
 * object with a non-empty string "answer" field and no extra keys.
 */
export function validateAnswerJson(payload: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['answer.json must be a JSON object'] };
  }
  const obj = payload as Record<string, unknown>;
  const keys = Object.keys(obj);
  const allowed = new Set(['answer', 'supporting_docs']);
  for (const k of keys) {
    if (!allowed.has(k)) errors.push(`unexpected key: ${k}`);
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

/** Parse and validate answer.json text; returns the parsed payload or null. */
export function parseAnswerJson(text: string): AnswerJson | null {
  try {
    const parsed = JSON.parse(text);
    const v = validateAnswerJson(parsed);
    return v.ok ? (parsed as AnswerJson) : null;
  } catch {
    return null;
  }
}

/**
 * Extract the answer letter (A/B/C/D) from a raw answer string.
 * Returns the uppercase letter if the answer is a single letter, else null.
 */
export function extractAnswerLetter(answer: string): string | null {
  const m = answer.trim().match(/^([A-D])(?:\b|$)/i);
  return m ? m[1].toUpperCase() : null;
}


/**
 * Parse a multi-doc index (docs/index.json) into a normalized doc list.
 * Accepts either a JSON array of { doc_id, title, file, ... } or a
 * { docs: [...] } wrapper. Returns [] on any parse/shape failure.
 */
export interface DocIndexEntry {
  docId: string;
  title: string;
  file: string;
}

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
