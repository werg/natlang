/**
 * Crisp helper for SEC monthly-period financial tables (e.g. share-repurchase
 * tables with a "total" row and a per-month "total number of shares" column).
 *
 * Parses the CSV rows, drops the "total" row, and returns the arithmetic mean
 * of the per-period numeric values (the value the question asks for).
 *
 * Usage:
 *   const avg = computeMonthlyAverage(csvText, 'total number of shares');
 */

/** Strip accounting/currency noise and parse a number. Returns null if none. */
function parseNum(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const m = raw.replace(/[$,%()]/g, '').match(/-?[\d.]+/);
  if (!m) return null;
  const n = parseFloat(m[0]);
  return Number.isFinite(n) ? n : null;
}

/** Parse a CSV string into rows of trimmed cells (handles quoted commas). */
function parseCsvRows(csvText: string): string[][] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return lines.map((line) => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (const ch of line) {
      if (inQuotes) {
        if (ch === '"') inQuotes = false;
        else cur += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === ',') { cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  });
}

/**
 * Compute the arithmetic mean of a numeric column across the non-total rows of a
 * monthly-period financial table. The column is matched by a case-insensitive
 * substring of the header (default: "total number of shares"). The "total" row
 * is excluded so the mean is over the individual periods, not the grand total.
 */
export function computeMonthlyAverage(csvText: string, columnMatch?: string): number {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return 0;
  const headers = rows[0].map((h) => h.toLowerCase());
  const needle = (columnMatch ?? 'total number of shares').toLowerCase();
  const colIdx = headers.findIndex((h) => h.includes(needle));
  if (colIdx < 0) return 0;
  const values: number[] = [];
  for (const row of rows.slice(1)) {
    const label = (row[0] ?? '').toLowerCase();
    if (label.startsWith('total')) continue; // exclude the grand-total row
    const n = parseNum(row[colIdx]);
    if (n !== null) values.push(n);
  }
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
