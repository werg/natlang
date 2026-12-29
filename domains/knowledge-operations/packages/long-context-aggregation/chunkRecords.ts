/**
 * Crisp helpers for coarse-batching long-context records, resilient 1-call classification, and deterministic tallying.
 */
import classifyRecordBatch from './classifyRecordBatch.nl';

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
  /** Maximum records per batch so small models preserve 1-to-1 IDs cleanly (default 20). */
  readonly maxItemsPerBatch?: number;
  /** Soft character budget per batch so each model call stays fast and bounded (default 7500). */
  readonly maxCharsPerBatch?: number;
  /** Optional upper bound on number of coarse batches. */
  readonly maxBatches?: number;
}

/**
 * Partition records into balanced coarse batches (default <= 20 items and <= 7500 chars) so
 * small models classify every record cleanly with exact 1-to-1 ID preservation and bounded fan-out.
 */
export function batchRecords<T extends ContextRecord>(
  records: readonly T[],
  options: BatchOptions = {},
): T[][] {
  if (records.length === 0) return [];
  const maxItems = Math.max(1, Math.floor(options.maxItemsPerBatch ?? 20));
  const maxChars = Math.max(500, Math.floor(options.maxCharsPerBatch ?? 7_500));
  const totalChars = records.reduce((acc, r) => acc + r.id.length + r.text.length + 16, 0);
  const minBatchesByItems = Math.max(1, Math.ceil(records.length / maxItems));
  const minBatchesByChars = Math.max(1, Math.ceil(totalChars / maxChars));
  const explicitMaxBatches =
    typeof options.maxBatches === 'number' && Number.isFinite(options.maxBatches) && options.maxBatches > 0
      ? Math.max(1, Math.floor(options.maxBatches))
      : undefined;
  const targetBatches = explicitMaxBatches !== undefined
    ? Math.min(records.length, Math.max(minBatchesByChars, Math.min(explicitMaxBatches, minBatchesByItems)))
    : Math.min(records.length, Math.max(minBatchesByItems, minBatchesByChars));
  const targetItemsPerBatch = Math.max(1, Math.ceil(records.length / targetBatches));

  const batches: T[][] = [];
  let current: T[] = [];
  let currentChars = 0;
  for (const rec of records) {
    const recChars = rec.id.length + rec.text.length + 16;
    if (
      current.length > 0 &&
      (current.length >= targetItemsPerBatch || currentChars + recChars > maxChars)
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

const INSTRUCTION_FRAMING_LINE_RE =
  /^(?:the following (?:lines|rows|records|entries|items|examples) contain\b|you will be asked to\b|each (?:line|row|record|entry|item|article|review|example) (?:consists of|contains|represents|can be|is)\b|answer the following question\b|below (?:is|are) (?:a list of|\d+))/i;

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
  const stripFraming = rawLines.length >= 10;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    if (stripFraming && (i < 4 || i >= rawLines.length - 4) && INSTRUCTION_FRAMING_LINE_RE.test(line)) {
      continue;
    }
    const fields: Record<string, string> = {};
    if (filterLine && !filterLine(line, fields)) continue;
    records.push({ id: String(records.length + 1), text: line, fields });
  }
  return { format: 'lines', records };
}

export interface ContextRecordsInspection {
  readonly format: 'pipe' | 'lines';
  readonly totalRecords: number;
  readonly fieldNames: string[];
  readonly fieldTopValues: Record<string, Array<{ value: string; count: number }>>;
  readonly sampleRecords: Array<{ id: string; textPreview: string; fields?: Record<string, string> }>;
  readonly summaryText: string;
}

/**
 * Deterministically inspect a record file (or raw text) in ONE call inside `eval`, reporting
 * format, total record count, detected pipe field names, top field values, and 3 sample records
 * without shelling out to python or creating `/tmp` scratch files.
 */
export async function inspectContextRecords(
  pathOrRawText: string,
  opts: {
    readonly read?: (path: string) => Promise<unknown> | unknown;
    readonly env?: { readFile: (path: string) => Promise<unknown> | unknown };
    readonly sampleLimit?: number;
    readonly maxDistinctPerField?: number;
  } = {},
): Promise<ContextRecordsInspection> {
  const loaded = await loadAndBatchContext(pathOrRawText, opts);
  const sampleCap = Math.max(1, Math.min(10, Math.floor(opts.sampleLimit ?? 3)));
  const maxDistinct = Math.max(1, Math.min(20, Math.floor(opts.maxDistinctPerField ?? 8)));
  const fieldCounts = new Map<string, Map<string, number>>();
  for (const rec of loaded.records) {
    if (!rec.fields) continue;
    for (const [k, v] of Object.entries(rec.fields)) {
      if (k === 'Instance' || k === 'Text' || k === 'Content') continue;
      let valMap = fieldCounts.get(k);
      if (!valMap) {
        valMap = new Map<string, number>();
        fieldCounts.set(k, valMap);
      }
      valMap.set(v, (valMap.get(v) ?? 0) + 1);
    }
  }
  const fieldNames = [...fieldCounts.keys()].sort();
  const fieldTopValues: Record<string, Array<{ value: string; count: number }>> = {};
  for (const name of fieldNames) {
    const sorted = [...(fieldCounts.get(name)?.entries() ?? [])]
      .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
      .slice(0, maxDistinct)
      .map(([value, count]) => ({ value, count }));
    fieldTopValues[name] = sorted;
  }
  const sampleRecords = loaded.records.slice(0, sampleCap).map((r) => ({
    id: r.id,
    textPreview: r.text.length > 160 ? `${r.text.slice(0, 157)}...` : r.text,
    ...(r.fields && Object.keys(r.fields).length ? { fields: r.fields } : {}),
  }));
  const lines = [
    `Context inspection: format=${loaded.format}, totalRecords=${loaded.totalRecords}, recommendedBatches=${loaded.batches.length}`,
  ];
  if (fieldNames.length) {
    lines.push(`Fields: ${fieldNames.join(', ')}`);
    for (const f of fieldNames) {
      const top = (fieldTopValues[f] ?? []).slice(0, 5).map((x) => `${x.value}(${x.count})`).join(', ');
      lines.push(`  - ${f}: ${top}`);
    }
  }
  for (const s of sampleRecords) {
    lines.push(`  sample[${s.id}]: ${s.textPreview}`);
  }
  return {
    format: loaded.format,
    totalRecords: loaded.totalRecords,
    fieldNames,
    fieldTopValues,
    sampleRecords,
    summaryText: lines.join('\n'),
  };
}

/**
 * Deterministically filter parsed `ContextRecord`s by field values (exact string, case-insensitive
 * substring, RegExp, or predicate) with zero LLM calls and zero scratch files.
 */
export function filterRecordsByFields<T extends ContextRecord>(
  records: readonly T[],
  criteria: Readonly<Record<string, string | RegExp | ((value: string, record: T) => boolean)>>,
): T[] {
  const entries = Object.entries(criteria);
  if (entries.length === 0) return [...records];
  return records.filter((rec) => {
    const fields = rec.fields ?? {};
    for (const [key, matcher] of entries) {
      const rawVal = key === 'text' ? rec.text : (fields[key] ?? '');
      if (typeof matcher === 'function') {
        if (!matcher(rawVal, rec)) return false;
      } else if (matcher instanceof RegExp) {
        if (!matcher.test(rawVal)) return false;
      } else {
        if (!rawVal.toLowerCase().includes(matcher.toLowerCase())) return false;
      }
    }
    return true;
  });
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
    maxItemsPerBatch: opts.maxItemsPerBatch,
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

export type BatchClassifierFn = (
  taskInstruction: string,
  allowedLabelsJson: string,
  recordsJson: string,
) => Promise<{ results: Array<{ id: string; label: string }> }>;

export type ConsensusReconcilerFn = (
  items: readonly Array<{ id: string; content: string; pass1: string; pass2: string }>[number][],
  options: { taskSpec: string; allowedLabels?: readonly string[]; concurrency?: number },
) => Promise<{ items: Array<{ id: string; label: string }> }>;

export interface ClassifyContextRecordsOptions extends LoadAndBatchContextOptions {
  /** Bounded concurrent `classifyRecordBatch` calls (default 4). */
  readonly concurrency?: number;
  /** Optional 2-pass consensus mode reconciling flipped items via `reconcileBorderlineConsensus`. */
  readonly consensus?: boolean;
  /** Optional `reconcileBorderlineConsensus` service function from eval scope. */
  readonly reconcileConsensus?: ConsensusReconcilerFn;
  /** Optional custom batch classifier (defaults to `classifyRecordBatch.nl`). */
  readonly classifyBatch?: BatchClassifierFn;
  /** Optional env object providing `readFile` and/or `reconcileBorderlineConsensus`. */
  readonly env?: {
    readFile: (path: string) => Promise<unknown> | unknown;
    reconcileBorderlineConsensus?: ConsensusReconcilerFn;
  };
}

export interface ClassifiedContextSummary {
  readonly totalRecords: number;
  readonly counts: Record<string, number>;
  readonly ranked: Array<{ label: string; count: number }>;
  readonly labelsById: Record<string, string>;
}

function canonicalizeLabel(raw: unknown, allowedLabels: readonly string[]): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  for (const allowed of allowedLabels) {
    if (trimmed === allowed) return allowed;
  }
  const lower = trimmed.toLowerCase();
  for (const allowed of allowedLabels) {
    if (allowed.toLowerCase() === lower) return allowed;
  }
  return null;
}

function validateExactBatchMapping(
  batch: ReadonlyArray<{ readonly id: string; readonly text: string }>,
  rawOut: unknown,
  allowedLabels: readonly string[],
): Record<string, string> | null {
  const results =
    rawOut && typeof rawOut === 'object' && Array.isArray((rawOut as { results?: unknown }).results)
      ? (rawOut as { results: unknown[] }).results
      : null;
  if (!results || results.length !== batch.length) return null;
  const expectedIds = new Set(batch.map((r) => r.id));
  const mapped: Record<string, string> = {};
  for (const item of results) {
    if (!item || typeof item !== 'object') return null;
    const rec = item as { id?: unknown; label?: unknown };
    const id = String(rec.id ?? '').trim();
    if (!id || !expectedIds.has(id) || Object.prototype.hasOwnProperty.call(mapped, id)) return null;
    const label = canonicalizeLabel(rec.label, allowedLabels);
    if (!label) return null;
    mapped[id] = label;
  }
  if (Object.keys(mapped).length !== batch.length) return null;
  return mapped;
}

function extractPartialBatchMapping(
  batch: ReadonlyArray<{ readonly id: string; readonly text: string }>,
  rawOut: unknown,
  allowedLabels: readonly string[],
): { valid: Record<string, string>; missing: Array<{ readonly id: string; readonly text: string }> } {
  const results =
    rawOut && typeof rawOut === 'object' && Array.isArray((rawOut as { results?: unknown }).results)
      ? (rawOut as { results: unknown[] }).results
      : null;
  if (!results) return { valid: {}, missing: [...batch] };
  const expectedIds = new Set(batch.map((r) => r.id));
  const valid: Record<string, string> = {};
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { id?: unknown; label?: unknown };
    const id = String(rec.id ?? '').trim();
    if (!id || !expectedIds.has(id) || Object.prototype.hasOwnProperty.call(valid, id)) continue;
    const label = canonicalizeLabel(rec.label, allowedLabels);
    if (!label) continue;
    valid[id] = label;
  }
  const missing = batch.filter((r) => !Object.prototype.hasOwnProperty.call(valid, r.id));
  return { valid, missing };
}

async function classifyBatchWithHalfSplit(
  batch: ReadonlyArray<{ readonly id: string; readonly text: string }>,
  instruction: string,
  allowedLabels: readonly string[],
  allowedLabelsJson: string,
  classifier: BatchClassifierFn,
): Promise<Record<string, string>> {
  const maxAttempts = batch.length === 1 ? 2 : 1;
  let lastErr = 'batch classification failed or returned mismatched IDs';
  let salvaged: Record<string, string> = {};
  let remaining: ReadonlyArray<{ readonly id: string; readonly text: string }> = batch;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const out = await classifier(instruction, allowedLabelsJson, JSON.stringify(remaining));
      const exact = validateExactBatchMapping(remaining, out, allowedLabels);
      if (exact) return { ...salvaged, ...exact };
      // Salvage every valid ID/label returned in a partial response so we ONLY retry missing IDs
      // instead of discarding the entire batch and exploding subcalls via recursive half-splits!
      const partial = extractPartialBatchMapping(remaining, out, allowedLabels);
      const newlySalvaged = Object.keys(partial.valid).length;
      if (newlySalvaged > 0 && partial.missing.length < remaining.length) {
        salvaged = { ...salvaged, ...partial.valid };
        remaining = partial.missing;
        const retryRest = await classifyBatchWithHalfSplit(
          remaining,
          instruction,
          allowedLabels,
          allowedLabelsJson,
          classifier,
        );
        return { ...salvaged, ...retryRest };
      }
      lastErr = `ID-count or label mismatch for batch of ${remaining.length} record(s)`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  if (remaining.length <= 1) {
    throw new Error(`classifyContextRecords failed on record "${remaining[0]?.id ?? '?'}": ${lastErr}`);
  }
  const mid = Math.floor(remaining.length / 2);
  const left = remaining.slice(0, mid);
  const right = remaining.slice(mid);
  const [leftMap, rightMap] = await Promise.all([
    classifyBatchWithHalfSplit(left, instruction, allowedLabels, allowedLabelsJson, classifier),
    classifyBatchWithHalfSplit(right, instruction, allowedLabels, allowedLabelsJson, classifier),
  ]);
  return { ...salvaged, ...leftMap, ...rightMap };
}

async function runBatchesBounded(
  batches: ReadonlyArray<ReadonlyArray<{ readonly id: string; readonly text: string }>>,
  concurrency: number,
  instruction: string,
  allowedLabels: readonly string[],
  allowedLabelsJson: string,
  classifier: BatchClassifierFn,
): Promise<Record<string, string>> {
  const results: Array<Record<string, string>> = new Array(batches.length);
  const workerCount = Math.min(concurrency, batches.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      for (let step = 0; step < batches.length; step++) {
        const idx = cursor++;
        if (idx >= batches.length) break;
        results[idx] = await classifyBatchWithHalfSplit(
          batches[idx]!,
          instruction,
          allowedLabels,
          allowedLabelsJson,
          classifier,
        );
      }
    }),
  );
  const merged: Record<string, string> = {};
  for (const part of results) {
    for (const [id, label] of Object.entries(part)) {
      merged[id] = label;
    }
  }
  return merged;
}

/**
 * One-call resilient record classification pipeline: loads & coarse-batches records, runs
 * `classifyRecordBatch` with bounded concurrency (default 4), automatically binary half-splits
 * any failed or ID-count-mismatched batch, asserts 1-to-1 ID completeness, optionally reconciles
 * 2-pass flips via `reconcileBorderlineConsensus`, and returns `{ totalRecords, counts, ranked, labelsById }`.
 */
export async function classifyContextRecords(
  pathOrText: string,
  instruction: string,
  labels: readonly string[],
  opts: ClassifyContextRecordsOptions = {},
): Promise<ClassifiedContextSummary> {
  const cleanLabels = labels.map((l) => String(l ?? '').trim()).filter(Boolean);
  if (cleanLabels.length === 0) {
    throw new Error('classifyContextRecords requires a non-empty array of allowed labels.');
  }
  const loaded = await loadAndBatchContext(pathOrText, opts);
  if (loaded.totalRecords === 0) {
    return { totalRecords: 0, counts: {}, ranked: [], labelsById: {} };
  }
  const concurrency = Math.max(1, Math.min(8, Math.floor(opts.concurrency ?? 4)));
  const allowedLabelsJson = JSON.stringify(cleanLabels);
  const classifier: BatchClassifierFn = opts.classifyBatch ?? classifyRecordBatch;

  const pass1Map = await runBatchesBounded(
    loaded.batches,
    concurrency,
    instruction,
    cleanLabels,
    allowedLabelsJson,
    classifier,
  );

  for (const rec of loaded.records) {
    if (!Object.prototype.hasOwnProperty.call(pass1Map, rec.id)) {
      throw new Error(`classifyContextRecords completeness assertion failed: missing record ID "${rec.id}".`);
    }
  }

  let finalLabelsById: Record<string, string> = { ...pass1Map };

  if (opts.consensus) {
    const reversedCompact = [...loaded.records].reverse().map(({ id, text }) => ({ id, text }));
    const pass2Batches = batchRecords(reversedCompact, {
      maxItemsPerBatch: opts.maxItemsPerBatch,
      maxBatches: opts.maxBatches,
      maxCharsPerBatch: opts.maxCharsPerBatch,
    });
    const pass2Map = await runBatchesBounded(
      pass2Batches,
      concurrency,
      instruction,
      cleanLabels,
      allowedLabelsJson,
      classifier,
    );
    const consensusItems = loaded.records.map((rec) => ({
      id: rec.id,
      content: rec.text,
      pass1: pass1Map[rec.id]!,
      pass2: pass2Map[rec.id] ?? pass1Map[rec.id]!,
    }));
    const reconciler = opts.reconcileConsensus ?? opts.env?.reconcileBorderlineConsensus;
    if (reconciler) {
      const reconciled = await reconciler(consensusItems, {
        taskSpec: instruction,
        allowedLabels: cleanLabels,
        concurrency,
      });
      const nextMap: Record<string, string> = { ...pass1Map };
      for (const item of reconciled.items) {
        const canonical = canonicalizeLabel(item.label, cleanLabels);
        if (canonical) nextMap[item.id] = canonical;
      }
      finalLabelsById = nextMap;
    } else {
      const flipped = consensusItems.filter((item) => item.pass1 !== item.pass2);
      if (flipped.length > 0) {
        const tieBatches = flipped.map((item) => [{ id: item.id, text: item.content }]);
        const tieMap = await runBatchesBounded(
          tieBatches,
          concurrency,
          instruction,
          cleanLabels,
          allowedLabelsJson,
          classifier,
        );
        finalLabelsById = { ...pass1Map, ...tieMap };
      }
    }
  }

  const orderedLabels: string[] = [];
  for (const rec of loaded.records) {
    const lbl = finalLabelsById[rec.id];
    if (!lbl) {
      throw new Error(`classifyContextRecords completeness assertion failed: missing final label for "${rec.id}".`);
    }
    orderedLabels.push(lbl);
  }
  const counts = tallyCounts(orderedLabels);
  const ranked = rankCounts(counts);
  return {
    totalRecords: loaded.totalRecords,
    counts,
    ranked,
    labelsById: finalLabelsById,
  };
}
