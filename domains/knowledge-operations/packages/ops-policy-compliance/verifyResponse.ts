// Crisp helper for multi-constraint compliance tasks (ko_ifmulti).
// Verifies a draft response against the BRIEF constraints. The caller writes the
// verified text to response.txt with the file write tool.

export function verifyResponse(draft: string, constraints: {
  minPlaceholders?: number;
  allCaps?: boolean;
  requiredWords?: string[];
  forbiddenWords?: string[];
  minWords?: number;
  maxWords?: number;
  requiredPunctuation?: string[];
  forbiddenPunctuation?: string[];
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const text = draft;
  if (constraints.allCaps && text !== text.toUpperCase()) errors.push("response must be ALL CAPS");
  if (constraints.minPlaceholders !== undefined) {
    const m = text.match(/\[[^\]]+\]/g);
    if (!m || m.length < constraints.minPlaceholders) errors.push("need >= " + constraints.minPlaceholders + " [placeholders]");
  }
  if (constraints.requiredWords) for (const w of constraints.requiredWords) {
    if (!text.toLowerCase().includes(w.toLowerCase())) errors.push("missing required word: " + w);
  }
  if (constraints.forbiddenWords) for (const w of constraints.forbiddenWords) {
    if (text.toLowerCase().includes(w.toLowerCase())) errors.push("forbidden word present: " + w);
  }
  if (constraints.minWords !== undefined) {
    const wc = text.trim().split(/\s+/).filter(Boolean).length;
    if (wc < constraints.minWords) errors.push("too few words: " + wc + " < " + constraints.minWords);
  }
  if (constraints.maxWords !== undefined) {
    const wc = text.trim().split(/\s+/).filter(Boolean).length;
    if (wc > constraints.maxWords) errors.push("too many words: " + wc + " > " + constraints.maxWords);
  }
  if (constraints.requiredPunctuation) for (const p of constraints.requiredPunctuation) {
    if (!text.includes(p)) errors.push("missing punctuation: " + p);
  }
  if (constraints.forbiddenPunctuation) for (const p of constraints.forbiddenPunctuation) {
    if (text.includes(p)) errors.push("forbidden punctuation present: " + p);
  }
  return { ok: errors.length === 0, errors };
}
