import type { Untrusted } from '@natlang/node';

/** Binary sentiment polarity inferred solely from review text. */
export type Sentiment = 'POSITIVE' | 'NEGATIVE';

/** Pairwise sentiment agreement relation between two critic reviews of the same movie. */
export type PairSentimentRelation = 'SAME' | 'OPPOSITE';

/** Five-point ordinal enjoyment score inferred from review text. */
export type RatingScore = 1 | 2 | 3 | 4 | 5;

/** Visible movie metadata (ground-truth audienceScore and tomatoMeter stripped at ingest). */
export type MovieRecord = {
  id: string;
  title: string;
  genre?: string;
  director?: string;
};

/** Visible review row (ground-truth scoreSentiment, reviewState, originalScore stripped at ingest). */
export type ReviewRecord = {
  id: string;
  reviewId: string;
  criticName?: string;
  reviewText: Untrusted<string>;
};

export type JoinMode = 'factored' | 'direct_pairwise';

export type QueryExecutionStats = {
  queryId: number;
  rowsRead: number;
  rowsSentToModel: number;
  cacheHits: number;
  cacheMisses: number;
  modelCalls: number;
  joinMode: JoinMode;
};

export type QueryExecutionResult = {
  queryId: number;
  columns: string[];
  rows: Record<string, string | number>[];
  stats: QueryExecutionStats;
};
