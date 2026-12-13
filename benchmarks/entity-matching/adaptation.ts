/**
 * Crisp runtime adaptation memory & NatLang adaptation artifact helper.
 *
 * Strictly ingests labeled training corrections from the official `train` split ONLY (never `valid` or `test`).
 * Provides:
 * - Deterministic training correction stream prefix selection (`selectTrainingCorrections`)
 * - Lexical + SKU similarity retrieval (`CorrectionMemory.retrieve`) returning balanced positive/negative `ReferencePair[]`
 * - Automatic extraction of concise `domainNotes` from observed training hard negatives & matches
 * - Optional `@natlang/node/adaptation` artifact loading/binding helper
 */
import { extractSkuTokens, normalizeTokens } from './blocking.js';
import { seededShuffle } from './datasets.js';
import type { LabeledPair, ProductRecord, ReferencePair } from './types.js';

type IndexedCorrection = {
  pair: LabeledPair;
  tokens: Set<string>;
  skus: Set<string>;
  note: string;
};

function compactProduct(rec: ProductRecord): ProductRecord {
  return {
    id: rec.id,
    name: rec.name.slice(0, 140),
    ...(rec.brand ? { brand: rec.brand } : {}),
    ...(rec.price ? { price: rec.price } : {}),
    ...(rec.currency ? { currency: rec.currency } : {}),
  };
}

/** Synthesize a factual one-line crisp distinction note for a labeled training correction. */
function describeCorrection(pair: LabeledPair): string {
  const lSkus = new Set(extractSkuTokens(`${pair.left.name} ${pair.left.description ?? ''}`));
  const rSkus = new Set(extractSkuTokens(`${pair.right.name} ${pair.right.description ?? ''}`));
  const sharedSkus = [...lSkus].filter(s => rSkus.has(s));
  const diffSkusLeft = [...lSkus].filter(s => !rSkus.has(s));
  const diffSkusRight = [...rSkus].filter(s => !lSkus.has(s));

  if (pair.label === 1) {
    if (sharedSkus.length > 0) {
      return `Match: shared model/SKU identifier (${sharedSkus.slice(0, 2).join(', ')}).`;
    }
    return 'Match: same underlying product despite retailer wording or formatting differences.';
  }

  if (diffSkusLeft.length > 0 && diffSkusRight.length > 0) {
    return `Non-match: distinct model/SKU codes (${diffSkusLeft[0]} vs ${diffSkusRight[0]}).`;
  }
  const lb = pair.left.brand?.toLowerCase().trim();
  const rb = pair.right.brand?.toLowerCase().trim();
  if (lb && rb && lb !== rb) {
    return `Non-match: different brands (${pair.left.brand} vs ${pair.right.brand}).`;
  }
  const lNums = new Set((pair.left.name.match(/\b\d+(?:\.\d+)?(?:gb|mb|tb|oz|ml|mm|cm|in|inch|pack|pk|ct|w|v)?\b/gi) ?? []).map(s => s.toLowerCase()));
  const rNums = new Set((pair.right.name.match(/\b\d+(?:\.\d+)?(?:gb|mb|tb|oz|ml|mm|cm|in|inch|pack|pk|ct|w|v)?\b/gi) ?? []).map(s => s.toLowerCase()));
  const lOnly = [...lNums].filter(n => !rNums.has(n));
  const rOnly = [...rNums].filter(n => !lNums.has(n));
  if (lOnly.length > 0 && rOnly.length > 0) {
    return `Non-match: differing numeric spec/size/edition (${lOnly[0]} vs ${rOnly[0]}).`;
  }
  return 'Non-match: related category or shared words, but distinct product variant or item.';
}

/**
 * Select a deterministic stream prefix of `count` labeled corrections from the official training split.
 * Preserves a meaningful mix of positives and hard negatives (at least ~25% positives when available,
 * up to the dataset's available positives) using a fixed deterministic seed.
 */
export function selectTrainingCorrections(
  trainSplit: readonly LabeledPair[],
  count: number,
  seed: number,
): LabeledPair[] {
  if (count <= 0) return [];
  const positives = seededShuffle(trainSplit.filter(p => p.label === 1), seed + 101);
  // Prioritize labeled hard negatives first if present, then remaining negatives, both deterministically shuffled.
  const hardNegs = seededShuffle(trainSplit.filter(p => p.label === 0 && p.isHardNegative), seed + 211);
  const regularNegs = seededShuffle(trainSplit.filter(p => p.label === 0 && !p.isHardNegative), seed + 307);
  const negatives = [...hardNegs, ...regularNegs];

  // Build one deterministic interleaved stream so prefix(20) ⊂ prefix(50) ⊂ prefix(100) ⊂ prefix(200)!
  // Stream ratio: 1 positive followed by 2 negatives (or fallback to whichever pool remains).
  const stream: LabeledPair[] = [];
  let pi = 0;
  let ni = 0;
  while (stream.length < count && (pi < positives.length || ni < negatives.length)) {
    if (pi < positives.length) stream.push(positives[pi++]!);
    if (stream.length < count && ni < negatives.length) stream.push(negatives[ni++]!);
    if (stream.length < count && ni < negatives.length) stream.push(negatives[ni++]!);
  }
  return stream.slice(0, count);
}

/**
 * Crisp lexical + SKU retrieval KB over labeled training corrections.
 * Used at inference time to ground `same_entity.nl` with the closest in-domain reference pairs and domain notes.
 */
export class CorrectionMemory {
  private readonly entries: IndexedCorrection[] = [];
  private readonly df = new Map<string, number>();

  constructor(corrections: readonly LabeledPair[] = []) {
    for (const pair of corrections) this.add(pair);
  }

  get size(): number {
    return this.entries.length;
  }

  get positiveCount(): number {
    return this.entries.filter(e => e.pair.label === 1).length;
  }

  get negativeCount(): number {
    return this.entries.filter(e => e.pair.label === 0).length;
  }

  add(pair: LabeledPair): void {
    const tokens = new Set([
      ...normalizeTokens(`${pair.left.name} ${pair.left.brand ?? ''}`),
      ...normalizeTokens(`${pair.right.name} ${pair.right.brand ?? ''}`),
    ]);
    const skus = new Set([
      ...extractSkuTokens(`${pair.left.name} ${pair.left.description ?? ''}`),
      ...extractSkuTokens(`${pair.right.name} ${pair.right.description ?? ''}`),
    ]);
    for (const tok of tokens) {
      this.df.set(tok, (this.df.get(tok) ?? 0) + 1);
    }
    this.entries.push({ pair, tokens, skus, note: describeCorrection(pair) });
  }

  /**
   * Retrieve up to `topK` most similar reference pairs whose similarity meets `minSimilarity`,
   * balancing positive matches and non-matches (at most `ceil(topK / 2)` from each class when
   * both classes have relevant matches) without forcing unrelated pairs into the prompt.
   */
  retrieve(left: ProductRecord, right: ProductRecord, topK = 4, minSimilarity = 0.12): ReferencePair[] {
    if (this.entries.length === 0 || topK <= 0) return [];
    const queryTokens = new Set([
      ...normalizeTokens(`${left.name} ${left.brand ?? ''}`),
      ...normalizeTokens(`${right.name} ${right.brand ?? ''}`),
    ]);
    const querySkus = new Set([
      ...extractSkuTokens(`${left.name} ${left.description ?? ''}`),
      ...extractSkuTokens(`${right.name} ${right.description ?? ''}`),
    ]);

    const scored = this.entries
      .map((entry, idx) => {
        let score = 0;
        for (const sku of querySkus) {
          if (entry.skus.has(sku)) score += 6.0;
        }
        for (const tok of queryTokens) {
          if (entry.tokens.has(tok)) {
            score += 1.0 / Math.log2(2 + (this.df.get(tok) ?? 1));
          }
        }
        const denom = Math.sqrt(Math.max(1, queryTokens.size) * Math.max(1, entry.tokens.size));
        return { entry, score: score / denom, idx };
      })
      .filter(item => item.score >= minSimilarity);

    if (scored.length === 0) return [];
    scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));

    const maxPerClass = Math.ceil(topK / 2);
    const chosen: IndexedCorrection[] = [];
    let posChosen = 0;
    let negChosen = 0;

    for (const item of scored) {
      if (chosen.length >= topK) break;
      const isPos = item.entry.pair.label === 1;
      if (isPos && posChosen >= maxPerClass) continue;
      if (!isPos && negChosen >= maxPerClass) continue;
      chosen.push(item.entry);
      if (isPos) posChosen++;
      else negChosen++;
    }

    // Backfill if one class had fewer than maxPerClass entries.
    if (chosen.length < topK) {
      const chosenSet = new Set(chosen);
      for (const item of scored) {
        if (chosen.length >= topK) break;
        if (!chosenSet.has(item.entry)) {
          chosen.push(item.entry);
          chosenSet.add(item.entry);
        }
      }
    }

    return chosen.map(entry => ({
      left: compactProduct(entry.pair.left),
      right: compactProduct(entry.pair.right),
      sameProduct: entry.pair.label === 1,
      note: entry.note,
    }));
  }

  /** Summarize recurring domain patterns observed across ingested training corrections. */
  domainNotes(): string[] {
    if (this.entries.length === 0) return [];
    let skuConflictNegs = 0;
    let brandConflictNegs = 0;
    let numConflictNegs = 0;
    let sharedSkuPos = 0;
    let totalNeg = 0;
    let totalPos = 0;

    for (const entry of this.entries) {
      if (entry.pair.label === 1) {
        totalPos++;
        if (entry.note.includes('shared model/SKU')) sharedSkuPos++;
      } else {
        totalNeg++;
        if (entry.note.includes('distinct model/SKU')) skuConflictNegs++;
        if (entry.note.includes('different brands')) brandConflictNegs++;
        if (entry.note.includes('differing numeric')) numConflictNegs++;
      }
    }

    const notes: string[] = [
      `Adapted from ${this.entries.length} labeled training pairs (${totalPos} matches, ${totalNeg} non-matches).`,
    ];
    if (skuConflictNegs > 0) {
      notes.push(`Watch model/SKU codes closely: ${skuConflictNegs}/${totalNeg} training non-matches differ specifically in model or SKU identifiers.`);
    }
    if (numConflictNegs > 0) {
      notes.push(`Watch numeric specs (capacity, size, edition, pack count): ${numConflictNegs}/${totalNeg} training non-matches differ in numeric specifications.`);
    }
    if (brandConflictNegs > 0) {
      notes.push(`Verify brand consistency: ${brandConflictNegs}/${totalNeg} training non-matches have conflicting brands.`);
    }
    if (sharedSkuPos > 0) {
      notes.push(`Shared exact model/SKU codes are a strong positive signal (${sharedSkuPos}/${totalPos} training matches share a model/SKU token).`);
    }
    return notes;
  }
}
