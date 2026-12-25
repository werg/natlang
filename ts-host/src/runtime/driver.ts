import type { DecisionRequest, DecisionScorer, DecisionScores, ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import type { ModelDriver } from './runtime.js';

/**
 * A driver that wraps `inner`. `turn` answers its model turns (default: `inner`'s own) and `decide` receives the inner
 * scorer and returns the wrapped one. Every other property of `inner` is the wrapped driver's own (guidance,
 * neuralese, contextWindow, ...), so a wrapper never hides what its backend can do; the result scores replies exactly
 * where `inner` does. Every driver wrapper goes through here (contracts.ts `DecisionRequest`).
 */
export function wrapDriver(inner: ModelDriver, wrap: { turn?: ModelDriver; decide?: (inner: DecisionScorer) => DecisionScorer } = {}): ModelDriver {
  const turn = wrap.turn ?? inner;
  const wrapped: ModelDriver = Object.assign((...args: Parameters<ModelDriver>) => turn(...args), inner);
  for (const key of ['images', 'neuralese'] as const) {
    const desc = Object.getOwnPropertyDescriptor(inner, key);
    if (desc?.get) Object.defineProperty(wrapped, key, desc);
  }
  if (inner.decide && wrap.decide) wrapped.decide = wrap.decide(inner.decide);
  return wrapped;
}

/**
 * Wrap a `DecisionScorer` covering both single `decide(request, signal)` and batched `scoreMany(items, signal)`.
 * Preserves backend batching when `inner.scoreMany` is present and ensures batched calls never bypass the wrapper.
 */
export function wrapDecisionScorer(
  inner: DecisionScorer,
  handlers: {
    score: (
      request: DecisionRequest,
      next: (req: DecisionRequest, signal?: AbortSignal) => Promise<DecisionScores>,
      signal?: AbortSignal,
    ) => Promise<DecisionScores>;
    scoreMany?: (
      items: DecisionRequest[],
      next: (reqs: DecisionRequest[], signal?: AbortSignal) => Promise<PromiseSettledResult<DecisionScores>[]>,
      signal?: AbortSignal,
    ) => Promise<PromiseSettledResult<DecisionScores>[]>;
  },
): DecisionScorer {
  const single = (request: DecisionRequest, signal?: AbortSignal) =>
    handlers.score(request, (req, sig) => inner(req, sig), signal);
  const scoreMany: DecisionScorer['scoreMany'] = inner.scoreMany
    ? handlers.scoreMany
      ? (items: DecisionRequest[], signal?: AbortSignal) =>
          handlers.scoreMany!(items, (reqs, sig) => inner.scoreMany!(reqs, sig), signal)
      : (items: DecisionRequest[], signal?: AbortSignal) =>
          Promise.allSettled(items.map((item) => single(item, signal)))
    : handlers.scoreMany
      ? (items: DecisionRequest[], signal?: AbortSignal) =>
          handlers.scoreMany!(items, (reqs, sig) => Promise.allSettled(reqs.map((req) => inner(req, sig))), signal)
      : undefined;
  return scoreMany ? Object.assign(single, { scoreMany }) : single;
}

/** One request a worker thread sends its host for the host's driver. */
export type DriverCall = { kind: 'turn'; request: ModelTurnRequest } | { kind: 'decision'; request: DecisionRequest };

/**
 * The host's driver as a worker thread sees it: `call` carries each request across the thread boundary. The worker
 * scores replies exactly when the host's driver does (`decisions`), so a call's readout is the host's, not a guess.
 */
export function remoteDriver(call: (call: DriverCall) => Promise<unknown>, decisions: boolean,
  /** The host's driver continues cut-off replies (`ModelDriver.continuesReplies`), so the worker's does too. */
  continuesReplies = false): ModelDriver {
  const turn = Object.assign((request: ModelTurnRequest) => call({ kind: 'turn', request }) as Promise<ModelTurn>,
    continuesReplies ? { continuesReplies: true } : {});
  return decisions ? Object.assign(turn, { decide: (request: DecisionRequest) => call({ kind: 'decision', request }) as Promise<DecisionScores> }) : turn;
}
