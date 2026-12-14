import type { BudgetLedger } from '../evaluation/usage.js';
import type { PairedBootstrapCI } from './pareto.js';
type Batch = {
  cases: number;
  quality: number | null;
  modelCalls: number;
  meanLatencyMs: number | null;
  scoringRequests: number | null;
};
export type AdditionalSpend = { humanMinutes?: number; trainingSeconds?: number; externalCost?: number };
export function campaignEconomics(
  passed: boolean,
  before: Batch | null,
  after: Batch | null,
  interval: PairedBootstrapCI | null,
  ledger: BudgetLedger,
  extra: AdditionalSpend = {},
) {
  for (const n of Object.values(extra))
    if (!Number.isFinite(n) || n < 0) throw Error('Report finite nonnegative resource usage.');
  const lift =
    before &&
    after &&
    before.cases === after.cases &&
    before.cases > 0 &&
    before.quality !== null &&
    after.quality !== null
      ? after.quality - before.quality
      : null;
  const credited = passed && lift !== null ? Math.max(0, lift) : null;
  const frontier = ledger.roles?.reflection;
  const tokens =
    frontier && frontier.inputTokens !== null && frontier.outputTokens !== null
      ? frontier.inputTokens + frontier.outputTokens
      : null;
  const cost =
    ledger.usage.cost !== null && extra.externalCost !== undefined ? ledger.usage.cost + extra.externalCost : null;
  const serving = (batch: Batch | null) =>
    batch && batch.cases
      ? {
          calls: batch.modelCalls / batch.cases,
          scoringRequests: batch.scoringRequests === null ? null : batch.scoringRequests / batch.cases,
          latencyMs: batch.meanLatencyMs,
        }
      : null;
  return {
    cases: after?.cases ?? 0,
    lift,
    interval,
    credited,
    baselinePerCase: serving(before),
    candidatePerCase: serving(after),
    roles: ledger.roles ?? {},
    humanMinutes: extra.humanMinutes ?? null,
    trainingSeconds: extra.trainingSeconds ?? null,
    cost,
    liftPerThousandReflectionTokens:
      credited !== null && tokens && ledger.unknownRequests === 0 ? (credited * 1000) / tokens : null,
    liftPerDollar: credited !== null && cost && ledger.unknownRequests === 0 ? credited / cost : null,
  };
}
