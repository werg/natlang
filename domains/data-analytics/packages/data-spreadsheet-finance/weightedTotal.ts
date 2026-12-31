/**
 * Crisp helper for TAT-QA hybrid table+text analytics: compute a weighted total
 * (e.g. shares x price) and attach the correct scale from the narrative units.
 *
 * The narrative paragraphs state the table's unit (e.g. "in millions"). The
 * numeric answer must be expressed in that SAME unit — never downgrade it to
 * "thousand". If the table is in millions, 42 shares x $54.33 + 22 x $55.07
 * = 3493.4 means 3493.4 MILLION, not thousand.
 */

/** Parse a numeric cell, stripping $, commas, and %. Returns null if non-numeric. */
export function parseNumericCell(raw: string | undefined | null): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = raw.replace(/[$,%\s]/g, '').trim();
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Compute sum(quantity * price) over rows and return the value in the unit
 * stated by the narrative (e.g. "million"). The scale is taken from the
 * narrative, not guessed.
 */
export function computeWeightedTotal(
  rows: { quantity: number; price: number }[],
  scale: 'thousand' | 'million' | 'billion' | 'percent' | '',
): { answer: number; scale: string } {
  const total = rows.reduce((s, r) => s + r.quantity * r.price, 0);
  return { answer: Math.round(total * 100) / 100, scale };
}

/**
 * Extract the unit scale ("thousand" | "million" | "billion") stated in a
 * narrative paragraph such as "(in millions, except per-share amounts)".
 * Returns '' when no unit is stated.
 */
export function extractNarrativeScale(paragraphText: string): 'thousand' | 'million' | 'billion' | '' {
  const m = paragraphText.match(/in\s+(thousands?|millions?|billions?)/i);
  if (!m) return '';
  const w = m[1].toLowerCase();
  if (w.startsWith('billion')) return 'billion';
  if (w.startsWith('million')) return 'million';
  if (w.startsWith('thousand')) return 'thousand';
  return '';
}
