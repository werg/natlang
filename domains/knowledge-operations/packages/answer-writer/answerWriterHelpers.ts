/**
 * Crisp helpers for multi-hop / deep-research answer.json emission.
 * Builds and validates the exact {"answer": "..."} artifact.
 */

export interface AnswerJson {
  answer: string;
}

/** Build the canonical answer.json payload from a raw answer string. */
export function buildAnswerJson(answer: string): AnswerJson {
  return { answer: answer.trim() };
}

/** Serialize the answer payload to the exact JSON text written to answer.json. */
export function serializeAnswerJson(answer: string): string {
  return JSON.stringify(buildAnswerJson(answer));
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
  if (keys.length !== 1 || keys[0] !== 'answer') {
    errors.push('answer.json must contain exactly one key: "answer"');
  }
  const ans = obj.answer;
  if (typeof ans !== 'string' || ans.trim().length === 0) {
    errors.push('answer must be a non-empty string');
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
