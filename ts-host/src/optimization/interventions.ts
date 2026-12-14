import { canonical, cloneData, fingerprint, immutable } from '../adaptation/identity.js';
import { validateSchema } from '../native/graph.js';
import type { EvaluationCase } from '../evaluation/types.js';

export type Stage = <T>(name: string, input: unknown, run: () => Promise<T>) => Promise<T>;
type Schema = Parameters<typeof validateSchema>[0];
export type StageContracts = Record<string, Schema>;
export type Measurement = {
  name: string;
  input: unknown;
  output: unknown;
  origin: 'observed' | 'reused' | 'substituted';
  elapsedMs: number;
};
export type RecordedTrial = {
  binding: string;
  caseId: string;
  group: string;
  steps: Measurement[];
  result: unknown;
  checks: Record<string, boolean>;
  digest: string;
};
export type Experiment<I, O> = {
  identity: string;
  contracts: StageContracts;
  execute: (input: I, stage: Stage) => Promise<O>;
  check: (test: EvaluationCase<I>, output: O) => Record<string, boolean>;
};
export function checkExperiment(checks: Record<string, boolean>) {
  if (!Object.keys(checks).length || Object.values(checks).some((v) => typeof v !== 'boolean'))
    throw Error('Supply at least one independent boolean check.');
  return Object.values(checks).every(Boolean);
}
/** Only the deterministic application is restarted. Never run this against a live effect handler. */
export function experiment<I, O>(spec: Experiment<I, O>) {
  const binding = (c: EvaluationCase<I>) => fingerprint({ identity: spec.identity, contracts: spec.contracts, c });
  async function execute(
    c: EvaluationCase<I>,
    prior?: RecordedTrial,
    changes: Record<number, unknown> = {},
    rerunFrom?: number,
  ): Promise<RecordedTrial> {
    if (c.split !== 'train') throw Error('Interventions require a training case.');
    if (prior) {
      const { digest, ...body } = prior;
      if (digest !== fingerprint(body) || prior.binding !== binding(c))
        throw Error('Use an unmodified recording of the same experiment and case.');
    }
    const changed = Object.keys(changes).map(Number);
    for (const i of [...changed, ...(rerunFrom === undefined ? [] : [rerunFrom])]) {
      if (!Number.isSafeInteger(i) || !prior?.steps[i]) throw Error('Choose an existing step index.');
    }
    const steps: Measurement[] = [];
    const prefix = Math.min(...changed, rerunFrom ?? Infinity);
    let busy = false;
    const stage: Stage = async <T>(name: string, input: unknown, run: () => Promise<T>) => {
      if (busy) throw Error('Sequence recorded stages. Group concurrent work inside one stage.');
      if (!Object.hasOwn(spec.contracts, name)) throw Error('Declare a result contract for ' + name);
      busy = true;
      try {
        const index = steps.length,
          old = prior?.steps[index],
          snapshot = cloneData(input);
        const substitute = Object.hasOwn(changes, index),
          reuse = !!prior && index < prefix;
        if ((substitute || reuse) && (!old || old.name !== name || canonical(snapshot) !== canonical(old.input)))
          throw Error('The recorded path changed. Record this branch before intervening.');
        const start = performance.now();
        const output = cloneData(substitute ? changes[index] : reuse ? old!.output : await run());
        const errors = validateSchema(spec.contracts[name]!, output);
        if (errors.length) throw Error('Invalid ' + name + ' result. ' + errors.join(', '));
        steps.push({
          name,
          input: snapshot,
          output,
          origin: substitute ? 'substituted' : reuse ? 'reused' : 'observed',
          elapsedMs: performance.now() - start,
        });
        return cloneData(output) as T;
      } finally {
        busy = false;
      }
    };
    const result = cloneData(await spec.execute(cloneData(c.input), stage));
    if (changed.some((i) => i >= steps.length) || (rerunFrom !== undefined && rerunFrom >= steps.length))
      throw Error('The requested intervention was unreachable.');
    const checks = spec.check(cloneData(c), cloneData(result));
    checkExperiment(checks);
    if (
      prior &&
      prefix === Infinity &&
      (steps.length !== prior.steps.length ||
        canonical(result) !== canonical(prior.result) ||
        canonical(checks) !== canonical(prior.checks))
    )
      throw Error('Replay diverged outside the recorded stages. Capture the missing effect or state.');
    const body = { binding: binding(c), caseId: c.id, group: c.group, steps, result, checks };
    return immutable({ ...body, digest: fingerprint(body) });
  }
  function inspect(c: EvaluationCase<I>, recording: RecordedTrial) {
    const replay = (changes: Record<number, unknown> = {}) => execute(c, recording, changes);
    return {
      replay,
      replace: (index: number, value: unknown) => replay({ [index]: value }),
      resume: (index: number) => execute(c, recording, {}, index),
      async audit<T>(judge: (input: I, output: O) => Promise<T>) {
        const observed = await replay();
        const verdict = await judge(cloneData(c.input), cloneData(observed.result) as O);
        return immutable({ recording: recording.digest, checks: observed.checks, verdict: cloneData(verdict) });
      },
      async diagnose(reference: RecordedTrial) {
        await replay();
        if (reference.caseId !== c.id || reference.binding !== binding(c) || !checkExperiment(reference.checks))
          throw Error('Use a successful reference for this case and contract.');
        await inspect(c, reference).replay();
        const trials = [];
        for (const [index, s] of recording.steps.entries()) {
          const match = reference.steps[index];
          if (
            !match ||
            match.name !== s.name ||
            canonical(match.input) !== canonical(s.input) ||
            canonical(match.output) === canonical(s.output)
          )
            continue;
          const trial = await replay({ [index]: match.output });
          const reverse = await execute(c, reference, { [index]: s.output });
          trials.push({
            index,
            name: s.name,
            rescued: !checkExperiment(recording.checks) && checkExperiment(trial.checks),
            broke: !checkExperiment(reverse.checks),
            trial,
            reverse,
          });
        }
        return trials;
      },
    };
  }
  return { record: (c: EvaluationCase<I>) => execute(c), inspect };
}

export type WorldStep<A> = { action: A; watch: number };
export async function playScenario<S, A, V>(
  seed: S,
  script: readonly WorldStep<A>[],
  ops: {
    apply: (state: S, action: A, watch: number) => void | Promise<void>;
    observe: (state: S, watch: number) => V;
    check: (state: S, view: V, index: number) => Record<string, boolean>;
  },
) {
  const state = structuredClone(seed),
    timeline = [];
  let last = -Infinity;
  for (const [i, event] of script.entries()) {
    if (!Number.isSafeInteger(event.watch) || event.watch < last) throw Error('Use chronological scenario steps.');
    last = event.watch;
    await ops.apply(state, structuredClone(event.action), event.watch);
    const view = cloneData(ops.observe(structuredClone(state), event.watch));
    const checks = ops.check(structuredClone(state), cloneData(view), i);
    timeline.push({ watch: last, view, passed: checkExperiment(checks), checks });
  }
  if (!timeline.length) throw Error('Supply a world transition.');
  return { timeline, passed: timeline.every((x) => x.passed) };
}
