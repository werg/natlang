/**
 * Crisp dataset I/O and zero-leakage invariant verifier for Entity Matching benchmarks.
 *
 * Reads cached official datasets from `/mnt/external/benchmarks/entity-matching/` (never from git):
 * - `abt-buy` (DeepMatcher Textual CSV)
 * - `amazon-google` (DeepMatcher Structured CSV)
 * - `wdc-hard` (WDC Products 2022 80% corner-case gzipped JSONL)
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { DatasetName, LabeledPair, LoadedDataset, ProductRecord, WdcTestVariant } from './types.js';

export const DEFAULT_BENCHMARK_DATA_DIR = '/mnt/external/benchmarks/entity-matching';

/** Parse RFC-4180 CSV text (supporting quoted fields, escaped quotes, and embedded newlines). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) return [];
  const header = rows[0]!.map(col => col.replace(/^\uFEFF/, '').trim());
  const records: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const values = rows[r]!;
    if (values.length === 1 && values[0] === '') continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < header.length; c++) {
      obj[header[c]!] = values[c] ?? '';
    }
    records.push(obj);
  }
  return records;
}

function cleanOptional(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const str = String(value).trim();
  if (!str || str.toLowerCase() === 'none' || str.toLowerCase() === 'null' || str.toLowerCase() === 'nan') {
    return undefined;
  }
  return str;
}

function toProductRecord(row: Record<string, string>): ProductRecord {
  const id = String(row.id ?? '').trim();
  const name = (row.name ?? row.title ?? '').trim();
  const description = cleanOptional(row.description);
  const brand = cleanOptional(row.brand ?? row.manufacturer);
  const price = cleanOptional(row.price);
  const currency = cleanOptional(row.priceCurrency ?? row.currency);
  return {
    id,
    name,
    ...(description ? { description } : {}),
    ...(brand ? { brand } : {}),
    ...(price ? { price } : {}),
    ...(currency ? { currency } : {}),
  };
}

function loadDeepMatcherSplit(
  splitPath: string,
  tableA: ReadonlyMap<string, ProductRecord>,
  tableB: ReadonlyMap<string, ProductRecord>,
): LabeledPair[] {
  const rows = parseCsv(readFileSync(splitPath, 'utf8'));
  const pairs: LabeledPair[] = [];
  for (const row of rows) {
    const leftId = (row.ltable_id ?? '').trim();
    const rightId = (row.rtable_id ?? '').trim();
    const left = tableA.get(leftId);
    const right = tableB.get(rightId);
    if (!left || !right) {
      throw new Error(`dataset-integrity-error: missing table row for pair (${leftId}, ${rightId}) in ${splitPath}`);
    }
    const label: 0 | 1 = (row.label ?? '').trim() === '1' ? 1 : 0;
    pairs.push({ pairId: `${leftId}#${rightId}`, leftId, rightId, left, right, label });
  }
  return pairs;
}

function loadWdcJsonlGz(gzPath: string): LabeledPair[] {
  const text = gunzipSync(readFileSync(gzPath)).toString('utf8');
  const pairs: LabeledPair[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const obj = JSON.parse(line) as Record<string, unknown>;
    const leftId = String(obj.id_left ?? '').trim();
    const rightId = String(obj.id_right ?? '').trim();
    const leftDesc = cleanOptional(obj.description_left);
    const leftBrand = cleanOptional(obj.brand_left);
    const leftPrice = cleanOptional(obj.price_left);
    const leftCurrency = cleanOptional(obj.priceCurrency_left);
    const rightDesc = cleanOptional(obj.description_right);
    const rightBrand = cleanOptional(obj.brand_right);
    const rightPrice = cleanOptional(obj.price_right);
    const rightCurrency = cleanOptional(obj.priceCurrency_right);

    const left: ProductRecord = {
      id: leftId,
      name: String(obj.title_left ?? '').trim(),
      ...(leftDesc ? { description: leftDesc } : {}),
      ...(leftBrand ? { brand: leftBrand } : {}),
      ...(leftPrice ? { price: leftPrice } : {}),
      ...(leftCurrency ? { currency: leftCurrency } : {}),
    };
    const right: ProductRecord = {
      id: rightId,
      name: String(obj.title_right ?? '').trim(),
      ...(rightDesc ? { description: rightDesc } : {}),
      ...(rightBrand ? { brand: rightBrand } : {}),
      ...(rightPrice ? { price: rightPrice } : {}),
      ...(rightCurrency ? { currency: rightCurrency } : {}),
    };
    const label: 0 | 1 = Number(obj.label ?? 0) === 1 ? 1 : 0;
    const pairId = cleanOptional(obj.pair_id) ?? `${leftId}#${rightId}`;
    const isHardNegative = obj.is_hard_negative === true || obj.is_hard_negative === 'True';
    pairs.push({ pairId, leftId, rightId, left, right, label, isHardNegative });
  }
  return pairs;
}

/** Load one of the cached official datasets (`abt-buy`, `amazon-google`, `wdc-hard`). */
export function loadDataset(
  name: DatasetName,
  options: { dataDir?: string; wdcVariant?: WdcTestVariant } = {},
): LoadedDataset {
  const dataDir = resolve(options.dataDir ?? process.env.NATLANG_BENCHMARK_DATA_DIR ?? DEFAULT_BENCHMARK_DATA_DIR);
  const manifestPath = join(dataDir, 'manifest.json');
  let manifestSha256: string | null = null;
  let sourceUrl: string | null = null;
  let archiveSha256: string | null = null;

  if (existsSync(manifestPath)) {
    const manifestRaw = readFileSync(manifestPath, 'utf8');
    manifestSha256 = createHash('sha256').update(manifestRaw).digest('hex');
    const parsed = JSON.parse(manifestRaw) as {
      datasets?: Record<string, { source_url?: string; archive?: { sha256?: string } }>;
    };
    const entry = parsed.datasets?.[name];
    sourceUrl = entry?.source_url ?? null;
    archiveSha256 = entry?.archive?.sha256 ?? null;
  }

  if (name === 'abt-buy' || name === 'amazon-google') {
    const base = name === 'abt-buy' ? join(dataDir, 'abt-buy', 'exp_data') : join(dataDir, 'amazon-google');
    const tableARows = parseCsv(readFileSync(join(base, 'tableA.csv'), 'utf8'));
    const tableBRows = parseCsv(readFileSync(join(base, 'tableB.csv'), 'utf8'));
    const tableA = new Map<string, ProductRecord>();
    const tableB = new Map<string, ProductRecord>();
    for (const row of tableARows) {
      const rec = toProductRecord(row);
      tableA.set(rec.id, rec);
    }
    for (const row of tableBRows) {
      const rec = toProductRecord(row);
      tableB.set(rec.id, rec);
    }
    return {
      name,
      dataDir,
      manifestSha256,
      sourceUrl,
      archiveSha256,
      tableA,
      tableB,
      train: loadDeepMatcherSplit(join(base, 'train.csv'), tableA, tableB),
      valid: loadDeepMatcherSplit(join(base, 'valid.csv'), tableA, tableB),
      test: loadDeepMatcherSplit(join(base, 'test.csv'), tableA, tableB),
    };
  }

  if (name === 'wdc-hard') {
    const wdcVariant: WdcTestVariant = options.wdcVariant ?? '100un';
    const base = join(dataDir, 'wdc-hard');
    return {
      name,
      dataDir,
      manifestSha256,
      sourceUrl,
      archiveSha256,
      wdcVariant,
      train: loadWdcJsonlGz(join(base, 'wdcproducts80cc20rnd000un_train_small.json.gz')),
      valid: loadWdcJsonlGz(join(base, 'wdcproducts80cc20rnd000un_valid_small.json.gz')),
      test: loadWdcJsonlGz(join(base, `wdcproducts80cc20rnd${wdcVariant}_gs.json.gz`)),
    };
  }

  throw new Error(`Unsupported entity-matching dataset: ${String(name)}`);
}

/** Deterministic Mulberry32 PRNG for reproducible split sampling. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Deterministically subsample up to `maxPairs` pairs while preserving the split's positive/negative class ratio
 * (so fast smoke tests still include both matches and non-matches).
 */
export function selectEvaluationPairs(pairs: readonly LabeledPair[], maxPairs: number | null, seed: number): LabeledPair[] {
  if (maxPairs === null || maxPairs >= pairs.length) return [...pairs];
  if (maxPairs <= 0) return [];
  const positives = seededShuffle(pairs.filter(p => p.label === 1), seed + 17);
  const negatives = seededShuffle(pairs.filter(p => p.label === 0), seed + 31);
  const posRatio = pairs.length > 0 ? positives.length / pairs.length : 0;
  const targetPos = Math.min(positives.length, Math.max(positives.length > 0 ? 1 : 0, Math.round(maxPairs * posRatio)));
  const targetNeg = Math.min(negatives.length, maxPairs - targetPos);
  const chosen = [...positives.slice(0, targetPos), ...negatives.slice(0, targetNeg)];
  // Fill any remainder if one class was smaller than its quota.
  if (chosen.length < maxPairs) {
    const extraPos = positives.slice(targetPos);
    const extraNeg = negatives.slice(targetNeg);
    for (const p of [...extraPos, ...extraNeg]) {
      if (chosen.length >= maxPairs) break;
      chosen.push(p);
    }
  }
  return seededShuffle(chosen, seed + 53);
}

/** Canonical unordered pair ID key (`min#max`) so swapped pairs are caught by leakage checks. */
export function unorderedIdKey(leftId: string, rightId: string): string {
  return leftId <= rightId ? `${leftId}#${rightId}` : `${rightId}#${leftId}`;
}

/** Canonical unordered normalized content signature (`min_name||max_name`) to detect ID-aliased duplicates. */
export function unorderedContentSignature(left: ProductRecord, right: ProductRecord): string {
  const norm = (r: ProductRecord) =>
    `${r.name} ${r.description ?? ''} ${r.brand ?? ''} ${r.price ?? ''}`.toLowerCase().replace(/\s+/g, ' ').trim();
  const a = norm(left);
  const b = norm(right);
  return a <= b ? `${a}|||${b}` : `${b}|||${a}`;
}

/**
 * Strict zero-leakage invariant verifier.
 * Throws `train-test-leakage` if any pair in `adaptationPairs` overlaps with `evaluationPairs` by ID
 * (ordered `(tableA, tableB)` for bipartite tables, unordered `{left, right}` for symmetric corpora)
 * or by identical normalized product content pair.
 */
export function assertZeroLeakage(
  adaptationPairs: readonly LabeledPair[],
  evaluationPairs: readonly LabeledPair[],
  options: { checkContentOverlap?: boolean; unorderedIds?: boolean; sameNamespace?: boolean } = {},
): { checkedAdaptation: number; checkedEvaluation: number } {
  const unorderedIds = options.unorderedIds ?? false;
  const sameNamespace = options.sameNamespace !== false;
  const checkContent = options.checkContentOverlap !== false;
  const idKeyOf = (l: string, r: string) => (unorderedIds ? unorderedIdKey(l, r) : `${l}#${r}`);

  const evalIdKeys = new Set<string>();
  const evalContentKeys = new Set<string>();
  for (const pair of evaluationPairs) {
    if (sameNamespace) evalIdKeys.add(idKeyOf(pair.leftId, pair.rightId));
    if (checkContent) evalContentKeys.add(unorderedContentSignature(pair.left, pair.right));
  }

  for (const trainPair of adaptationPairs) {
    if (sameNamespace) {
      const idKey = idKeyOf(trainPair.leftId, trainPair.rightId);
      if (evalIdKeys.has(idKey)) {
        throw new Error(
          `train-test-leakage: adaptation pair (${trainPair.leftId}, ${trainPair.rightId}) appears in evaluation split.`,
        );
      }
    }
    if (checkContent) {
      const contentKey = unorderedContentSignature(trainPair.left, trainPair.right);
      if (evalContentKeys.has(contentKey)) {
        throw new Error(
          `train-test-leakage: adaptation pair content (${trainPair.left.name} <-> ${trainPair.right.name}) duplicates an evaluation pair.`,
        );
      }
    }
  }

  return {
    checkedAdaptation: adaptationPairs.length,
    checkedEvaluation: evaluationPairs.length,
  };
}

/**
 * Remove any upstream-duplicate or aliased-content pairs from an adaptation pool before selecting
 * corrections, guaranteeing zero train/test overlap even on public corpora with aliased catalog rows.
 */
export function filterLeakageFreeAdaptationPool(
  adaptationPairs: readonly LabeledPair[],
  evaluationPairs: readonly LabeledPair[],
  options: { checkContentOverlap?: boolean; unorderedIds?: boolean; sameNamespace?: boolean } = {},
): { cleanPairs: LabeledPair[]; excludedCount: number } {
  const unorderedIds = options.unorderedIds ?? false;
  const sameNamespace = options.sameNamespace !== false;
  const checkContent = options.checkContentOverlap !== false;
  const idKeyOf = (l: string, r: string) => (unorderedIds ? unorderedIdKey(l, r) : `${l}#${r}`);

  const evalIdKeys = new Set<string>();
  const evalContentKeys = new Set<string>();
  for (const pair of evaluationPairs) {
    if (sameNamespace) evalIdKeys.add(idKeyOf(pair.leftId, pair.rightId));
    if (checkContent) evalContentKeys.add(unorderedContentSignature(pair.left, pair.right));
  }

  const cleanPairs: LabeledPair[] = [];
  let excludedCount = 0;
  for (const trainPair of adaptationPairs) {
    const idHit = sameNamespace && evalIdKeys.has(idKeyOf(trainPair.leftId, trainPair.rightId));
    const contentHit = checkContent && evalContentKeys.has(unorderedContentSignature(trainPair.left, trainPair.right));
    if (idHit || contentHit) {
      excludedCount += 1;
      continue;
    }
    cleanPairs.push(trainPair);
  }
  return { cleanPairs, excludedCount };
}
