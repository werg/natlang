/**
 * Crisp exact blocking for product entity matching (zero model calls).
 *
 * Provides two deterministic mechanisms:
 * 1. `productPairBlock(left, right)`: fast pair-level pre-filter used on candidate splits and inside `semanticMatch`.
 * 2. `blockTables(tableA, tableB, options)`: full-table IDF-weighted inverted-index blocker over `tableA x tableB`
 *    to measure Cartesian reduction ratio and table-level blocking recall.
 */
import type { BlockingStats, LabeledPair, ProductRecord } from './types.js';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'new', 'black', 'white', 'silver', 'gray', 'grey', 'blue', 'red',
  'digital', 'pro', 'plus', 'edition', 'pack', 'set', 'kit', 'software', 'mac', 'win', 'windows',
  'dvd', 'rom', 'cd', 'gb', 'mb', 'tb', 'inch', 'in', 'of', 'to', 'by', 'on', 'at', 'or', 'an', 'is', 'it', 'as',
  'series', 'model', 'system', 'home', 'standard', 'deluxe', 'version', 'v1', 'v2', 'usb',
]);

/** Extract normalized distinctive alphanumeric tokens (length >= 2, excluding generic stop words). */
export function normalizeTokens(text: string | undefined): string[] {
  if (!text) return [];
  const matches = text.toLowerCase().match(/[a-z0-9]+/g);
  if (!matches) return [];
  const out: string[] = [];
  for (const tok of matches) {
    if (tok.length >= 2 && !STOP_WORDS.has(tok)) out.push(tok);
  }
  return out;
}

/** Extract high-precision alphanumeric model/SKU codes (length >= 3 containing both letters and digits). */
export function extractSkuTokens(text: string | undefined): string[] {
  if (!text) return [];
  const matches = text.toLowerCase().match(/[a-z0-9]+/g);
  if (!matches) return [];
  const out: string[] = [];
  for (const tok of matches) {
    if (tok.length >= 3 && /[a-z]/.test(tok) && /\d/.test(tok)) out.push(tok);
  }
  return out;
}

/** Extract character 3-grams from normalized alphanumeric string. */
export function charTrigrams(text: string | undefined): Set<string> {
  const clean = (text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= clean.length; i++) {
    grams.add(clean.slice(i, i + 3));
  }
  return grams;
}

/** Jaccard similarity between two sets. */
export function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) {
    if (large.has(item)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function hasIntersection(a: readonly string[], b: ReadonlySet<string>): boolean {
  for (const item of a) {
    if (b.has(item)) return true;
  }
  return false;
}

function intersectionCount(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let count = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) {
    if (large.has(item)) count++;
  }
  return count;
}

export type PairBlockOptions = {
  /** Minimum character 3-gram Jaccard on normalized product names when token overlap fails (default 0.15). */
  minTrigramJaccard?: number;
  /** Minimum shared distinctive tokens in descriptions when title+brand overlap fails (default 2). */
  minDescriptionOverlap?: number;
};

/**
 * Exact deterministic pre-filter for a single product pair.
 * Returns `true` when the pair is plausible enough to send to `same_entity.nl`, and `false` to reject with 0 calls.
 */
export function productPairBlock(
  left: ProductRecord,
  right: ProductRecord,
  options: PairBlockOptions = {},
): boolean {
  const minTrigramJaccard = options.minTrigramJaccard ?? 0.15;
  const minDescriptionOverlap = options.minDescriptionOverlap ?? 2;

  // 1. Shared alphanumeric SKU / model number across name + description.
  const leftSkus = extractSkuTokens(`${left.name} ${left.description ?? ''}`);
  const rightSkus = new Set(extractSkuTokens(`${right.name} ${right.description ?? ''}`));
  if (hasIntersection(leftSkus, rightSkus)) return true;

  // 2. Shared distinctive token across product name + brand/manufacturer.
  const leftTitleBrand = normalizeTokens(`${left.name} ${left.brand ?? ''}`);
  const rightTitleBrand = new Set(normalizeTokens(`${right.name} ${right.brand ?? ''}`));
  if (hasIntersection(leftTitleBrand, rightTitleBrand)) return true;

  // 3. Shared distinctive tokens in product descriptions (>= minDescriptionOverlap).
  if (left.description && right.description) {
    const leftDesc = new Set(normalizeTokens(left.description));
    const rightDesc = new Set(normalizeTokens(right.description));
    if (intersectionCount(leftDesc, rightDesc) >= minDescriptionOverlap) return true;
  }

  // 4. Character 3-gram Jaccard fallback on normalized product names (catches spacing/hyphen/abbreviation variants).
  const leftGrams = charTrigrams(left.name);
  const rightGrams = charTrigrams(right.name);
  return jaccardSimilarity(leftGrams, rightGrams) >= minTrigramJaccard;
}

export type TableBlockOptions = {
  /** Maximum fraction of tableB rows a token may appear in to be indexed (default 0.05). */
  maxDfFraction?: number;
  /** Maximum top-scoring tableB candidates retained per tableA record (default 40). */
  topK?: number;
};

export type TableBlockResult = {
  candidates: Set<string>;
  cartesianPairs: number;
  candidatePairs: number;
  reductionRatio: number;
};

/** Canonical ordered key `leftId#rightId` for table-level candidate sets. */
export function orderedPairKey(leftId: string, rightId: string): string {
  return `${leftId}#${rightId}`;
}

/**
 * Full-table inverted-index blocker over `tableA x tableB` (crisp, zero LLM calls).
 * Indexes distinctive name/brand tokens (capped by document frequency) and SKU codes from `tableB`,
 * then ranks top-K candidates per `tableA` record using IDF-weighted token + SKU overlap.
 */
export function blockTables(
  tableA: ReadonlyMap<string, ProductRecord>,
  tableB: ReadonlyMap<string, ProductRecord>,
  options: TableBlockOptions = {},
): TableBlockResult {
  const maxDfFraction = options.maxDfFraction ?? 0.05;
  const topK = options.topK ?? 40;

  const df = new Map<string, number>();
  const bTokens = new Map<string, Set<string>>();
  const bSkus = new Map<string, Set<string>>();

  for (const [bid, rec] of tableB) {
    const toks = new Set(normalizeTokens(`${rec.name} ${rec.brand ?? ''}`));
    const skus = new Set(extractSkuTokens(`${rec.name} ${rec.description ?? ''}`));
    bTokens.set(bid, toks);
    bSkus.set(bid, skus);
    for (const tok of toks) {
      df.set(tok, (df.get(tok) ?? 0) + 1);
    }
  }

  const maxDf = Math.max(5, Math.floor(tableB.size * maxDfFraction));
  const invTokens = new Map<string, string[]>();
  const invSkus = new Map<string, string[]>();

  for (const [bid, toks] of bTokens) {
    for (const tok of toks) {
      if ((df.get(tok) ?? 0) <= maxDf) {
        let list = invTokens.get(tok);
        if (!list) {
          list = [];
          invTokens.set(tok, list);
        }
        list.push(bid);
      }
    }
    const skus = bSkus.get(bid)!;
    for (const sku of skus) {
      let list = invSkus.get(sku);
      if (!list) {
        list = [];
        invSkus.set(sku, list);
      }
      list.push(bid);
    }
  }

  const candidates = new Set<string>();
  for (const [aid, rec] of tableA) {
    const atoks = new Set(normalizeTokens(`${rec.name} ${rec.brand ?? ''}`));
    const askus = new Set(extractSkuTokens(`${rec.name} ${rec.description ?? ''}`));
    const scores = new Map<string, number>();

    for (const sku of askus) {
      const postings = invSkus.get(sku);
      if (!postings) continue;
      for (const bid of postings) {
        scores.set(bid, (scores.get(bid) ?? 0) + 5.0);
      }
    }
    for (const tok of atoks) {
      const postings = invTokens.get(tok);
      if (!postings) continue;
      const idf = 1.0 / (1.0 + (df.get(tok) ?? 0));
      for (const bid of postings) {
        scores.set(bid, (scores.get(bid) ?? 0) + idf);
      }
    }

    const ranked = [...scores.entries()]
      .sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .slice(0, topK);

    for (const [bid] of ranked) {
      candidates.add(orderedPairKey(aid, bid));
    }
  }

  const cartesianPairs = tableA.size * tableB.size;
  const candidatePairs = candidates.size;
  const reductionRatio = cartesianPairs > 0 ? 1 - candidatePairs / cartesianPairs : 0;
  return { candidates, cartesianPairs, candidatePairs, reductionRatio };
}

/** Measure split-level and optional full-table blocking recall on a labeled split. */
export function evaluateBlocking(
  pairs: readonly LabeledPair[],
  options: {
    enabled: boolean;
    pairOptions?: PairBlockOptions;
    tableA?: ReadonlyMap<string, ProductRecord>;
    tableB?: ReadonlyMap<string, ProductRecord>;
    tableOptions?: TableBlockOptions;
  },
): { passedFlags: boolean[]; stats: BlockingStats } {
  const passedFlags = pairs.map(pair =>
    options.enabled ? productPairBlock(pair.left, pair.right, options.pairOptions) : true,
  );
  let passedPairs = 0;
  let splitPositivesTotal = 0;
  let splitPositivesPassed = 0;

  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i]!;
    const passed = passedFlags[i]!;
    if (passed) passedPairs++;
    if (pair.label === 1) {
      splitPositivesTotal++;
      if (passed) splitPositivesPassed++;
    }
  }

  const blockedPairs = pairs.length - passedPairs;
  const stats: BlockingStats = {
    enabled: options.enabled,
    splitPairs: pairs.length,
    passedPairs,
    blockedPairs,
    splitReductionRatio: pairs.length > 0 ? blockedPairs / pairs.length : 0,
    splitPositiveRecall: splitPositivesTotal > 0 ? splitPositivesPassed / splitPositivesTotal : 1,
    splitPositivesTotal,
    splitPositivesPassed,
  };

  if (options.tableA && options.tableB && options.tableA.size > 0 && options.tableB.size > 0) {
    const tableRes = blockTables(options.tableA, options.tableB, options.tableOptions);
    let tablePosHits = 0;
    for (const pair of pairs) {
      if (pair.label === 1 && tableRes.candidates.has(orderedPairKey(pair.leftId, pair.rightId))) {
        tablePosHits++;
      }
    }
    stats.tableCartesianPairs = tableRes.cartesianPairs;
    stats.tableCandidatePairs = tableRes.candidatePairs;
    stats.tableReductionRatio = tableRes.reductionRatio;
    stats.tableBlockingRecall = splitPositivesTotal > 0 ? tablePosHits / splitPositivesTotal : 1;
  }

  return { passedFlags, stats };
}
