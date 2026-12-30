/**
 * Crisp helpers for SEC financial-table range/spreadsheet tasks.
 *
 * Use when a task asks for a numeric range/spread/difference over a
 * financial_table.csv (e.g. "range of stock prices", "max - min").
 *
 * Usage:
 *   const rows = parseFinancialCsv(csvText);
 *   const prices = extractPriceColumn(rows);
 *   const r = computeRange(prices);
 *   const answer = formatAnswer(r);
 */

/** Parse a CSV string into an array of row objects keyed by header. */
export function parseFinancialCsv(csvText: string): Record<string, string>[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cells = line.split(',').map((c) => c.trim());
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    return row;
  });
}

/** Extract a numeric column from parsed rows, skipping non-numeric/blank cells. */
export function extractPriceColumn(rows: Record<string, string>[], columnName?: string): number[] {
  if (rows.length === 0) return [];
  const col = columnName ?? Object.keys(rows[0]).find((k) => /price|cost|rate|value/i.test(k)) ?? Object.keys(rows[0])[0];
  return rows
    .map((r) => {
      const raw = (r[col] ?? '').replace(/[$,]/g, '').trim();
      const n = parseFloat(raw);
      return Number.isFinite(n) ? n : null;
    })
    .filter((n): n is number => n !== null);
}

/** Compute max - min over a numeric array. Returns 0 for empty input. */
export function computeRange(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.max(...values) - Math.min(...values);
}

/** Format a numeric answer for answer.txt (2-decimal, trimmed). */
export function formatAnswer(value: number): string {
  return value.toFixed(2).replace(/\.?0+$/, '');
}
