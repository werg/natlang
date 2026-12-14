import { readFileSync } from 'node:fs';
import { decisionModelConfig } from '../runtime/runtime.js';
import { wrapDriver } from '../runtime/driver.js';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { cloneData, fingerprint, immutable, canonical } from '../adaptation/identity.js';
import { artifactDigest, parseStrictJSON } from '../adaptation/schema.js';
import { bindAdaptation } from '../adaptation/compatibility.js';
import type { Candidate, ExecutorIdentity, AdaptationArtifact } from '../adaptation/types.js';
import type {
  EvaluationBatch,
  EvaluationCase,
  EvaluationResult,
  PreparedSuite,
  EvaluateOptions,
} from '../evaluation/types.js';
import { candidateArtifact, evaluate } from '../evaluation/runner.js';
import { summarize } from '../evaluation/metrics.js';
import { validateCases } from '../evaluation/suite.js';
import { evaluationSummary, pairedChanges } from '../evaluation/report.js';
import { trainingFeedback } from '../evaluation/feedback.js';
import { UsageGateway } from '../evaluation/usage.js';
import { admitCounterexamples } from '../improvement/counterexamples.js';
import { AUTHORED_IMPROVER } from '../improvement/authored-source.js';
import { loadVirtualNatlang } from '../runtime/virtual-project.js';
import { createNatlangRuntime } from '../platform/node.js';
import type { ModelDriver } from '../runtime/runtime.js';
import type { ModelTurnRequest, ModelTurn } from '../protocol/model.js';
import { RunStore } from './run-store.js';
import { meanBetter, selectionEligible } from './strategies/gepa.js';
import { exportAdaptationPatch } from './export-patch.js';
import type { OptimizationOptions, SearchCandidate } from './types.js';

// Invocation ids are allocated afresh in each worker. Compare the rest of the wire request exactly.
function sameRequest(a: ModelTurnRequest, b: ModelTurnRequest) {
  const wire = ({ invocation_id: _, ...request }: ModelTurnRequest) => canonical(JSON.parse(JSON.stringify(request)));
  return wire(a) === wire(b);
}
type Correction = {
  caseId: string;
  group: string;
  turn: number;
  request: ModelTurnRequest;
  reply: ModelTurn;
  before: string;
  after: string;
};
type Student = { driver: ModelDriver; identity: ExecutorIdentity; close?: () => Promise<void> };
export type TeachingMethod = {
  identity: string;
  fit(data: {
    objective: string;
    cases: readonly EvaluationCase[];
    corrections: readonly Correction[];
    instructions: Candidate;
    signal?: AbortSignal;
  }): Promise<Student>;
};
export type TeachingOptions = Pick<
  OptimizationOptions,
  'out' | 'seed' | 'signal' | 'judge' | 'judgeIdentity' | 'decisionModel' | 'holdoutReservation'
> & {
  objective?: string;
  student: ModelDriver;
  teacher: ModelDriver;
  teacherIdentity: ExecutorIdentity;
  methods?: Readonly<Record<string, TeachingMethod>>;
  exportTraining?: boolean;
};
type Step = {
  action: string;
  reason: string;
  input?: unknown;
  query?: string;
  caseId?: string;
  turn?: number;
  key?: string;
  ids?: string[];
  segments?: string[];
  method?: string;
};
type Trial = { value: Candidate; student: Student; train: EvaluationBatch; id: string };
const source = AUTHORED_IMPROVER['teachStep.nl'];
const verified = (r: EvaluationResult) =>
  r.status === 'scored' && r.outcome.kind === 'returned' && r.quality === 1 && Object.values(r.gates).every(Boolean);
function noLoss(base: EvaluationBatch, next: EvaluationBatch) {
  return pairedChanges(base, next).every((c) => c.delta !== null && c.delta >= 0);
}
export function checkTeaching(prepared: PreparedSuite, objective = prepared.suite.teaching?.objective) {
  if (!objective?.trim()) throw Error('Supply a teaching objective in the suite or with --objective.');
  const oracle = prepared.suite.teaching?.oracle;
  if (oracle && !oracle.identity?.trim()) throw Error('Give the teaching oracle a stable identity.');
  const memory = prepared.suite.teaching?.memory;
  if (memory && (!memory.identity?.trim() || !oracle))
    throw Error('Supply a versioned memory and an independent teaching oracle.');
  const seen = new Set<string>();
  for (const row of prepared.cases) {
    const hash = fingerprint(row.input);
    if (seen.has(hash)) throw Error('Use distinct teaching inputs across cases and source groups.');
    seen.add(hash);
    if (oracle && oracle.group(row.input) !== row.group)
      throw Error('Make the teaching oracle reproduce each declared source group.');
  }
  for (const split of ['train', 'validation', 'test'])
    if (!prepared.cases.some((c) => c.split === split))
      throw Error('Include training, validation and test groups for teaching.');
  return objective;
}

/** One owner, one exam. The teacher never gets validation feedback or a second attempt after the exam. */
export function teach(base: PreparedSuite, options: TeachingOptions) {
  const objective = checkTeaching(base, options.objective);
  if (!options.teacherIdentity?.id || (options.judge && !options.judgeIdentity?.id))
    throw Error('Pin teacher and judge identities before teaching.');
  const { signal, judge, decisionModel, teacher } = options;
  const seed = options.seed ?? 0,
    runId = randomUUID();
  const { oracle, memory, demonstration } = base.suite.teaching ?? {};
  if (!Number.isSafeInteger(seed)) throw Error('Use an integer teaching seed.');
  const decision = decisionModel === undefined ? null : decisionModelConfig(decisionModel, { requireIdentity: true });
  const gateway = new UsageGateway(base.suite.budget);
  gateway.protect(options.holdoutReservation ?? {});
  const decide = loadVirtualNatlang({ 'teachStep.nl': source }, 'teachStep.nl');
  const runtime = createNatlangRuntime({
    model: { driver: gateway.driver(teacher, 'reflection', signal) },
    calls: false,
    signal,
  });
  const descriptors = base.program.components.filter((d) => base.components.includes(d.key));
  const baseline: Candidate = Object.fromEntries(descriptors.map((d) => [d.key, d.baseline]));
  const original: Student = { driver: options.student, identity: base.suite.executorIdentity };
  const methods = options.methods ?? {};
  for (const method of Object.values(methods))
    if (!method.identity?.trim()) throw Error('Pin each fitting method identity.');
  const manifest = {
    decision: decision ? (({ driver: _, ...settings }) => settings)(decision) : null,
    memory: memory?.identity ?? null,
    schema: 'natlang.teach/v1',
    runId,
    objective,
    seed,
    suite: base.suiteHash,
    program: base.program.buildHash,
    controller: fingerprint(source),
    student: original.identity,
    teacher: options.teacherIdentity,
    judge: options.judgeIdentity ?? null,
    oracle: oracle?.identity ?? null,
    methods: Object.fromEntries(Object.entries(methods).map(([k, v]) => [k, v.identity])),
    budget: base.suite.budget,
  };
  const store = new RunStore(options.out ?? join(base.programRoot, '.natlang', 'teaching', runId));
  try {
    store.manifest(manifest);
  } catch (e) {
    runtime.close();
    store.close();
    throw e;
  }
  let prepared = base,
    phase: 'open' | 'frozen' | 'approved' | 'published' | 'closed' | 'failed' = 'open',
    busy = false;
  const history: { step: Step; result: unknown }[] = [],
    trials: Trial[] = [],
    fitted: Student[] = [],
    corrections: Correction[] = [];
  let current: Trial | undefined, selected: AdaptationArtifact | undefined;
  const training = () => prepared.cases.filter((c) => c.split === 'train');
  const demonstrations = new Map<string, unknown>();
  function refreshDemonstrations() {
    for (const row of training()) {
      if (demonstrations.has(row.id)) continue;
      const output = demonstration ? demonstration(row) : row.expected;
      if (output !== undefined) demonstrations.set(row.id, cloneData(output));
    }
  }
  const target = (student: Student): PreparedSuite =>
    student === original
      ? prepared
      : {
          ...prepared,
          suite: { ...prepared.suite, executorIdentity: student.identity },
          suiteHash: fingerprint({ suite: prepared.suiteHash, executor: student.identity }),
        };
  const common = { gateway, signal, judge, decisionModel, seed, runId, calls: false as const };
  async function exclusive<T>(required: typeof phase, body: () => Promise<T>) {
    if (busy || phase !== required)
      throw Error('Start a fresh lesson or finish the pending operation before continuing.');
    busy = true;
    try {
      return await body();
    } catch (e) {
      phase = 'failed';
      store.write('failure.json', { error: String(e), ledger: gateway.snapshot() });
      throw e;
    } finally {
      busy = false;
    }
  }
  async function admit(input: unknown) {
    if (!oracle) return false;
    const clean = immutable(cloneData(input));
    let group: string;
    try {
      group = oracle.group(clean);
    } catch {
      return false;
    }
    if (
      !group ||
      typeof group !== 'string' ||
      prepared.cases.some(
        (c) => (c.split !== 'train' && c.group === group) || fingerprint(c.input) === fingerprint(clean),
      )
    )
      return false;
    const { accepted } = await admitCounterexamples(
      prepared.cases.map((c) => ({ ...c, args: [c.input], expected: c.expected ?? null })),
      [[clean]],
      { identity: oracle.identity, expected: (args) => oracle.expected(args[0]) },
      1,
    );
    const row = accepted[0];
    if (!row) return false;
    const cases = validateCases([
      ...prepared.cases,
      { id: row.id, split: 'train', group, input: clean, expected: row.expected },
    ]);
    prepared = { ...base, cases, suiteHash: fingerprint({ suite: base.suiteHash, oracle: oracle.identity, cases }) };
    return true;
  }
  async function attempt(value: Candidate, student: Student) {
    const train = await evaluate(target(student), {
      ...common,
      driver: student.driver,
      candidate: value,
      split: 'train',
      capture: 'generated-only',
    });
    refreshDemonstrations();
    for (const result of train.results)
      if (verified(result) && result.outcome.value !== undefined)
        demonstrations.set(result.caseId, result.outcome.value);
    const id = fingerprint({ value, student: student.identity });
    current = { id, train, value, student };
    const previous = trials.find((t) => t.id === id);
    if (!previous) trials.push(current);
    else if (previous.train.results.length < train.results.length) {
      // Retain the first observation of each case even when the curriculum grows.
      previous.train = summarize([
        ...previous.train.results,
        ...train.results.filter((r) => !previous.train.results.some((old) => old.caseId === r.caseId)),
      ]);
    }
    store.event({ id, train: train.digest, summary: evaluationSummary(train, prepared.cases) });
    return evaluationSummary(train, prepared.cases);
  }
  async function repair(trial: Trial, step: Step) {
    const row = trial.train.results.find((r) => r.caseId === step.caseId);
    const turns = row?.modelTurns,
      index = step.turn ?? -1;
    if (!row || verified(row) || !Number.isSafeInteger(index) || !turns?.[index])
      return 'Choose a failed training case and a recorded generation turn.';
    let position = 0,
      drift = false;
    let reply: ModelTurn | undefined;
    let actualRequest: ModelTurnRequest | undefined;
    const trainingTurn: EvaluateOptions['trainingTurn'] = (_, request) => {
      const i = position++;
      if (i > index || drift) return;
      if (!turns[i] || !sameRequest(request, turns[i]!.request)) {
        drift = true;
        return;
      }
      if (i < index) return { replay: turns[i]!.reply };
      return {
        teacher: wrapDriver(teacher, {
          turn: async (...args) => {
            actualRequest = structuredClone(args[0]);
            reply = await teacher(...args);
            return reply;
          },
        }),
      };
    };
    const after = await evaluate(target(trial.student), {
      ...common,
      driver: trial.student.driver,
      candidate: trial.value,
      caseIds: [row.caseId],
      trainingTurn,
      capture: true,
    });
    const result = after.results[0]!;
    if (drift || !reply || !actualRequest)
      return 'Replay diverged before the intervention. Choose a different example.';
    if (!verified(result)) return { verified: false, feedback: trainingFeedback(prepared, after, base.components) };
    const group = training().find((c) => c.id === row.caseId)!.group;
    if (result.outcome.value !== undefined) demonstrations.set(row.caseId, result.outcome.value);
    corrections.push({
      caseId: row.caseId,
      group,
      turn: index,
      request: actualRequest,
      reply,
      before: trial.train.digest,
      after: after.digest,
    });
    return { verified: true, caseId: row.caseId, output: result.outcome.value, reply };
  }
  async function apply(step: Step, trial: Trial) {
    if (step.action === 'recall') {
      if (!memory || !step.query?.trim()) return 'Use a query with a configured memory.';
      const input = await memory.retrieveInput(step.query, signal);
      if (input === undefined || !(await admit(input))) return 'No eligible new exercise was found.';
      return attempt(trial.value, trial.student);
    }
    if (step.action === 'contrast') {
      if (step.input === undefined || !(await admit(step.input)))
        return 'Supply a distinct input accepted by the oracle.';
      return attempt(trial.value, trial.student);
    }
    if (step.action === 'repair') return repair(trial, step);
    if (step.action === 'fit') {
      const name = step.method ?? '';
      if (!Object.hasOwn(methods, name)) return 'Choose a registered fitting method.';
      const student = await methods[name]!.fit({
        objective,
        cases: training(),
        corrections: structuredClone(corrections),
        instructions: cloneData(trial.value),
        signal,
      });
      fitted.push(student);
      if (
        !student.identity?.id ||
        trials.some((t) => fingerprint(t.student.identity) === fingerprint(student.identity))
      )
        throw Error('Give each fitted executor a new identity including its release digest.');
      return attempt(trial.value, student);
    }
    const key = step.key ?? '',
      component = trial.value[key];
    if (!Object.hasOwn(trial.value, key) || !component) return 'Choose one of the editable keys.';
    const old = component.kind === 'lambda.instructions' ? component.template.segments : [component.text];
    let segments = step.segments;
    if (step.action === 'examples') {
      const rows = step.ids?.map((id) => training().find((c) => c.id === id && demonstrations.has(id)));
      if (!rows?.length || rows.some((r) => !r)) return 'Choose labeled training ids.';
      segments = [...old];
      segments[segments.length - 1] +=
        '\nExamples (input and expected result)\n' +
        rows.map((r) => canonical([r!.input, demonstrations.get(r!.id)])).join('\n');
    }
    if (!Array.isArray(segments) || segments.length !== old.length || segments.some((s) => typeof s !== 'string'))
      return 'Preserve the number of instruction segments.';
    const value: Candidate = {
      ...trial.value,
      [key]:
        component.kind === 'lambda.instructions'
          ? { ...component, template: { ...component.template, segments } }
          : { ...component, text: segments[0]! },
    };
    try {
      exportAdaptationPatch(candidateArtifact(prepared, value), base.program, original.identity, base.programRoot);
    } catch (e) {
      return String(e);
    }
    return attempt(value, trial.student);
  }
  function demonstrate(inputs: readonly unknown[]) {
    return exclusive('open', async () => {
      if (!oracle) throw Error('Declare a teaching oracle to label new examples.');
      let accepted = 0;
      for (const input of inputs) {
        gateway.reserve('proposals', 1, signal);
        if (await admit(input)) accepted++;
      }
      if (accepted && current) await attempt(current.value, current.student);
      return accepted;
    });
  }
  // A portable exercise bank carries no labels or replies. Recompute groups and labels locally.
  function reuse(path: string) {
    const bank = parseStrictJSON(readFileSync(path, 'utf8')) as { schema: string; inputs: unknown[]; digest: string };
    if (
      bank?.schema !== 'natlang.exercises/v1' ||
      !Array.isArray(bank.inputs) ||
      bank.digest !== fingerprint(bank.inputs)
    )
      throw Error('Use an intact exercise bank from an exported lesson.');
    return demonstrate(bank.inputs);
  }
  function practice(steps = base.suite.budget.maxProposals - gateway.ledger.proposals) {
    return exclusive('open', async () => {
      if (!Number.isSafeInteger(steps) || steps < 0) throw Error('Supply a nonnegative practice length.');
      if (!current) await attempt(baseline, original);
      for (let i = 0; i < steps; i++) {
        gateway.reserve('proposals', 1, signal);
        const trial = current!;
        const view = {
          objective,
          memory: !!memory,
          demonstrationIds: [...demonstrations.keys()],
          oracle: !!oracle,
          methods: Object.keys(methods),
          instructions: trial.value,
          history,
          cases: training(),
          feedback: trainingFeedback(prepared, trial.train, base.components),
          attempts: trial.train.results.map((r) => ({
            id: r.caseId,
            outcome: r.outcome,
            turns: r.modelTurns?.map((t) => t.reply) ?? [],
          })),
        };
        const step = (await runtime.run(() => decide(JSON.parse(JSON.stringify(view))))) as Step;
        const result = step.action === 'stop' ? null : await apply(step, trial);
        const event = JSON.parse(JSON.stringify({ step, result }));
        history.push(event);
        store.event({ action: step.action, digest: fingerprint(event) });
        if (step.action === 'stop') break;
      }
      return evaluationSummary(current!.train, prepared.cases);
    });
  }
  function examine() {
    return exclusive('open', async () => {
      phase = 'frozen';
      gateway.protect({});
      if (!current) throw Error('Run practice before examining a lesson.');
      store.write('frozen.json', { suite: prepared.suiteHash, candidates: trials.map((t) => t.id) });
      const policy = base.suite.selection;
      const measure = (t: Trial, split: 'validation' | 'test') =>
        evaluate(target(t.student), { ...common, driver: t.student.driver, candidate: t.value, split });
      const first = trials[0]!;
      // Compare on the same exercises, including ones discovered after an earlier edit.
      for (const trial of trials) {
        const missing = training()
          .filter((c) => !trial.train.results.some((r) => r.caseId === c.id))
          .map((c) => c.id);
        if (!missing.length) continue;
        const extra = await evaluate(target(trial.student), {
          ...common,
          driver: trial.student.driver,
          candidate: trial.value,
          caseIds: missing,
        });
        trial.train = summarize([...trial.train.results, ...extra.results]);
      }
      const baselineValidation = await measure(first, 'validation');
      const scored = (t: Trial, validation: EvaluationBatch): SearchCandidate => ({
        id: t.id,
        value: t.value,
        train: t.train,
        parents: [],
        validation,
      });
      let best = first,
        validation = baselineValidation;
      const comparisons = [];
      for (const t of trials.slice(1)) {
        const lost = first.train.results
          .filter(verified)
          .filter((r) => !t.train.results.some((n) => n.caseId === r.caseId && verified(n)));
        if (lost.length) {
          comparisons.push({ id: t.id, lostPracticeCases: lost.length, digest: t.train.digest });
          continue;
        }
        const result = await measure(t, 'validation');
        const covered = descriptors.every(
          (d) =>
            fingerprint(t.value[d.key]) === fingerprint(d.baseline) ||
            (result.results.some((r) => r.coverage.includes(d.key)) &&
              (d.kind !== 'program.guidance' ||
                base.program.components.every(
                  (c) => c.kind !== 'lambda.instructions' || result.results.some((r) => r.coverage.includes(c.key)),
                ))),
        );
        comparisons.push({
          id: t.id,
          covered,
          summary: evaluationSummary(result, prepared.cases),
          digest: result.digest,
        });
        if (
          covered &&
          noLoss(baselineValidation, result) &&
          meanBetter(scored(t, result), scored(best, validation), policy)
        ) {
          best = t;
          validation = result;
        }
      }
      const before = best === first ? null : await measure(first, 'test');
      const test = before ? await measure(best, 'test') : null;
      gateway.check(signal);
      const passed = !!test && !!before && selectionEligible(scored(best, test), policy) && noLoss(before, test);
      const summary = (b: EvaluationBatch | null) => b && { ...evaluationSummary(b, prepared.cases), digest: b.digest };
      const evidence = {
        passed,
        disposition: passed
          ? 'approved'
          : test
            ? 'failed-test'
            : trials.length === 1
              ? 'no-change'
              : 'no-eligible-improvement',
        baseline: summary(baselineValidation),
        validation: summary(validation),
        comparisons,
        baselineTest: summary(before),
        test: summary(test),
        ledger: gateway.snapshot(),
        manifest: fingerprint(manifest),
        steps: history.map((h) => h.step.action),
        verifiedCorrections: corrections.length,
      };
      store.write('report.json', evidence);
      if (options.exportTraining) {
        const inputs = training().map((c) => c.input);
        store.write('exercises.json', { schema: 'natlang.exercises/v1', inputs, digest: fingerprint(inputs) });
        store.write('practice.json', {
          schema: 'natlang.practice/v1',
          manifest,
          history,
          training: training(),
          corrections: JSON.parse(JSON.stringify(corrections)),
        });
      }
      if (passed) {
        const artifact = candidateArtifact(target(best.student), best.value, runId);
        artifact.provenance = { ...artifact.provenance, strategy: 'teaching', engine: manifest.schema, seed, evidence };
        artifact.digest = artifactDigest(artifact);
        bindAdaptation(artifact, base.program, best.student.identity);
        selected = immutable(artifact);
        phase = 'approved';
      }
      return evidence;
    });
  }
  function publish() {
    return exclusive('approved', async () => {
      signal?.throwIfAborted();
      store.write('selected.json', selected!);
      phase = 'published';
      return selected!;
    });
  }
  async function close() {
    if (busy) throw Error('Finish the pending operation before closing the lesson.');
    if (phase === 'closed') return;
    phase = 'closed';
    try {
      await Promise.all(fitted.map((s) => s.close?.()));
    } finally {
      runtime.close();
      store.close();
    }
  }
  return {
    directory: store.directory,
    review: () => cloneData(history),
    demonstrate,
    reuse,
    practice,
    examine,
    publish,
    close,
  };
}
