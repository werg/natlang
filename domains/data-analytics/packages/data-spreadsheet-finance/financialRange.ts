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
/** Parse a CSV string into an array of row objects keyed by header.
 * Handles a two-row header (a units/label row followed by the year row) by
 * detecting the first row that contains a year column and using it as the header. */
export function parseFinancialCsv(csvText: string): Record<string, string>[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const parseLine = (line: string): string[] => {
    const state = { cells: [] as string[], cur: '', inQuotes: false };
    for (const ch of line) {
      if (state.inQuotes) {
        if (ch === '"') {
          state.inQuotes = false;
        } else state.cur += ch;
      } else {
        if (ch === '"') state.inQuotes = true;
        else if (ch === ',') { state.cells.push(state.cur.trim()); state.cur = ''; }
        else state.cur += ch;
      }
    }
    state.cells.push(state.cur.trim());
    return state.cells;
  };
  let headerIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const cells = parseLine(lines[i]);
    if (cells.some((c) => /^\d{4}$/.test(c.trim()))) { headerIdx = i; break; }
  }
  const headers = parseLine(lines[headerIdx]);
  return lines.slice(headerIdx + 1).map((line) => {
    const cells = parseLine(line);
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


/**
 * Compute the variance (difference) between two rows in a financial_table.csv.
 *
 * Finds the two rows by label (case-insensitive substring match), extracts the
 * numeric value for the given year column (defaults to the first numeric year
 * column, typically the latest year), and returns rowA - rowB.
 *
 * Usage:
 *   const v = computeRowVariance(csvText, 'mortgage loans (average)', 'mortgage loans (period-end)');
 */
export function computeRowVariance(
  csvText: string,
  rowLabelA: string,
  rowLabelB: string,
  year?: string
): number {
  const rows = parseFinancialCsv(csvText);
  if (rows.length === 0) return 0;
  const headers = Object.keys(rows[0]);
  const yearCols = headers.filter((h) => /^\d{4}$/.test(h.trim()));
  const col = year ?? yearCols[0] ?? headers[1];
  const find = (label: string): number | null => {
    const needle = label.toLowerCase().trim();
    const row = rows.find((r) => {
      const key = Object.keys(r).find((k) => !/^\d{4}$/.test(k.trim()) && !/percent/i.test(k)) ?? Object.keys(r)[0];
      return (r[key] ?? '').toLowerCase().includes(needle);
    });
    if (!row) return null;
    const raw = (row[col] ?? '').replace(/[$,]/g, '').trim();
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : null;
  };
  const a = find(rowLabelA);
  const b = find(rowLabelB);
  if (a === null || b === null) return 0;
  return a - b;
}

import { parseAccountingNumber, roundHalfUp } from './financeMath.js';

/**
 * Parse a two-column financial_table.csv (no header row) into { label, value } rows.
 * Values are accounting-formatted ("$ 599497", "(1,234)").
 */
export function parseTwoColumnCsv(csvText: string): { label: string; value: number }[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: { label: string; value: number }[] = [];
  for (const line of lines) {
    const idx = line.indexOf(',');
    if (idx < 0) continue;
    const label = line.slice(0, idx).trim();
    const value = parseAccountingNumber(line.slice(idx + 1).trim());
    if (label && value !== null) rows.push({ label, value });
  }
  return rows;
}

/**
 * Compute a percentage/ratio of one labeled row over another in a two-column
 * financial_table.csv (no header row). Handles accounting-style values like
 * "$ 599497", "(1,234)", "572079".
 *
 * Usage:
 *   const pct = computeRowRatioPct(csvText, 'fair value of global payments', 'total purchase consideration');
 *   // -> 48.83 (percent)
 */
export function computeRowRatioPct(
  csvText: string,
  numeratorLabel: string,
  denominatorLabel: string,
  decimals: number = 2,
): number | null {
  const rows = parseTwoColumnCsv(csvText);
  const find = (label: string): number | null => {
    const needle = label.toLowerCase().trim();
    for (const r of rows) {
      if (r.label.toLowerCase().includes(needle)) return r.value;
    }
    return null;
  };
  const num = find(numeratorLabel);
  const den = find(denominatorLabel);
  if (num === null || den === null || den === 0) return null;
  return roundHalfUp((num / den) * 100, decimals);
}

/**
 * Compute the percentage-point change of a labeled row between two year columns
 * in a two-year financial_table.csv (e.g. "Expected dividend yield" 2019 vs 2018).
 * Parses percent cells ("4.0%") and returns (latest - earliest) in percentage points.
 *
 * Usage:
 *   const chg = computePercentPointChange(csvText, 'Expected dividend yield'); // -> 0.0
 */
export function computePercentPointChange(
  csvText: string,
  rowLabel: string,
  latestYear?: string,
  earliestYear?: string
): number {
  const rows = parseFinancialCsv(csvText);
  if (rows.length === 0) return 0;
  const headers = Object.keys(rows[0]);
  const yearCols = headers.filter((h) => /^\d{4}$/.test(h.trim()));
  const latest = latestYear ?? yearCols[0];
  const earliest = earliestYear ?? yearCols[1];
  if (!latest || !earliest) return 0;
  const needle = rowLabel.toLowerCase().trim();
  const row = rows.find((r) => {
    const key = Object.keys(r).find((k) => !/^\d{4}$/.test(k.trim()) && !/percent/i.test(k)) ?? Object.keys(r)[0];
    return (r[key] ?? '').toLowerCase().includes(needle);
  });
  if (!row) return 0;
  const parsePct = (raw: string | undefined): number | null => {
    if (raw === undefined) return null;
    const m = raw.replace(/[$,]/g, '').match(/-?[\d.]+/);
    if (!m) return null;
    const n = parseFloat(m[0]);
    return Number.isFinite(n) ? n : null;
  };
  const a = parsePct(row[latest]);
  const b = parsePct(row[earliest]);
  if (a === null || b === null) return 0;
  return a - b;
}


/**
 * Compute the percent change of a labeled row between two year columns
 * (e.g. "operating income" 2011 vs 2010). Returns (latest - earliest) / earliest * 100.
 *
 * Usage:
 *   const pct = computeRowPercentChange(csvText, 'operating income', '2011', '2010'); // -> 10.05
 */
export function computeRowPercentChange(
  csvText: string,
  rowLabel: string,
  latestYear?: string,
  earliestYear?: string,
  decimals: number = 2
): number {
  const rows = parseFinancialCsv(csvText);
  if (rows.length === 0) return 0;
  const headers = Object.keys(rows[0]);
  const yearCols = headers.filter((h) => /^\d{4}$/.test(h.trim()));
  const latest = latestYear ?? yearCols[0];
  const earliest = earliestYear ?? yearCols[1];
  if (!latest || !earliest) return 0;
  const needle = rowLabel.toLowerCase().trim();
  const row = rows.find((r) => {
    const key = Object.keys(r).find((k) => !/^\d{4}$/.test(k.trim()) && !/percent/i.test(k)) ?? Object.keys(r)[0];
    return (r[key] ?? '').toLowerCase().includes(needle);
  });
  if (!row) return 0;
  const parseNum = (raw: string | undefined): number | null => {
    if (raw === undefined) return null;
    const m = raw.replace(/[$,%()]/g, '').match(/-?[\d.]+/);
    if (!m) return null;
    const n = parseFloat(m[0]);
    return Number.isFinite(n) ? n : null;
  };
  const a = parseNum(row[latest]);
  const b = parseNum(row[earliest]);
  if (a === null || b === null || b === 0) return 0;
  return roundHalfUp(((a - b) / b) * 100, decimals);
}


/**
 * Compute the average of a labeled row across a set of year columns
 * (e.g. "revenue" 2008-2010). Returns the mean of the numeric cells.
 *
 * Usage:
 *   const avg = computeRowAverage(csvText, 'revenue', ['2008','2009','2010']); // -> 6308.33
 */
export function computeRowAverage(
  csvText: string,
  rowLabel: string,
  years?: string[],
  decimals: number = 2
): number {
  const rows = parseFinancialCsv(csvText);
  if (rows.length === 0) return 0;
  const headers = Object.keys(rows[0]);
  const yearCols = headers.filter((h) => /^\d{4}$/.test(h.trim()));
  const cols = years ?? yearCols;
  const needle = rowLabel.toLowerCase().trim();
  const row = rows.find((r) => {
    const key = Object.keys(r).find((k) => !/^\d{4}$/.test(k.trim()) && !/percent/i.test(k)) ?? Object.keys(r)[0];
    return (r[key] ?? '').toLowerCase().includes(needle);
  });
  if (!row) return 0;
  const vals: number[] = [];
  for (const col of cols) {
    const raw = (row[col] ?? '').replace(/[$,%()]/g, '').trim();
    const m = raw.match(/-?[\d.]+/);
    if (!m) continue;
    const n = parseFloat(m[0]);
    if (Number.isFinite(n)) vals.push(n);
  }
  if (vals.length === 0) return 0;
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  return roundHalfUp(avg, decimals);
}



/**
 * Extract the numeric value of a single labeled row for a specific year column
 * from a financial_table.csv. Handles accounting-style cells ("$ 9,431", "(4)",
 * "8,728*") and a two-row header (a units/label row followed by the year row).
 * Returns null when the row or year column is not found.
 *
 * Usage:
 *   const v = extractRowValue(csvText, 'U.S. tax reform charge', '2019'); // -> 146
 */
export function extractRowValue(
  csvText: string,
  rowLabel: string,
  year?: string
): number | null {
  const rows = parseFinancialCsv(csvText);
  if (rows.length === 0) return null;
  const headers = Object.keys(rows[0]);
  const yearCols = headers.filter((h) => /^\d{4}$/.test(h.trim()));
  const col = year ?? yearCols[0];
  if (!col) return null;
  const needle = rowLabel.toLowerCase().trim();
  const row = rows.find((r) => {
    const key = Object.keys(r).find((k) => !/^\d{4}$/.test(k.trim()) && !/percent/i.test(k)) ?? Object.keys(r)[0];
    return (r[key] ?? '').toLowerCase().includes(needle);
  });
  if (!row) return null;
  const raw = (row[col] ?? '').replace(/[$,%()*]/g, '').trim();
  const m = raw.match(/-?[\d.]+/);
  if (!m) return null;
  const n = parseFloat(m[0]);
  return Number.isFinite(n) ? n : null;
}
