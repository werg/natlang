/** Exact accounting for scored decisions; missing evidence stays unknown. No admission policy lives here. */
import type { DecisionScores, DecisionWork } from './model.js';

export type DecisionUsage = Pick<DecisionScores, 'prompt_tokens' | 'work'>;

function count(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || (value as number) < 0)
    throw new Error(`decision-score-failed: ${name} must be a nonnegative safe integer when reported; omit unavailable usage`);
  return value as number;
}

/** Validate and copy only measured usage. An explicitly empty receipt still means unknown. */
export function decisionUsageFields(value: DecisionUsage): DecisionUsage {
  const prompt = count(value.prompt_tokens, 'prompt_tokens');
  const raw = value.work;
  if (raw !== undefined && (!raw || typeof raw !== 'object' || Array.isArray(raw)))
    throw new Error('decision-score-failed: work must be a physical scoring usage receipt');
  const requests = count(raw?.requests, 'work.requests');
  const completion = count(raw?.completion_tokens, 'work.completion_tokens');
  const work: DecisionWork = { ...(requests === undefined ? {} : { requests }),
    ...(completion === undefined ? {} : { completion_tokens: completion }) };
  return { ...(prompt === undefined ? {} : { prompt_tokens: prompt }), ...(Object.keys(work).length ? { work } : {}) };
}

/** Sum a dimension only when every operation reports it. Zero operations have measured zero use. */
export function aggregateDecisionUsage(values: readonly DecisionUsage[]): DecisionUsage {
  const checked = values.map(decisionUsageFields);
  const sum = (name: string, read: (value: DecisionUsage) => number | undefined) => {
    const counts = checked.map(read);
    return counts.some(value => value === undefined) ? undefined : count(counts.reduce<number>((total, value) => total + value!, 0), name);
  };
  return decisionUsageFields({ prompt_tokens: sum('prompt_tokens', value => value.prompt_tokens),
    work: { requests: sum('work.requests', value => value.work?.requests),
      completion_tokens: sum('work.completion_tokens', value => value.work?.completion_tokens) } });
}

/** Replace selected-answer usage with all executed work, without changing its scores or capture. */
export function withDecisionUsage<T extends DecisionUsage>(value: T, sources: readonly DecisionUsage[] = [value]): T {
  const { prompt_tokens: _prompt, work: _work, ...rest } = value;
  return { ...rest, ...aggregateDecisionUsage(sources) } as T;
}

/** Provider token accounting and the physical scoring subtotal; logical calls are counted by the caller. */
export function decisionUsage(scores: DecisionUsage): {
  prompt_tokens?: number; completion_tokens?: number; scoringRequests?: number;
} {
  const usage = decisionUsageFields(scores);
  return { ...(usage.prompt_tokens === undefined ? {} : { prompt_tokens: usage.prompt_tokens }),
    ...(usage.work?.completion_tokens === undefined ? {} : { completion_tokens: usage.work.completion_tokens }),
    ...(usage.work?.requests === undefined ? {} : { scoringRequests: usage.work.requests }) };
}

/** JSON trace fields keep absent evidence explicitly unknown. */
export function decisionUsageTrace(scores: DecisionUsage): {
  prompt_tokens: number | null; completion_tokens: number | null; physical_requests: number | null;
} {
  const usage = decisionUsage(scores);
  return { prompt_tokens: usage.prompt_tokens ?? null, completion_tokens: usage.completion_tokens ?? null,
    physical_requests: usage.scoringRequests ?? null };
}
