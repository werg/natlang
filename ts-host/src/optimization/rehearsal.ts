import { canonical, cloneData, fingerprint, immutable } from '../adaptation/identity.js';
import type { EvaluationCase, EvaluationResult, Split } from '../evaluation/types.js';
import type { LocalProbeReport, LocalPerturbation } from './causal.js';

export type RehearsalFamily<S> = {
  group: string;
  split: Split;
  snapshot: S;
  /** Independent axes are crossed in declaration order. Choices on one axis are mutually exclusive. */
  axes?: Record<string, Record<string, (state: S) => void>>;
  /** Exclude combinations that cannot arise in this world. */
  legal?: (state: S) => boolean;
};

/** One view per decision. State is private to the application, labels to the evaluator. */
export function defineRehearsal<S, I, E>(spec: {
  identity: string;
  families: readonly RehearsalFamily<S>[];
  observe(state: S): I;
  expected(state: S): E;
  project(result: EvaluationResult): unknown;
  target(expected: E): unknown;
  slices?(state: S): string[];
}) {
  type Row = EvaluationCase<I, E> & { expected: E; changes: string[] };
  const observations = new Map<string, Row>();
  const groups = new Set<string>();
  const rows: Row[] = [];
  for (const family of spec.families) {
    const { group, split } = family;
    if (!group.trim() || groups.has(group)) throw Error('Give each source family one unique group and split.');
    groups.add(group);
    const axes = Object.entries(family.axes ?? {});
    function visit(state: S, index: number, changes: string[]) {
      const axis = axes[index];
      if (axis) {
        visit(state, index + 1, changes);
        for (const [choice, apply] of Object.entries(axis[1])) {
          const fork = structuredClone(state);
          apply(fork);
          visit(fork, index + 1, [...changes, axis[0] + '=' + choice]);
        }
        return;
      }
      if (family.legal && !family.legal(structuredClone(state))) {
        if (!changes.length) throw Error('Start each family from a legal snapshot.');
        return;
      }
      const input = cloneData(spec.observe(structuredClone(state)));
      const key = fingerprint(input);
      if (observations.has(key))
        throw Error('Two scenes give the same observation. Merge them or represent uncertainty.');
      const id = fingerprint({ group, changes, input, identity: spec.identity });
      const row = {
        id,
        group,
        split,
        changes,
        input,
        expected: immutable(cloneData(spec.expected(structuredClone(state)))),
        slices: [...(spec.slices?.(structuredClone(state)) ?? []), ...changes],
      };
      rows.push(row);
      observations.set(key, row);
    }
    visit(structuredClone(family.snapshot), 0, []);
  }
  function lookup(input: unknown) {
    const row = observations.get(fingerprint(input));
    if (row?.split !== 'train') throw Error('Choose a registered training observation.');
    return row;
  }
  const training = rows.filter((r) => r.split === 'train');
  const variants = training.filter((r) => r.changes.length);
  const cases = rows
    .filter((r) => r.split !== 'train' || !r.changes.length)
    .map(({ changes, ...row }) => cloneData(row));
  const oracle = {
    identity: spec.identity,
    group: (input: unknown) => {
      const row = observations.get(fingerprint(input));
      if (!row) throw Error('Choose a registered observation.');
      return row.group;
    },
    expected: async (input: unknown) => cloneData(lookup(input).expected),
  };
  function perturb(c: EvaluationCase): LocalPerturbation[] {
    if (c.split !== 'train') return [];
    const base = lookup(c.input);
    if (base.changes.length || c.group !== base.group) return [];
    return variants
      .filter((r) => r.group === base.group)
      .map((row) => {
        const target = canonical(spec.target(row.expected));
        return {
          label: row.id,
          input: cloneData(row.input),
          changes: [...row.changes],
          expectSame: target === canonical(spec.target(base.expected)),
          invariant: (_, after) =>
            canonical(spec.project(after) ?? null) === target && Object.values(after.gates).every(Boolean),
        };
      });
  }
  /** Reproduce one training case plus its lawful simpler variants without disclosing labels to the runner. */
  async function replay<T>(id: string, execute: (input: I) => Promise<T>, observe: (result: T) => unknown) {
    const row = training.find((r) => r.id === id);
    if (!row) throw Error('Choose a training case from preview().');
    const family = training.filter(
      (r) => r.group === row.group && r.changes.every((change) => row.changes.includes(change)),
    );
    const attempts = [];
    for (const test of family.sort((a, b) => a.changes.length - b.changes.length)) {
      const expected = spec.target(test.expected);
      const actual = observe(await execute(cloneData(test.input)));
      attempts.push({
        id: test.id,
        changes: [...test.changes],
        expected,
        actual,
        passed: canonical(expected) === canonical(actual),
      });
    }
    return attempts;
  }
  function report(probe: LocalProbeReport) {
    const results = new Map(probe.contrasts?.map((c) => [c.label, c]));
    const outcomes = training.map((row) => {
      const result = row.changes.length ? results.get(row.id) : probe.baselines?.find((b) => b.caseId === row.id);
      return {
        id: row.id,
        group: row.group,
        changes: [...row.changes],
        status: result?.status ?? 'skipped',
        failedGates: result?.failedGates ?? [],
      };
    });
    const failures = outcomes.filter((r) => r.status === 'failed');
    const minimal = failures.filter(
      (r) =>
        !failures.some(
          (s) =>
            s.group === r.group &&
            s.changes.length < r.changes.length &&
            s.changes.every((change) => r.changes.includes(change)),
        ),
    );
    const counts = (subset: typeof outcomes) =>
      Object.fromEntries(
        ['passed', 'failed', 'unavailable', 'skipped'].map((status) => [
          status,
          subset.filter((r) => r.status === status).length,
        ]),
      );
    return {
      total: counts(outcomes),
      byChange: Object.fromEntries(
        [...new Set(outcomes.flatMap((r) => r.changes))].map((change) => [
          change,
          counts(outcomes.filter((r) => r.changes.includes(change))),
        ]),
      ),
      minimal,
      outcomes,
    };
  }
  return {
    cases,
    oracle,
    perturb,
    project: spec.project,
    report,
    replay,
    training: () => training.map((r) => cloneData(r)),
    preview: () => training.map(({ id, group, changes }) => ({ id, group, changes: [...changes] })),
  };
}
