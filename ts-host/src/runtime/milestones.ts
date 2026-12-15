/**
 * Lightweight runtime `milestone(name, evidence)` hook for long-horizon NatLang agents.
 *
 * Emits typed, timestamped checkpoint events scoped to the active execution (via AsyncLocalStorage
 * or an explicit collector) without touching global state. Powers:
 *  1. Compact milestone-folded trace views (`calls/trace-view.ts`),
 *  2. Step-wise rubric credit assignment (`rubric/`), and
 *  3. Causal fault localization across long multi-turn runs.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { currentFrame } from './context.js';

export type MilestoneStatus = 'reached' | 'failed' | 'skipped';

export type MilestoneEvent = {
  schema: 'natlang.milestone/v1';
  name: string;
  status: MilestoneStatus;
  timestamp: string;
  elapsedMs: number;
  callId?: string;
  component?: string;
  pkg?: string;
  evidence?: Record<string, unknown>;
};

export type MilestoneOptions = {
  status?: MilestoneStatus;
  pkg?: string;
  component?: string;
};

export class MilestoneCollector {
  readonly startedAtMs: number;
  readonly events: MilestoneEvent[] = [];
  private readonly listeners: Array<(event: MilestoneEvent) => void> = [];

  constructor(startedAtMs = Date.now()) {
    this.startedAtMs = startedAtMs;
  }

  onMilestone(listener: (event: MilestoneEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      const idx = this.listeners.indexOf(listener);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  record(name: string, evidence?: Record<string, unknown>, options: MilestoneOptions = {}): MilestoneEvent {
    const trimmed = name.trim();
    if (!trimmed) throw new TypeError('milestone name must be a nonempty string');
    const frame = currentFrame();
    const now = Date.now();
    const event: MilestoneEvent = {
      schema: 'natlang.milestone/v1',
      name: trimmed,
      status: options.status ?? 'reached',
      timestamp: new Date(now).toISOString(),
      elapsedMs: Math.max(0, now - this.startedAtMs),
      ...(frame?.parentCallId ? { callId: frame.parentCallId } : {}),
      ...(options.component ?? frame?.componentKey ? { component: options.component ?? frame?.componentKey } : {}),
      ...(options.pkg ? { pkg: options.pkg } : {}),
      ...(evidence && Object.keys(evidence).length ? { evidence: { ...evidence } } : {}),
    };
    this.events.push(event);
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Listener errors must never break agent execution.
      }
    }
    return event;
  }

  hasReached(name: string): boolean {
    return this.events.some((e) => e.name === name && e.status === 'reached');
  }

  byName(name: string): MilestoneEvent[] {
    return this.events.filter((e) => e.name === name);
  }

  snapshot(): MilestoneEvent[] {
    return this.events.map((e) => ({ ...e, ...(e.evidence ? { evidence: { ...e.evidence } } : {}) }));
  }
}

const collectorStorage = new AsyncLocalStorage<MilestoneCollector>();

export function activeMilestoneCollector(): MilestoneCollector | undefined {
  return collectorStorage.getStore();
}

/** Run `fn` with an isolated `MilestoneCollector` bound to the async execution context. */
export async function withMilestoneCollector<T>(
  fn: (collector: MilestoneCollector) => Promise<T> | T,
  collector = new MilestoneCollector(),
): Promise<{ result: T; collector: MilestoneCollector; milestones: MilestoneEvent[] }> {
  const result = await collectorStorage.run(collector, () => fn(collector));
  return { result, collector, milestones: collector.snapshot() };
}

/**
 * Emit a typed checkpoint milestone inside a `.nl` function or TypeScript helper.
 * Safe no-op (still returns the structured event) when called outside a collector.
 */
export function milestone(
  name: string,
  evidence?: Record<string, unknown>,
  options: MilestoneOptions = {},
): MilestoneEvent {
  const active = collectorStorage.getStore();
  if (active) return active.record(name, evidence, options);
  const frame = currentFrame();
  return {
    schema: 'natlang.milestone/v1',
    name: name.trim() || 'unnamed',
    status: options.status ?? 'reached',
    timestamp: new Date().toISOString(),
    elapsedMs: 0,
    ...(frame?.parentCallId ? { callId: frame.parentCallId } : {}),
    ...(options.component ?? frame?.componentKey ? { component: options.component ?? frame?.componentKey } : {}),
    ...(options.pkg ? { pkg: options.pkg } : {}),
    ...(evidence && Object.keys(evidence).length ? { evidence: { ...evidence } } : {}),
  };
}
