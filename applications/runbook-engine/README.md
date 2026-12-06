# Runbook Engine

Tier 2 Semantic-FP flagship application (`A7`) for executing Markdown operational runbooks with asymmetric safety gates and health-check convergence.

## Highlights

- **Exact Markdown DAG execution**: Parses runbook headings, dependencies, fenced commands, and recovery conditions into a topologically ordered step graph in TypeScript.
- **Zero unconfirmed destructive actions (`escalate`)**: Asymmetric risk floor (`risk: { destructive: 0.2 }`, `floor: 0.85`) escalates any step with non-trivial destructive probability to `teacher` and refuses execution unless explicitly confirmed.
- **Routine read-only crisp fast-path (`pluggable`)**: Pure read-only status probes settle crisply with 0 LLM calls; any chained or mutating command goes through the safety gate.
- **In-process step deduplication (`ONCE_EFFECTS`)**: `createOnceOpsService` reuses successful results for a step ID while the same wrapped service remains alive.
- **Bounded health convergence (`iterateOn` + `withMeasure`)**: Polls post-step telemetry fenced as `Untrusted<string>` until `checkHealth.nl` confirms recovery or the step limit is reached.

## Reusing a service and recovering work

Keep one `createOnceOpsService(service)` wrapper when retrying the same runbook in the same process.
Passing an unwrapped service to a new `executeRunbook` call creates a new wrapper and a new step cache.
Step IDs identify operations within that wrapper: do not reuse an ID for a different command or an
unrelated runbook. Failed calls can run again; inspect the external state when their outcome is uncertain.

This cache does not survive process restart. Durable recovery needs persisted operation identities,
external idempotency support or a reconciliation read, and completed-step receipts. The
[harness improvement plan](../../plans/HARNESS_BEYOND_DECISIONS_20261206.md#durable-effects)
describes extending the existing operation journal for that use case.
