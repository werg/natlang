/**
 * NatLang adapter for SemBench Movies (Q1-Q10).
 *
 * Combines crisp relational pushdown (movie filtering, self-join anti-reflexive blocking,
 * counting, ratios, grouping, averaging, and LIMIT) with NatLang's standard semantic
 * collection operators (`semanticFilter`, `semanticPartition`, `semanticMap`) over typed
 * `readout: decision` `.nl` functions and content-addressed per-row judgment caching.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { untrusted } from '@natlang/node';
import { semanticFilter, semanticMap, semanticPartition } from '@natlang/node/std';
import classifySentiment from './classifySentiment.nl';
import compareSentimentPair from './compareSentimentPair.nl';
import isPositiveReview from './isPositiveReview.nl';
import scoreReview from './scoreReview.nl';
import type {
  JoinMode,
  MovieRecord,
  PairSentimentRelation,
  QueryExecutionResult,
  RatingScore,
  ReviewRecord,
  Sentiment,
} from './types.js';

export type RawReviewInput = {
  id: string;
  reviewId: string;
  criticName?: string;
  reviewText: string;
};

export type AdapterOptions = {
  cachePath?: string;
  joinMode?: JoinMode;
  concurrency?: number;
  modelId?: string;
  configHash?: string;
  earlyStopLimit?: boolean;
};

type CachePayload = Record<string, string | number | boolean>;

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export class JudgmentCache {
  private readonly entries: CachePayload;
  private readonly cachePath?: string;
  private readonly modelId: string;
  private readonly configHash: string;
  public hits = 0;
  public misses = 0;
  public modelCalls = 0;

  constructor(options: { cachePath?: string; modelId?: string; configHash?: string }) {
    this.cachePath = options.cachePath;
    this.modelId = options.modelId ?? 'default';
    this.configHash = options.configHash ?? 'v1';
    if (this.cachePath && existsSync(this.cachePath)) {
      this.entries = JSON.parse(readFileSync(this.cachePath, 'utf8')) as CachePayload;
    } else {
      this.entries = {};
    }
  }

  private key(op: string, schema: string, identity: string, text: string): string {
    return sha256(`${op}|${schema}|${this.modelId}|${this.configHash}|${identity}|${sha256(text)}`);
  }

  get<T extends string | number | boolean>(op: string, schema: string, identity: string, text: string): T | undefined {
    const k = this.key(op, schema, identity, text);
    if (Object.prototype.hasOwnProperty.call(this.entries, k)) {
      this.hits += 1;
      return this.entries[k] as T;
    }
    this.misses += 1;
    return undefined;
  }

  set<T extends string | number | boolean>(op: string, schema: string, identity: string, text: string, value: T): void {
    const k = this.key(op, schema, identity, text);
    this.entries[k] = value;
  }

  save(): void {
    if (!this.cachePath) return;
    mkdirSync(dirname(this.cachePath), { recursive: true });
    writeFileSync(this.cachePath, `${JSON.stringify(this.entries, null, 2)}\n`, 'utf8');
  }
}

function toReviewRecord(raw: RawReviewInput): ReviewRecord {
  return {
    id: String(raw.id),
    reviewId: String(raw.reviewId),
    ...(raw.criticName !== undefined ? { criticName: String(raw.criticName) } : {}),
    reviewText: untrusted(String(raw.reviewText ?? '')),
  };
}

function rawTextOf(review: ReviewRecord): string {
  return String(review.reviewText);
}

async function cachedIsPositive(
  reviews: readonly ReviewRecord[],
  cache: JudgmentCache,
  concurrency: number,
  limit?: number,
): Promise<ReviewRecord[]> {
  const kept: ReviewRecord[] = [];
  const batchSize = limit !== undefined ? Math.max(limit * 2, concurrency) : reviews.length || 1;
  for (let start = 0; start < reviews.length; start += batchSize) {
    const slice = reviews.slice(start, start + batchSize);
    const uncached: ReviewRecord[] = [];
    const positiveIds = new Set<string>();
    for (const row of slice) {
      const hit = cache.get<boolean>('isPositiveReview', 'boolean', row.reviewId, rawTextOf(row));
      if (hit !== undefined) {
        if (hit) positiveIds.add(row.reviewId);
      } else {
        uncached.push(row);
      }
    }
    if (uncached.length > 0) {
      const freshKept = await semanticFilter(
        uncached,
        async row => {
          cache.modelCalls += 1;
          return isPositiveReview(row.reviewText);
        },
        { concurrency },
      );
      const freshSet = new Set(freshKept.map(r => r.reviewId));
      for (const row of uncached) {
        const val = freshSet.has(row.reviewId);
        cache.set('isPositiveReview', 'boolean', row.reviewId, rawTextOf(row), val);
        if (val) positiveIds.add(row.reviewId);
      }
    }
    for (const row of slice) {
      if (positiveIds.has(row.reviewId)) {
        kept.push(row);
        if (limit !== undefined && kept.length >= limit) {
          return kept.slice(0, limit);
        }
      }
    }
  }
  return limit !== undefined ? kept.slice(0, limit) : kept;
}

async function cachedClassifySentiments(
  reviews: readonly ReviewRecord[],
  cache: JudgmentCache,
  concurrency: number,
): Promise<Map<string, Sentiment>> {
  const out = new Map<string, Sentiment>();
  const uncached: ReviewRecord[] = [];
  for (const row of reviews) {
    const hit = cache.get<Sentiment>('classifySentiment', 'Sentiment', row.reviewId, rawTextOf(row));
    if (hit !== undefined) {
      out.set(row.reviewId, hit);
    } else {
      uncached.push(row);
    }
  }
  if (uncached.length > 0) {
    const partition = await semanticPartition<ReviewRecord, Sentiment>(
      uncached,
      async row => {
        cache.modelCalls += 1;
        return classifySentiment(row.reviewText);
      },
      { concurrency },
    );
    for (const sentiment of ['POSITIVE', 'NEGATIVE'] as const) {
      for (const row of partition.groups[sentiment] ?? []) {
        cache.set('classifySentiment', 'Sentiment', row.reviewId, rawTextOf(row), sentiment);
        out.set(row.reviewId, sentiment);
      }
    }
  }
  return out;
}

async function cachedScoreReviews(
  reviews: readonly ReviewRecord[],
  cache: JudgmentCache,
  concurrency: number,
): Promise<Map<string, RatingScore>> {
  const out = new Map<string, RatingScore>();
  const uncached: ReviewRecord[] = [];
  for (const row of reviews) {
    const hit = cache.get<RatingScore>('scoreReview', 'RatingScore', row.reviewId, rawTextOf(row));
    if (hit !== undefined) {
      out.set(row.reviewId, hit);
    } else {
      uncached.push(row);
    }
  }
  if (uncached.length > 0) {
    const scores = await semanticMap(
      uncached,
      async row => {
        cache.modelCalls += 1;
        return scoreReview(row.reviewText);
      },
      { concurrency },
    );
    uncached.forEach((row, idx) => {
      const score = scores[idx]!;
      cache.set('scoreReview', 'RatingScore', row.reviewId, rawTextOf(row), score);
      out.set(row.reviewId, score);
    });
  }
  return out;
}

async function joinSentimentPairs(
  reviews: readonly ReviewRecord[],
  targetRelation: PairSentimentRelation,
  joinMode: JoinMode,
  cache: JudgmentCache,
  concurrency: number,
  limit?: number,
): Promise<Record<string, string | number>[]> {
  if (joinMode === 'factored') {
    const sentiments = await cachedClassifySentiments(reviews, cache, concurrency);
    const rows: Record<string, string | number>[] = [];
    for (let i = 0; i < reviews.length; i++) {
      for (let j = i + 1; j < reviews.length; j++) {
        const left = reviews[i]!;
        const right = reviews[j]!;
        if (left.reviewId === right.reviewId) continue;
        const s1 = sentiments.get(left.reviewId);
        const s2 = sentiments.get(right.reviewId);
        if (!s1 || !s2) continue;
        const match = targetRelation === 'SAME' ? s1 === s2 : s1 !== s2;
        if (match) {
          rows.push({ id: left.id, reviewId1: left.reviewId, reviewId2: right.reviewId });
          if (limit !== undefined && rows.length >= limit) return rows;
        }
      }
    }
    return rows;
  }

  // Explicit direct-pairwise mode (for verifying factored shortcut against direct pair judgments).
  const pairs: { left: ReviewRecord; right: ReviewRecord }[] = [];
  for (let i = 0; i < reviews.length; i++) {
    for (let j = i + 1; j < reviews.length; j++) {
      const left = reviews[i]!;
      const right = reviews[j]!;
      if (left.reviewId !== right.reviewId) pairs.push({ left, right });
    }
  }
  const results: Record<string, string | number>[] = [];
  const batchSize = limit !== undefined ? Math.max(limit * 3, concurrency) : pairs.length || 1;
  for (let start = 0; start < pairs.length; start += batchSize) {
    const slice = pairs.slice(start, start + batchSize);
    const uncached: { left: ReviewRecord; right: ReviewRecord }[] = [];
    const relations = new Map<string, PairSentimentRelation>();
    for (const pair of slice) {
      const pairKey = `${pair.left.reviewId}::${pair.right.reviewId}`;
      const combinedText = `${rawTextOf(pair.left)}\n---\n${rawTextOf(pair.right)}`;
      const hit = cache.get<PairSentimentRelation>('compareSentimentPair', 'PairSentimentRelation', pairKey, combinedText);
      if (hit !== undefined) {
        relations.set(pairKey, hit);
      } else {
        uncached.push(pair);
      }
    }
    if (uncached.length > 0) {
      const fresh = await semanticMap(
        uncached,
        async pair => {
          cache.modelCalls += 1;
          return compareSentimentPair(pair.left.reviewText, pair.right.reviewText);
        },
        { concurrency },
      );
      uncached.forEach((pair, idx) => {
        const pairKey = `${pair.left.reviewId}::${pair.right.reviewId}`;
        const combinedText = `${rawTextOf(pair.left)}\n---\n${rawTextOf(pair.right)}`;
        const rel = fresh[idx]!;
        cache.set('compareSentimentPair', 'PairSentimentRelation', pairKey, combinedText, rel);
        relations.set(pairKey, rel);
      });
    }
    for (const pair of slice) {
      const pairKey = `${pair.left.reviewId}::${pair.right.reviewId}`;
      if (relations.get(pairKey) === targetRelation) {
        results.push({ id: pair.left.id, reviewId1: pair.left.reviewId, reviewId2: pair.right.reviewId });
        if (limit !== undefined && results.length >= limit) return results;
      }
    }
  }
  return results;
}

export async function runMovieQuery(
  queryId: number,
  _movies: readonly MovieRecord[],
  rawReviews: readonly RawReviewInput[],
  options: AdapterOptions = {},
): Promise<QueryExecutionResult> {
  const joinMode: JoinMode = options.joinMode ?? 'factored';
  const concurrency = options.concurrency ?? 8;
  const earlyStop = options.earlyStopLimit ?? true;
  const cache = new JudgmentCache({
    cachePath: options.cachePath,
    modelId: options.modelId,
    configHash: options.configHash,
  });

  const allReviews = rawReviews.map(toReviewRecord);
  const rowsRead = allReviews.length;
  let columns: string[] = [];
  let rows: Record<string, string | number>[] = [];

  switch (queryId) {
    case 1: {
      columns = ['reviewId'];
      const kept = await cachedIsPositive(allReviews, cache, concurrency, earlyStop ? 5 : undefined);
      rows = kept.slice(0, 5).map(r => ({ reviewId: r.reviewId }));
      break;
    }
    case 2: {
      columns = ['reviewId'];
      const taken = allReviews.filter(r => r.id === 'taken_3');
      const kept = await cachedIsPositive(taken, cache, concurrency, earlyStop ? 5 : undefined);
      rows = kept.slice(0, 5).map(r => ({ reviewId: r.reviewId }));
      break;
    }
    case 3: {
      columns = ['positive_review_cnt'];
      const taken = allReviews.filter(r => r.id === 'taken_3');
      const kept = await cachedIsPositive(taken, cache, concurrency);
      rows = [{ positive_review_cnt: kept.length }];
      break;
    }
    case 4: {
      columns = ['positivity_ratio'];
      const taken = allReviews.filter(r => r.id === 'taken_3');
      const kept = await cachedIsPositive(taken, cache, concurrency);
      rows = [{ positivity_ratio: taken.length > 0 ? kept.length / taken.length : 0.0 }];
      break;
    }
    case 5: {
      columns = ['id', 'reviewId1', 'reviewId2'];
      const ant = allReviews.filter(r => r.id === 'ant_man_and_the_wasp_quantumania');
      rows = await joinSentimentPairs(ant, 'SAME', joinMode, cache, concurrency, 10);
      break;
    }
    case 6: {
      columns = ['id', 'reviewId1', 'reviewId2'];
      const ant = allReviews.filter(r => r.id === 'ant_man_and_the_wasp_quantumania');
      rows = await joinSentimentPairs(ant, 'OPPOSITE', joinMode, cache, concurrency, 10);
      break;
    }
    case 7: {
      columns = ['id', 'reviewId1', 'reviewId2'];
      const ant = allReviews.filter(r => r.id === 'ant_man_and_the_wasp_quantumania');
      rows = await joinSentimentPairs(ant, 'OPPOSITE', joinMode, cache, concurrency);
      break;
    }
    case 8: {
      columns = ['scoreSentiment', 'count'];
      const taken = allReviews.filter(r => r.id === 'taken_3');
      const sentiments = await cachedClassifySentiments(taken, cache, concurrency);
      let pos = 0;
      let neg = 0;
      for (const r of taken) {
        if (sentiments.get(r.reviewId) === 'POSITIVE') pos += 1;
        else neg += 1;
      }
      rows = [
        { scoreSentiment: 'NEGATIVE', count: neg },
        { scoreSentiment: 'POSITIVE', count: pos },
      ];
      break;
    }
    case 9: {
      columns = ['reviewId', 'reviewScore'];
      const ant = allReviews.filter(r => r.id === 'ant_man_and_the_wasp_quantumania');
      const scores = await cachedScoreReviews(ant, cache, concurrency);
      rows = ant.map(r => ({ reviewId: r.reviewId, reviewScore: scores.get(r.reviewId) ?? 3 }));
      break;
    }
    case 10: {
      columns = ['movieId', 'movieScore'];
      const scores = await cachedScoreReviews(allReviews, cache, concurrency);
      const totals = new Map<string, { sum: number; count: number }>();
      for (const r of allReviews) {
        const s = scores.get(r.reviewId) ?? 3;
        const entry = totals.get(r.id) ?? { sum: 0, count: 0 };
        entry.sum += s;
        entry.count += 1;
        totals.set(r.id, entry);
      }
      rows = Array.from(totals.entries())
        .map(([movieId, { sum, count }]) => ({
          movieId,
          movieScore: Math.round((sum / count) * 100) / 100,
        }))
        .sort((a, b) => b.movieScore - a.movieScore || (a.movieId < b.movieId ? -1 : a.movieId > b.movieId ? 1 : 0));
      break;
    }
    default:
      throw new Error(`Unsupported SemBench Movies queryId: ${queryId} (expected 1..10).`);
  }

  cache.save();
  return {
    queryId,
    columns,
    rows,
    stats: {
      queryId,
      rowsRead,
      rowsSentToModel: cache.modelCalls,
      cacheHits: cache.hits,
      cacheMisses: cache.misses,
      modelCalls: cache.modelCalls,
      joinMode,
    },
  };
}
