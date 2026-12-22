/**
 * Crisp helpers for coarse-batching long-context records and deterministic tallying.
 */

export interface ContextRecord {
  readonly id: string;
  readonly text: string;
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
