/**
 * Crisp helpers for coarse-batching long-context records and deterministic tallying.
 */

export interface ContextRecord {
  readonly id: string;
  readonly text: string;
  readonly fields?: Record<string, string>;
}

/**
 * Parse newline-delimited records (including `Key: Value || Key: Value` pipe-separated lines)
 * deterministically inside `eval` without shelling out to bash/python.
 */
export function parsePipeRecords(rawText: string, filterLine?: (line: string, fields: Record<string, string>) => boolean): ContextRecord[] {
  const out: ContextRecord[] = [];
  const lines = rawText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || !line.includes('||')) continue;
    const fields: Record<string, string> = {};
    for (const seg of line.split('||')) {
      const idx = seg.indexOf(':');
      if (idx > 0) {
        const key = seg.slice(0, idx).trim();
        const val = seg.slice(idx + 1).trim();
        if (key) fields[key] = val;
      }
    }
    if (filterLine && !filterLine(line, fields)) continue;
    const text = fields.Instance ?? fields.Text ?? fields.Content ?? line;
    out.push({ id: String(out.length + 1), text, fields });
  }
  return out;
}

export interface BatchOptions {
  /** Target upper bound on number of coarse batches (default 10). */
  readonly maxBatches?: number;
  /** Soft character budget per batch so each model call stays fast and bounded (default 14000). */
  readonly maxCharsPerBatch?: number;
}

/**
 * Partition records into balanced coarse batches so semantic classification takes ~4–12 calls
 * rather than one model call per record.
 */
export function batchRecords<T extends ContextRecord>(
  records: readonly T[],
  options: BatchOptions = {},
): T[][] {
  if (records.length === 0) return [];
  const maxBatches = Math.max(1, Math.floor(options.maxBatches ?? 10));
  const maxChars = Math.max(1000, Math.floor(options.maxCharsPerBatch ?? 14_000));
  const totalChars = records.reduce((acc, r) => acc + r.id.length + r.text.length + 16, 0);
  const minBatchesByChars = Math.max(1, Math.ceil(totalChars / maxChars));
  const targetBatches = Math.min(records.length, Math.max(minBatchesByChars, Math.min(maxBatches, Math.ceil(records.length / 25))));
  const targetItemsPerBatch = Math.max(1, Math.ceil(records.length / targetBatches));

  const batches: T[][] = [];
  let current: T[] = [];
  let currentChars = 0;
  for (const rec of records) {
    const recChars = rec.id.length + rec.text.length + 16;
    if (
      current.length > 0 &&
      (current.length >= targetItemsPerBatch || (currentChars + recChars > maxChars && batches.length + 1 < maxBatches * 2))
    ) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(rec);
    currentChars += recChars;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export interface ContextRecordsParseResult {
  readonly format: 'pipe' | 'lines';
  readonly records: ContextRecord[];
}

export interface LoadAndBatchContextOptions extends BatchOptions {
  /** Optional sandbox reader function (pass `read` from eval scope) or env object with `readFile`. */
  readonly read?: (path: string) => Promise<unknown> | unknown;
  readonly env?: { readFile: (path: string) => Promise<unknown> | unknown };
  /** Optional record filter applied after parsing each line/record. */
  readonly filterLine?: (line: string, fields: Record<string, string>) => boolean;
  /** Optional line limit to cap records processed when sampling. */
  readonly maxRecords?: number;
}

export interface LoadedContextBatches {
  readonly format: 'pipe' | 'lines';
  readonly totalRecords: number;
  readonly records: ContextRecord[];
  readonly batches: Array<Array<{ readonly id: string; readonly text: string }>>;
}

/**
 * Parse BOTH pipe-delimited (`Date: ... || User: ... || Instance: ...`) AND plain line-per-item
 * formats deterministically in memory with zero bash/python temp files.
 */
export function parseContextRecords(
  rawText: string,
  filterLine?: (line: string, fields: Record<string, string>) => boolean,
): ContextRecordsParseResult {
  const pipeRecords = parsePipeRecords(rawText, filterLine);
  const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const pipeLineCount = rawLines.filter((l) => l.includes('||') && l.includes(':')).length;
  if (pipeLineCount >= 2 || (pipeLineCount >= 1 && pipeLineCount * 2 >= rawLines.length)) {
    return { format: 'pipe', records: pipeRecords };
  }
  const records: ContextRecord[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    const fields: Record<string, string> = {};
    if (filterLine && !filterLine(line, fields)) continue;
    records.push({ id: String(records.length + 1), text: line, fields });
  }
  return { format: 'lines', records };
}

/**
 * One-call helper that loads `context.txt` (via `opts.read` / `opts.env` or pre-read raw text),
 * parses BOTH pipe-delimited (`Date: ... || User: ... || Instance: ...`) AND plain line-per-item
 * formats, and partitions them into balanced coarse batches with zero bash/python temp files.
 */
export async function loadAndBatchContext(
  pathOrRawText: string,
  opts: LoadAndBatchContextOptions = {},
): Promise<LoadedContextBatches> {
  const input = String(pathOrRawText ?? '');
  const reader = opts.read ?? (opts.env ? (p: string) => opts.env!.readFile(p) : undefined);
  const looksLikePath = input.length > 0 && input.length <= 260 && !/[\r\n]/.test(input);
  let rawText = input;
  if (reader && looksLikePath) {
    rawText = String((await reader(input)) ?? '');
  } else if (!reader && looksLikePath && /^[^|\r\n]+\.(?:txt|jsonl|csv|tsv|log|md)$/i.test(input.trim())) {
    throw new Error(
      `loadAndBatchContext("${input.trim()}") needs workspace text or a reader; call await chunkRecords.loadAndBatchContext("${input.trim()}", { read }) or pass await read("${input.trim()}").`,
    );
  }
  const parsed = parseContextRecords(rawText, opts.filterLine);
  const limited =
    typeof opts.maxRecords === 'number' && Number.isFinite(opts.maxRecords) && opts.maxRecords > 0
      ? parsed.records.slice(0, Math.floor(opts.maxRecords))
      : parsed.records;
  const compactItems = limited.map(({ id, text }) => ({ id, text }));
  const batches = batchRecords(compactItems, {
    maxBatches: opts.maxBatches,
    maxCharsPerBatch: opts.maxCharsPerBatch,
  });
  return {
    format: parsed.format,
    totalRecords: limited.length,
    records: limited,
    batches,
  };
}

/** Deterministically tally normalized labels from classified items. */
export function tallyCounts(labels: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const raw of labels) {
    const key = String(raw ?? '').trim();
    if (!key) continue;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** Sort tallied labels descending by count with deterministic alphabetical tie-breaking. */
export function rankCounts(counts: Readonly<Record<string, number>>): Array<{ label: string; count: number }> {
  return Object.entries(counts)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.label.localeCompare(b.label)));
}
