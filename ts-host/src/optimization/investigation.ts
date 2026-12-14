import { mkdirSync, readFileSync, readdirSync, writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cloneData, fingerprint, immutable } from '../adaptation/identity.js';
import { AUTHORED_IMPROVER } from '../improvement/authored-source.js';
import { formatDiagnostics } from '../compiler/project.js';
import * as nodeRuntime from '../platform/node.js';
import type { ModelDriver } from '../runtime/runtime.js';
import type { BudgetLimits, EvaluationCase } from '../evaluation/types.js';
import { UsageGateway } from '../evaluation/usage.js';
import { pairedGroupCI } from './pareto.js';
import { checkExperiment, type RecordedTrial } from './interventions.js';
import { cognition } from './cognition.js';

export function compileAlternatives(files: Record<string, string>, patches: Record<string, Record<string, string>>) {
  return Object.fromEntries(
    Object.entries(patches).map(([name, patch]) => {
      const sources = { ...files, ...patch };
      const build = nodeRuntime.compileVirtualProject({ files: sources }, nodeRuntime, {
        target: 'node',
        runtimeSpecifiers: ['@natlang/node'],
      });
      if (!build.ok) throw Error(name + ' ' + formatDiagnostics(build.diagnostics));
      return [name, { digest: fingerprint(sources), load: build.require }];
    }),
  );
}

type Practice = EvaluationCase & { changes: readonly string[] };
type Observation = Pick<RecordedTrial, 'caseId' | 'group' | 'checks' | 'digest'> & { elapsedMs: number };
function validate(cases: readonly Practice[], rows: readonly Observation[]) {
  const byId = new Map(rows.map((r) => [r.caseId, r]));
  if (
    !cases.length ||
    rows.length !== cases.length ||
    byId.size !== cases.length ||
    new Set(cases.map((c) => c.id)).size !== cases.length ||
    cases.some((c) => c.split !== 'train' || byId.get(c.id)?.group !== c.group)
  )
    throw Error('Use exactly one observation for each registered training case.');
  for (const r of rows) checkExperiment(r.checks);
  return byId;
}
export function summarizeTrials(cases: readonly Practice[], trials: readonly RecordedTrial[]) {
  for (const { digest, ...body } of trials) {
    if (fingerprint(body) !== digest || body.steps.some((s) => s.origin !== 'observed'))
      throw Error('Use original observed trials for comparison. Keep interventions separate.');
  }
  const rows = trials.map(({ caseId, group, checks, digest, steps }) => ({
    caseId,
    group,
    checks,
    digest,
    elapsedMs: steps.reduce((s, x) => s + x.elapsedMs, 0),
  }));
  const byId = validate(cases, rows);
  const boundaries = [];
  for (const c of cases) {
    const row = byId.get(c.id)!;
    for (const [gate, passed] of Object.entries(row.checks)) {
      if (passed) continue;
      const simpler = cases.filter(
        (x) =>
          x.group === c.group && x.changes.length < c.changes.length && x.changes.every((t) => c.changes.includes(t)),
      );
      if (simpler.some((x) => byId.get(x.id)!.checks[gate] === false)) continue;
      boundaries.push({
        gate,
        id: c.id,
        group: c.group,
        changes: c.changes,
        controls: simpler.filter((x) => byId.get(x.id)!.checks[gate]).map((x) => x.id),
      });
    }
  }
  return {
    rows,
    passed: rows.filter((r) => checkExperiment(r.checks)).length,
    total: rows.length,
    boundaries,
    elapsedMs: rows.reduce((s, r) => s + r.elapsedMs, 0),
  };
}
export function compareTrials(
  cases: readonly Practice[],
  baseline: readonly Observation[],
  candidate: readonly Observation[],
) {
  const a = validate(cases, baseline),
    b = validate(cases, candidate);
  const changes = cases.map(({ id: caseId }) => {
    const old = a.get(caseId)!.checks,
      next = b.get(caseId)!.checks;
    if (fingerprint(Object.keys(old).sort()) !== fingerprint(Object.keys(next).sort()))
      throw Error('Use identical checks for paired comparisons.');
    return {
      caseId,
      delta: Number(checkExperiment(next)) - Number(checkExperiment(old)),
      changed: Object.keys(old)
        .filter((k) => old[k] !== next[k])
        .map((gate) => ({ gate, passed: next[gate] })),
    };
  });
  return {
    total: changes.length,
    recovered: changes.filter((x) => x.delta > 0).length,
    regressed: changes.filter((x) => x.delta < 0).length,
    interval: pairedGroupCI(changes, cases),
    changes: changes.filter((x) => x.changed.length),
  };
}

type Prediction = { experiment: string; prediction: string; disproof: string; reason: string };
type Entry = {
  application: string;
  binding: string;
  choice: Prediction;
  summary: ReturnType<typeof summarizeTrials>;
  spend: ReturnType<UsageGateway['snapshot']>;
};
function read(dir: string) {
  return readdirSync(dir)
    .filter((x) => /^[a-f0-9]{64}\.json$/.test(x))
    .sort()
    .map((file) => {
      const e = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Entry;
      if (fingerprint(e) + '.json' !== file) throw Error('Restore the original investigation receipt.');
      return e;
    });
}
function append(dir: string, entry: Entry) {
  const path = join(dir, randomUUID() + '.tmp');
  writeFileSync(path, JSON.stringify(entry), { flag: 'wx', mode: 0o600 });
  try {
    linkSync(path, join(dir, fingerprint(entry) + '.json'));
  } finally {
    unlinkSync(path);
  }
}
export function investigate<C extends Practice>(options: {
  directory: string;
  goal: string;
  application: string;
  identity: Record<string, unknown>;
  cases: readonly C[];
  budget: BudgetLimits;
  baseline?: string;
  strategist: ModelDriver;
  student: ModelDriver;
  experiments: Record<string, (driver: ModelDriver, c: C) => Promise<RecordedTrial>>;
}) {
  const { directory, application, identity, goal, experiments } = options;
  const cases = cloneData(options.cases);
  const baseline = options.baseline ?? Object.keys(experiments)[0];
  if (!baseline || !Object.hasOwn(experiments, baseline)) throw Error('Register a baseline experiment.');
  if (!Object.keys(identity).length)
    throw Error('Bind the experiment to the program, model and scoring configuration.');
  if (!cases.length || cases.some((c) => c.split !== 'train') || new Set(cases.map((c) => c.id)).size !== cases.length)
    throw Error('Supply unique training cases.');
  const inventory = cognition().inventory;
  const source = AUTHORED_IMPROVER['investigate.nl']!;
  const binding = fingerprint({
    application,
    identity,
    goal,
    cases,
    inventory,
    source,
    names: Object.keys(experiments),
    budget: options.budget,
    baseline,
  });
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  function inventoryReport() {
    const entries = read(directory),
      completed = entries.filter((x) => x.binding === binding);
    const available = !completed.length
      ? [baseline]
      : Object.keys(experiments).filter((name) => !completed.some((x) => x.choice.experiment === name));
    const prior = entries
      .filter((x) => x.binding !== binding)
      .map((e) => ({
        application: e.application,
        experiment: e.choice.experiment,
        passed: e.summary.passed,
        total: e.summary.total,
        usage: e.spend.usage,
      }));
    const reference = completed.find((e) => e.choice.experiment === baseline);
    const eligible = reference
      ? completed.filter(
          (e) =>
            !compareTrials(cases, reference.summary.rows, e.summary.rows).changes.some((x) =>
              x.changed.some((g) => !g.passed),
            ),
        )
      : [];
    const calls = (e: Entry, role: 'executor' | 'reflection') => e.spend.roles?.[role]?.modelCalls ?? 0;
    const frontier = eligible.filter(
      (a) =>
        !eligible.some(
          (b) =>
            b.summary.passed >= a.summary.passed &&
            calls(b, 'executor') <= calls(a, 'executor') &&
            calls(b, 'reflection') <= calls(a, 'reflection') &&
            (b.summary.passed > a.summary.passed ||
              calls(b, 'executor') < calls(a, 'executor') ||
              calls(b, 'reflection') < calls(a, 'reflection')),
        ),
    );
    return { available, completed, prior, frontier: frontier.map((e) => e.choice.experiment) };
  }
  function curriculum(name: string) {
    const row = inventoryReport().completed.find((e) => e.choice.experiment === name);
    if (!row) throw Error('Measure that experiment before requesting a curriculum.');
    const examples = new Set(row.summary.boundaries.flatMap((b) => [b.id, ...b.controls]));
    return cases.filter((c) => examples.has(c.id)).map((c) => cloneData(c));
  }
  async function next() {
    const { available, completed, prior } = inventoryReport();
    if (!available.length) return null;
    const gateway = new UsageGateway(options.budget);
    gateway.reserve('proposals');
    const runtime = nodeRuntime.createNatlangRuntime({
      model: { driver: gateway.driver(options.strategist, 'reflection') },
      calls: false,
    });
    const select = nodeRuntime.loadVirtualNatlang({ 'investigate.nl': source }, 'investigate.nl');
    try {
      const choice = (await runtime.run(() =>
        select(
          goal,
          inventory.map((i) => i.name),
          available,
          completed.map(({ choice, summary, spend }) => ({
            usage: spend.roles,
            choice,
            boundaries: summary.boundaries,
            passed: summary.passed,
            total: summary.total,
          })),
          prior,
        ),
      )) as Prediction;
      if (!available.includes(choice.experiment)) throw Error('Choose an available experiment.');
      const trials = [];
      const driver = gateway.driver(options.student, 'executor');
      for (const c of cases) {
        gateway.reserve('rollouts');
        trials.push(await experiments[choice.experiment]!(driver, cloneData(c)));
      }
      const summary = summarizeTrials(cases, trials);
      const entry = { application, binding, choice, summary, spend: gateway.snapshot() };
      const comparisons = completed.map((e) => ({
        against: e.choice.experiment,
        ...compareTrials(cases, e.summary.rows, summary.rows),
      }));
      append(directory, entry);
      return immutable({ entry, comparisons });
    } finally {
      runtime.close();
    }
  }
  return { inventory: inventoryReport, curriculum, next };
}
