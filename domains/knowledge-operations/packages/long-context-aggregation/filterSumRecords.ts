/**
 * Deterministic filtered-sum aggregation over long-context records.
 *
 * Supports BOTH formats:
 *  - pipe-delimited: "Key: Value || Key: Value"
 *  - ledger-style:   "Record NNNNN | Key: Value | Key: Value | ..."
 *
 * Parses records, applies an optional predicate on the parsed fields, and sums a numeric
 * field across the matching records. Zero LLM calls, zero scratch files, zero shelling out.
 */
import { parsePipeRecords } from './chunkRecords.js';

export interface FilterSumOptions {
  /** Field to sum (e.g. "TotalUSD"). Default "TotalUSD". */
  readonly sumField?: string;
  /** Predicate on parsed fields; return true to keep the record. */
  readonly filter?: (fields: Record<string, string>) => boolean;
  /** Rounding precision for the returned sum (default 2). */
  readonly precision?: number;
}

export interface FilterSumResult {
  readonly sum: number;
  readonly count: number;
  readonly matchedIds: string[];
}

/**
 * Parse ledger-style lines ("Record NNNNN | Key: Value | Key: Value | ...") into records.
 * Lines that do not contain " | " are skipped.
 */
export function parseLedgerRecords(rawText: string): Array<{ id: string; fields: Record<string, string> }> {
  const out: Array<{ id: string; fields: Record<string, string> }> = [];
  for (const rawLine of String(rawText ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes(' | ')) continue;
    const fields: Record<string, string> = {};
    let id = '';
    for (const seg of line.split(' | ')) {
      const s = seg.trim();
      if (!s) continue;
      const idx = s.indexOf(':');
      if (idx > 0) {
        const key = s.slice(0, idx).trim();
        const val = s.slice(idx + 1).trim();
        if (key) fields[key] = val;
      } else if (/^Record\s+\d+$/i.test(s)) {
        id = s.replace(/^Record\s+/i, '');
      }
    }
    if (Object.keys(fields).length === 0) continue;
    out.push({ id: id || String(out.length + 1), fields });
  }
  return out;
}

/**
 * Sum a numeric field across records matching a predicate.
 *
 * @param rawText  Raw context text (or a path string when read is provided).
 * @param options  sumField / filter / precision.
 * @param read     Optional reader for path-like inputs.
 */
export async function filterSumRecords(
  rawText: string,
  options: FilterSumOptions = {},
  read?: (path: string) => Promise<unknown> | unknown,
): Promise<FilterSumResult> {
  const input = String(rawText ?? '');
  const reader = read;
  const looksLikePath = input.length > 0 && input.length <= 260 && !/[\r\n]/.test(input);
  const text = reader && looksLikePath ? String((await reader(input)) ?? '') : input;
  const sumField = options.sumField ?? 'TotalUSD';
  const precision = Math.max(0, Math.floor(options.precision ?? 2));
  const pipeRecords = parsePipeRecords(text);
  const records = pipeRecords.length > 0
    ? pipeRecords.map((r: { id: string; fields?: Record<string, string> }) => ({ id: r.id, fields: r.fields ?? {} }))
    : parseLedgerRecords(text);
  const matched = options.filter ? records.filter((r) => options.filter!(r.fields)) : records;
  let sum = 0;
  const matchedIds: string[] = [];
  for (const rec of matched) {
    const raw = rec.fields[sumField];
    const n = raw !== undefined ? Number(String(raw).replace(/[^0-9.-]/g, '')) : NaN;
    if (Number.isFinite(n)) {
      sum += n;
      matchedIds.push(rec.id);
    }
  }
  const factor = 10 ** precision;
  return { sum: Math.round(sum * factor) / factor, count: matchedIds.length, matchedIds };
}
