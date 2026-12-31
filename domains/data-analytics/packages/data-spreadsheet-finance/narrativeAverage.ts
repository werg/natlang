/**
 * Crisp helper for SEC narrative-sourced averages.
 *
 * When a task asks for an average over a set of years and the values live in
 * the narrative (filing_context.txt) rather than financial_table.csv, extract
 * the per-year amounts from the narrative text and average them.
 *
 * Usage:
 *   const avg = computeNarrativeAverage(narrativeText, /thrift plan contributions were/i, ['2008','2007','2006']);
 *   // -> 13.666666666666666
 */

/** Extract the numeric amount that follows a keyword phrase in a narrative line. */
export function extractNarrativeAmount(text: string, keyword: RegExp): number | null {
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    if (!keyword.test(line)) continue;
    const m = line.match(/\$\s*([\d,]+(?:\.\d+)?)/);
    if (m) {
      const n = parseFloat(m[1].replace(/,/g, ''));
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

/**
 * Compute the average of a narrative-sourced metric across the given years.
 * The narrative states one amount per year (e.g. "$ 14 million in 2008, $ 14 million in 2007, and $ 13 million in 2006").
 * Returns the arithmetic mean, or null if no amounts are found.
 */
export function computeNarrativeAverage(text: string, keyword: RegExp, years: string[]): number | null {
  const sentences = text.split(/[.\n]/);
  const amounts: number[] = [];
  for (const year of years) {
    for (const s of sentences) {
      if (!keyword.test(s)) continue;
      if (!s.includes(year)) continue;
      const parts = s.split(/\s*(?:,|and|;)\s*/);
      for (const p of parts) {
        if (p.includes(year)) {
          const m = p.match(/\$\s*([\d,]+(?:\.\d+)?)/);
          if (m) {
            const n = parseFloat(m[1].replace(/,/g, ''));
            if (Number.isFinite(n)) { amounts.push(n); break; }
          }
        }
      }
      break;
    }
  }
  if (amounts.length === 0) return null;
  return amounts.reduce((s, n) => s + n, 0) / amounts.length;
}
