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
  startEndWord?: string;
  sections?: number;
  bulletCount?: number;
  minAllCapsWords?: number;
  endWord?: string;
  titleMarker?: boolean;
  firstWord?: string;
  paragraphs?: number;
  paragraphDivider?: string;
  paragraphStartWord?: { index: number; word: string };
  wrappedInQuotes?: boolean;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const text = draft;
  if (constraints.wrappedInQuotes) {
    const t = text.trim();
    if (!(t.startsWith('"') && t.endsWith('"'))) errors.push('response must be wrapped in double quotes');
  }
  if (constraints.allCaps && text !== text.toUpperCase()) errors.push("response must be ALL CAPS");
  if (constraints.minPlaceholders !== undefined) {
    const m = text.match(/\[[^\]]+\]/g);
    if (!m || m.length < constraints.minPlaceholders) errors.push("need >= " + constraints.minPlaceholders + " [placeholders]");
  }
  if (constraints.requiredWords) for (const w of constraints.requiredWords) {
    if (!text.toLowerCase().includes(w.toLowerCase())) errors.push("missing required word: " + w);
  }
  if (constraints.forbiddenWords) for (const w of constraints.forbiddenWords) {
    const trimmed = w.trim();
    if (!trimmed) continue;
    const esc = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const left = /^\w/.test(trimmed) ? "\\b" : "(?:^|\\s)";
    const right = /\w$/.test(trimmed) ? "\\b" : "(?:$|\\s)";
    if (new RegExp(left + esc + right, "i").test(text)) errors.push("forbidden word present: " + w);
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
  if (constraints.bulletCount !== undefined) {
    const bullets = text.split(/\n/).filter(l => /^\s*[*\-]\s+/.test(l));
    if (bullets.length !== constraints.bulletCount) errors.push("need exactly " + constraints.bulletCount + " bullet points (lines starting with * or -), got " + bullets.length);
  }
  if (constraints.sections !== undefined) {
    const secs = text.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
    if (secs.length !== constraints.sections) errors.push("need exactly " + constraints.sections + " sections (blank-line separated), got " + secs.length);
  }
  if (constraints.minAllCapsWords !== undefined) {
    const caps = text.split(/\s+/).filter(w => /[A-Z]/.test(w) && w === w.toUpperCase());
    if (caps.length < constraints.minAllCapsWords) errors.push("need >= " + constraints.minAllCapsWords + " all-caps words, got " + caps.length);
  }
  if (constraints.endWord !== undefined) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const last = words[words.length - 1] ? words[words.length - 1].replace(/[^A-Za-z0-9]/g, "").toUpperCase() : "";
    if (last !== constraints.endWord.toUpperCase()) errors.push("response must end with: " + constraints.endWord);
  }
  if (constraints.startEndWord !== undefined) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const first = words[0] ? words[0].replace(/[^A-Za-z0-9]/g, "").toUpperCase() : "";
    const last = words[words.length - 1] ? words[words.length - 1].replace(/[^A-Za-z0-9]/g, "").toUpperCase() : "";
    if (first !== constraints.startEndWord.toUpperCase() || last !== constraints.startEndWord.toUpperCase()) errors.push("response must start and end with the same word: " + constraints.startEndWord);
  }
  if (constraints.titleMarker && !/<<[^>]+>>/.test(text)) errors.push("missing <<title>> marker");
  if (constraints.firstWord !== undefined) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const first = words[0] ? words[0].replace(/[^A-Za-z0-9]/g, "").toLowerCase() : "";
    if (first !== constraints.firstWord.toLowerCase()) errors.push("response must start with: " + constraints.firstWord);
  }
  const splitParagraphs = (raw: string, divider?: string): string[] => {
    if (divider) {
      const esc = divider.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return raw.split(new RegExp("\\n\\s*" + esc + "\\s*\\n")).map(s => s.trim()).filter(Boolean);
    }
    return raw.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
  };
  if (constraints.paragraphs !== undefined) {
    const paras = splitParagraphs(text, constraints.paragraphDivider);
    if (paras.length !== constraints.paragraphs) {
      const sepLabel = constraints.paragraphDivider ? "separated by " + constraints.paragraphDivider : "blank-line separated";
      errors.push("need exactly " + constraints.paragraphs + " paragraphs (" + sepLabel + "), got " + paras.length);
    }
  }
  if (constraints.paragraphStartWord !== undefined) {
    const paras = splitParagraphs(text, constraints.paragraphDivider);
    const p = paras[constraints.paragraphStartWord.index - 1];
    const first = p ? (p.split(/\s+/).filter(Boolean)[0] || "").replace(/[^A-Za-z0-9]/g, "").toLowerCase() : "";
    if (first !== constraints.paragraphStartWord.word.toLowerCase()) errors.push("paragraph " + constraints.paragraphStartWord.index + " must start with: " + constraints.paragraphStartWord.word);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Count case-insensitive occurrences of a single letter across the whole text
 * (body + postscript + markers). Use for letter-frequency constraints
 * ("letter e should appear less than N times").
 */
export function countLetterOccurrences(text: string, letter: string): number {
  const target = letter.toLowerCase();
  let count = 0;
  for (const ch of text) {
    if (ch.toLowerCase() === target) count++;
  }
  return count;
}
