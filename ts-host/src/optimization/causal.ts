import { cloneData, canonical, fingerprint } from '../adaptation/identity.js';
import type { Candidate, ExecutorIdentity } from '../adaptation/types.js';
import { evaluate } from '../evaluation/runner.js';
import type { EvaluationBatch, EvaluationCase, EvaluationResult, PreparedSuite } from '../evaluation/types.js';
import { UsageGateway } from '../evaluation/usage.js';
import type { InvocationTrace, ModelDriver, NatlangRuntimeOptions } from '../runtime/runtime.js';

export type BoundaryUnitCase = {
  caseId: string;
  component: string;
  callId: string;
  inputs: unknown;
  signature: string;
  teacherOutput: unknown;
  studentOutput: unknown;
  brokeTask: boolean;
};

export type ComponentAttribution = {
  component: string;
  coveredFailedCases: number;
  /** Teacher-down ablation: how many teacher-passing tasks broke when ONLY this component ran on the student. */
  ablationBreaks: number;
  /** Student-up rescue: how many student-failing tasks passed when ONLY this component ran on the teacher. */
  studentUpRescues: number;
  /** Combined leverage score favoring components that both break teacher runs and rescue student runs. */
  leverageScore: number;
  /** Exact typed function-boundary cases extracted from teacher-down ablation. */
  boundaryCases: readonly BoundaryUnitCase[];
};

export type PairRescueAttribution = {
  components: readonly [string, string];
  tasksRescued: number;
  rescuedCaseIds: readonly string[];
};

export type PackageAttribution = {
  pkg: string;
  components: readonly string[];
  coveredFailedCases: number;
  ablationBreaks: number;
  studentUpRescues: number;
  leverageScore: number;
};

export type CausalDiagnosisReport = {
  schema: 'natlang.causal-diagnosis/v1';
  totalEvaluated: number;
  studentPassed: number;
  studentFailed: number;
  /** Cases where the student failed AND the frontier teacher passed (true local-capability gap). */
  teacherPassingFailedCases: readonly string[];
  /** Cases where BOTH the student and frontier teacher failed (program design, missing info, or oracle issue). */
  designOrOracleGaps: readonly string[];
  /** Ranked per-component bidirectional attribution. */
  components: readonly ComponentAttribution[];
  /** Optional package-level bidirectional attribution when `groupByPackage` is provided. */
  packages?: readonly PackageAttribution[];
  /** Joint rescues for multi-component AND-gate failures where single-component swaps rescued fewer tasks. */
  pairRescues: readonly PairRescueAttribution[];
  /** Suggested top leverage targets in priority order. */
  recommendedTargets: readonly string[];
  /** Extracted typed per-function unit cases ready for isolated tuning, probing, or verification. */
  boundaryUnitCases: readonly BoundaryUnitCase[];
};

export type CausalResetPhase =
  | 'student'
  | 'teacher'
  | 'ablation'
  | 'rescue'
  | 'pair'
  | 'package-ablation'
  | 'package-rescue';

export type DiagnoseCausalOptions = {
  weights?: import('../evaluation/types.js').EvaluationWeights;
  student: ModelDriver;
  teacher: ModelDriver;
  teacherIdentity?: ExecutorIdentity;
  candidate?: Candidate;
  /** Optional already-measured student batch on the training split to avoid redundant rollouts. */
  studentBatch?: EvaluationBatch;
  /** Optional subset of training case IDs to diagnose (defaults to all training cases). */
  caseIds?: readonly string[];
  /** Maximum number of culprit pairs to test when AND-gate failures are detected (default all unresolved pairs). */
  maxPairChecks?: number;
  /**
   * Resettable-world hook invoked before each counterfactual pass (`teacher`, `ablation`, `rescue`, `pair`,
   * `package-ablation`, `package-rescue`). Ensures stateful sandboxes (containers, git worktrees, DBs) start
   * from an identical clean snapshot rather than relying on non-counterfactual service replay.
   */
  resetWorld?: (caseIds: readonly string[], phase: CausalResetPhase) => Promise<void> | void;
  /** Optional mapper from component key to mounted package name for package-level causal swaps. */
  groupByPackage?: (component: string) => string | undefined;
  seed?: number;
  runId?: string;
  signal?: AbortSignal;
  judge?: ModelDriver;
  decisionModel?: NatlangRuntimeOptions['decisionModel'];
  gateway?: UsageGateway;
};

const isVerified = (r: EvaluationResult): boolean =>
  r.status === 'scored' && r.outcome.kind === 'returned' && r.quality === 1 && Object.values(r.gates).every(Boolean);

function componentTraces(result: EvaluationResult, component: string): InvocationTrace[] {
  return result.traces.filter((tr) => tr.adaptation?.component === component);
}

/**
 * Function-level bidirectional causal attribution over the authored Natlang call graph.
 *
 * 1. Envelope check: separates cases where the teacher passes (`teacherPassingFailedCases`) from
 *    cases where both student and teacher fail (`designOrOracleGaps`).
 * 2. Teacher-down ablation: runs the teacher everywhere except one authored component on the
 *    student, exposing every non-student-ready function even under multi-component AND-gates
 *    and extracting typed per-function boundary unit cases.
 * 3. Student-up rescue: runs the student everywhere except one culprit component on the teacher
 *    (plus automatic minimal-pair fallback for AND-gates) to prove end-to-end rescue leverage.
 */
export async function diagnoseCausal(
  prepared: PreparedSuite,
  options: DiagnoseCausalOptions,
): Promise<CausalDiagnosisReport> {
  const trainCases = prepared.cases.filter((c) => c.split === 'train');
  const requestedIds = options.caseIds ? [...options.caseIds] : trainCases.map((c) => c.id);
  const trainSet = new Set(trainCases.map((c) => c.id));
  if (!requestedIds.length || requestedIds.some((id) => !trainSet.has(id))) {
    throw new Error('Causal diagnosis requires training cases.');
  }

  const common = {
    weights: options.weights,
    seed: options.seed ?? 0,
    runId: options.runId,
    signal: options.signal,
    judge: options.judge,
    decisionModel: options.decisionModel,
    gateway: options.gateway,
    calls: false as const,
  };
  const routingHasDecisions =
    typeof options.student.decide === 'function' || typeof options.teacher.decide === 'function';

  const reset = async (ids: readonly string[], phase: CausalResetPhase) => {
    if (options.resetWorld) await options.resetWorld(ids, phase);
  };

  // 1. Student baseline on requested training cases
  let studentBatch: EvaluationBatch;
  if (options.studentBatch && requestedIds.every((id) => options.studentBatch!.results.some((r) => r.caseId === id))) {
    studentBatch = options.studentBatch;
  } else {
    await reset(requestedIds, 'student');
    studentBatch = await evaluate(prepared, {
      ...common,
      driver: options.student,
      candidate: options.candidate,
      caseIds: requestedIds,
    });
  }

  const studentByCase = new Map(studentBatch.results.map((r) => [r.caseId, r]));
  const failedIds = requestedIds.filter((id) => {
    const row = studentByCase.get(id);
    return row ? !isVerified(row) : false;
  });

  if (!failedIds.length) {
    return {
      schema: 'natlang.causal-diagnosis/v1',
      totalEvaluated: requestedIds.length,
      studentPassed: requestedIds.length,
      studentFailed: 0,
      teacherPassingFailedCases: [],
      designOrOracleGaps: [],
      components: [],
      pairRescues: [],
      recommendedTargets: [],
      boundaryUnitCases: [],
    };
  }

  // 2. Teacher envelope check on student-failing cases (routed via componentRouting as reflection)
  await reset(failedIds, 'teacher');
  const teacherBatch = await evaluate(prepared, {
    ...common,
    driver: options.student,
    candidate: options.candidate,
    caseIds: failedIds,
    routingHasDecisions,
    componentRouting: () => ({ driver: options.teacher, role: 'reflection' }),
  });

  const teacherByCase = new Map(teacherBatch.results.map((r) => [r.caseId, r]));
  const teacherPassingFailedCases: string[] = [];
  const designOrOracleGaps: string[] = [];
  for (const id of failedIds) {
    const tr = teacherByCase.get(id);
    if (tr && isVerified(tr)) teacherPassingFailedCases.push(id);
    else designOrOracleGaps.push(id);
  }

  if (!teacherPassingFailedCases.length) {
    return {
      schema: 'natlang.causal-diagnosis/v1',
      totalEvaluated: requestedIds.length,
      studentPassed: requestedIds.length - failedIds.length,
      studentFailed: failedIds.length,
      teacherPassingFailedCases: [],
      designOrOracleGaps,
      components: [],
      pairRescues: [],
      recommendedTargets: [],
      boundaryUnitCases: [],
    };
  }

  // Collect covered authored lambda components across teacher & student traces
  const lambdaKeys = new Set(
    prepared.program.components
      .filter((c) => c.kind === 'lambda.instructions' && prepared.components.includes(c.key))
      .map((c) => c.key),
  );
  const coveredSet = new Set<string>();
  for (const id of teacherPassingFailedCases) {
    for (const r of [teacherByCase.get(id), studentByCase.get(id)]) {
      if (!r) continue;
      for (const k of r.coverage) {
        if (lambdaKeys.has(k)) coveredSet.add(k);
      }
    }
  }
  const coveredComponents = [...coveredSet].sort();

  const solvedByOne = new Set<string>();
  const attributions: ComponentAttribution[] = [];
  const allBoundaryCases: BoundaryUnitCase[] = [];

  for (const component of coveredComponents) {
    const coveredFailed = teacherPassingFailedCases.filter((id) => {
      const tr = teacherByCase.get(id);
      const sr = studentByCase.get(id);
      return Boolean(tr?.coverage.includes(component) || sr?.coverage.includes(component));
    });
    if (!coveredFailed.length) continue;

    // 3a. Teacher-down ablation: teacher everywhere EXCEPT `component` uses student
    await reset(coveredFailed, 'ablation');
    const ablationBatch = await evaluate(prepared, {
      ...common,
      driver: options.student,
      candidate: options.candidate,
      caseIds: coveredFailed,
      routingHasDecisions,
      componentRouting: (meta) =>
        meta.component === component
          ? { driver: options.student, role: 'executor' }
          : { driver: options.teacher, role: 'reflection' },
    });

    let ablationBreaks = 0;
    const boundaryCases: BoundaryUnitCase[] = [];
    for (const ablRow of ablationBatch.results) {
      const brokeTask = !isVerified(ablRow);
      if (brokeTask) ablationBreaks++;
      const tRow = teacherByCase.get(ablRow.caseId);
      const tTraces = tRow ? componentTraces(tRow, component) : [];
      const sTraces = componentTraces(ablRow, component);
      // Match actual calls by named arguments. Different branches can reorder or skip calls.
      const unmatched = [...sTraces];
      for (const trace of tTraces) {
        const tB = trace.boundary;
        if (!tB) continue;
        const index = unmatched.findIndex((t) => t.boundary && canonical(t.boundary.inputs) === canonical(tB.inputs));
        if (index < 0) continue;
        const sB = unmatched.splice(index, 1)[0]!.boundary!;
        const unitCase: BoundaryUnitCase = {
          caseId: ablRow.caseId,
          component,
          callId: trace.callId,
          signature: tB.signature,
          inputs: tB.inputs,
          teacherOutput: tB.output,
          studentOutput: sB.output,
          brokeTask,
        };
        if (brokeTask || canonical(tB.output) !== canonical(sB.output)) {
          boundaryCases.push(unitCase);
          allBoundaryCases.push(unitCase);
        }
      }
    }

    // 3b. Student-up rescue: student everywhere EXCEPT `component` uses teacher
    await reset(coveredFailed, 'rescue');
    const rescueBatch = await evaluate(prepared, {
      ...common,
      driver: options.student,
      candidate: options.candidate,
      caseIds: coveredFailed,
      routingHasDecisions,
      componentRouting: (meta) =>
        meta.component === component
          ? { driver: options.teacher, role: 'reflection' }
          : { driver: options.student, role: 'executor' },
    });

    let studentUpRescues = 0;
    for (const resRow of rescueBatch.results) {
      if (isVerified(resRow)) {
        studentUpRescues++;
        solvedByOne.add(resRow.caseId);
      }
    }

    // Weight teacher-down breaks and student-up rescues equally so AND-gate culprits stay high-ranked
    const leverageScore = Number(
      ((ablationBreaks + studentUpRescues) / Math.max(1, 2 * coveredFailed.length)).toFixed(4),
    );
    attributions.push({
      component,
      coveredFailedCases: coveredFailed.length,
      ablationBreaks,
      studentUpRescues,
      leverageScore,
      boundaryCases,
    });
  }

  attributions.sort(
    (a, b) =>
      b.leverageScore - a.leverageScore ||
      b.ablationBreaks - a.ablationBreaks ||
      b.studentUpRescues - a.studentUpRescues ||
      a.component.localeCompare(b.component),
  );

  // 4. Automatic AND-gate pair rescue when >= 2 components break teacher runs but single rescues miss tasks
  const pairRescues: PairRescueAttribution[] = [];
  const culprits = attributions.filter((a) => a.ablationBreaks > 0);
  const unresolved = teacherPassingFailedCases.filter((id) => !solvedByOne.has(id));
  const maxPairChecks = options.maxPairChecks ?? (culprits.length * (culprits.length - 1)) / 2;
  if (culprits.length >= 2 && unresolved.length && maxPairChecks > 0) {
    let checked = 0;
    for (let i = 0; i < culprits.length && checked < maxPairChecks; i++) {
      for (let j = i + 1; j < culprits.length && checked < maxPairChecks; j++) {
        const pair: [string, string] = [culprits[i]!.component, culprits[j]!.component];
        checked++;
        const pairSet = new Set<string>(pair);
        await reset(unresolved, 'pair');
        const pairBatch = await evaluate(prepared, {
          ...common,
          driver: options.student,
          candidate: options.candidate,
          caseIds: unresolved,
          routingHasDecisions,
          componentRouting: (meta) =>
            meta.component && pairSet.has(meta.component)
              ? { driver: options.teacher, role: 'reflection' }
              : { driver: options.student, role: 'executor' },
        });
        const rescuedCaseIds = pairBatch.results.filter(isVerified).map((r) => r.caseId);
        if (rescuedCaseIds.length) {
          pairRescues.push({
            components: pair,
            tasksRescued: rescuedCaseIds.length,
            rescuedCaseIds,
          });
        }
      }
    }
    pairRescues.sort((a, b) => b.tasksRescued - a.tasksRescued);
  }

  let packageAttributions: PackageAttribution[] | undefined;
  if (options.groupByPackage) {
    const byPkg = new Map<string, string[]>();
    for (const component of coveredComponents) {
      const pkg = options.groupByPackage(component);
      if (!pkg) continue;
      const list = byPkg.get(pkg) ?? [];
      list.push(component);
      byPkg.set(pkg, list);
    }
    packageAttributions = [];
    for (const [pkg, comps] of byPkg.entries()) {
      const compSet = new Set(comps);
      const coveredFailed = teacherPassingFailedCases.filter((id) => {
        const tr = teacherByCase.get(id);
        const sr = studentByCase.get(id);
        return comps.some((c) => Boolean(tr?.coverage.includes(c) || sr?.coverage.includes(c)));
      });
      if (!coveredFailed.length) continue;

      await reset(coveredFailed, 'package-ablation');
      const pkgAbl = await evaluate(prepared, {
        ...common,
        driver: options.student,
        candidate: options.candidate,
        caseIds: coveredFailed,
        routingHasDecisions,
        componentRouting: (meta) =>
          meta.component && compSet.has(meta.component)
            ? { driver: options.student, role: 'executor' }
            : { driver: options.teacher, role: 'reflection' },
      });
      const ablationBreaks = pkgAbl.results.filter((r) => !isVerified(r)).length;

      await reset(coveredFailed, 'package-rescue');
      const pkgRes = await evaluate(prepared, {
        ...common,
        driver: options.student,
        candidate: options.candidate,
        caseIds: coveredFailed,
        routingHasDecisions,
        componentRouting: (meta) =>
          meta.component && compSet.has(meta.component)
            ? { driver: options.teacher, role: 'reflection' }
            : { driver: options.student, role: 'executor' },
      });
      const studentUpRescues = pkgRes.results.filter(isVerified).length;
      const leverageScore = Number(
        ((ablationBreaks + studentUpRescues) / Math.max(1, 2 * coveredFailed.length)).toFixed(4),
      );
      packageAttributions.push({
        pkg,
        components: [...comps].sort(),
        coveredFailedCases: coveredFailed.length,
        ablationBreaks,
        studentUpRescues,
        leverageScore,
      });
    }
    packageAttributions.sort(
      (a, b) =>
        b.leverageScore - a.leverageScore
        || b.ablationBreaks - a.ablationBreaks
        || b.studentUpRescues - a.studentUpRescues
        || a.pkg.localeCompare(b.pkg),
    );
  }

  const recommendedTargets = attributions
    .filter((a) => a.ablationBreaks > 0 || a.studentUpRescues > 0)
    .map((a) => a.component);

  return {
    schema: 'natlang.causal-diagnosis/v1',
    totalEvaluated: requestedIds.length,
    studentPassed: requestedIds.length - failedIds.length,
    studentFailed: failedIds.length,
    teacherPassingFailedCases,
    designOrOracleGaps,
    components: attributions,
    ...(packageAttributions ? { packages: packageAttributions } : {}),
    pairRescues,
    recommendedTargets,
    boundaryUnitCases: allBoundaryCases,
  };
}

export type LocalPerturbation = {
  changes?: readonly string[];
  label: string;
  input: unknown;
  /** Default true: expects the same output/observation as the unperturbed input. Set false for role-reversals where output MUST change. */
  expectSame?: boolean;
  /** Optional custom invariance predicate `(baseResult, perturbedResult) => boolean`. */
  invariant?: (base: EvaluationResult, perturbed: EvaluationResult) => boolean;
};

export type InvarianceViolation = {
  baseCaseId: string;
  label: string;
  perturbedInput: unknown;
  expectSame: boolean;
  baseOutput: unknown;
  perturbedOutput: unknown;
};

export type SelfDisagreement = {
  caseId: string;
  input: unknown;
  distinctOutputs: readonly unknown[];
  agreementRate: number;
};

type ProbeStatus = 'passed' | 'failed' | 'unavailable';
export type LocalProbeReport = {
  reviewEvidence?: readonly { baseCaseId: string; label?: string; evidence: unknown }[];
  baselines?: readonly { caseId: string; status: ProbeStatus; failedGates: string[] }[];
  contrasts?: readonly {
    baseCaseId: string;
    label: string;
    changes: readonly string[];
    status: ProbeStatus;
    failedGates: string[];
  }[];
  schema: 'natlang.local-probe/v1';
  frontierCallsSpent: number;
  studentRolloutsSpent: number;
  invarianceViolations: readonly InvarianceViolation[];
  selfDisagreements: readonly SelfDisagreement[];
  /** Prioritized high-information inputs discovered at zero frontier cost. */
  boundaryInputs: readonly { input: unknown; reason: string; baseCaseId: string }[];
};

export type ProbeLocalWeaknessesOptions = {
  /** Opt in to sharing selected JSON from failed training outcomes with the developer guide. */
  describeFailure?: (c: EvaluationCase, value: unknown) => unknown;
  weights?: import('../evaluation/types.js').EvaluationWeights;
  student: ModelDriver;
  candidate?: Candidate;
  /** Optional training subset to probe (defaults to all training cases). */
  caseIds?: readonly string[];
  /** Optional already-measured student baseline batch to reuse without re-running replicate 0. */
  studentBatch?: EvaluationBatch;
  /** Metamorphic / invariance perturbations generated locally from each training case. */
  perturb?: (testCase: EvaluationCase) => readonly LocalPerturbation[];
  /** Compare the decision or observable effect rather than incidental wording. */
  project?: (result: EvaluationResult) => unknown;
  /** Number of local replicates for sampled self-disagreement probing (default 2; set 1 to skip multi-sample). */
  replicates?: number;
  seed?: number;
  runId?: string;
  signal?: AbortSignal;
  judge?: ModelDriver;
  decisionModel?: NatlangRuntimeOptions['decisionModel'];
  gateway?: UsageGateway;
};

/**
 * Zero-teacher-cost local weakness discovery.
 *
 * Exploits cheap local student rollouts to find:
 * 1. Metamorphic / invariance violations (e.g., role-swap failures, paraphrase flips, distractor sensitivity), and
 * 2. Sampled self-disagreement across repeated local rollouts.
 * Spends zero frontier teacher calls.
 */
export async function probeLocalWeaknesses(
  prepared: PreparedSuite,
  options: ProbeLocalWeaknessesOptions,
): Promise<LocalProbeReport> {
  const trainCases = prepared.cases.filter((c) => c.split === 'train');
  const requestedIds = options.caseIds ? [...options.caseIds] : trainCases.map((c) => c.id);
  const selectedCases = trainCases.filter((c) => requestedIds.includes(c.id));
  if (!selectedCases.length || selectedCases.length !== requestedIds.length) {
    throw new Error('Local weakness probing requires at least one training case.');
  }

  const common = {
    weights: options.weights,
    seed: options.seed ?? 0,
    runId: options.runId,
    signal: options.signal,
    judge: options.judge,
    decisionModel: options.decisionModel,
    gateway: options.gateway,
    calls: false as const,
  };

  const gateway = (common.gateway ??= new UsageGateway(prepared.suite.budget));
  const judgeBefore = gateway.ledger.roles?.judge?.modelCalls ?? 0;
  const project =
    options.project ??
    ((r: EvaluationResult) =>
      r.outcome.kind === 'returned' ? (r.outcome.value ?? null) : { threw: r.outcome.error?.message ?? 'error' });
  let studentRolloutsSpent = 0;

  // 1. Baseline replicate 0
  const baseBatch =
    options.studentBatch && requestedIds.every((id) => options.studentBatch!.results.some((r) => r.caseId === id))
      ? options.studentBatch
      : await evaluate(prepared, {
          ...common,
          driver: options.student,
          candidate: options.candidate,
          caseIds: requestedIds,
          replicate: 0,
        });
  if (baseBatch !== options.studentBatch) studentRolloutsSpent += baseBatch.results.length;
  const baseById = new Map(baseBatch.results.map((r) => [r.caseId, r]));

  // 2. Sampled self-consistency across additional local replicates
  const replicates = options.replicates ?? 2;
  if (!Number.isSafeInteger(replicates) || replicates < 1) throw Error('Use a positive integer replicate count.');
  const outputsByCase = new Map<string, EvaluationResult[]>();
  for (const id of requestedIds) {
    const r0 = baseById.get(id);
    if (r0) outputsByCase.set(id, [r0]);
  }
  for (let rep = 1; rep < replicates; rep++) {
    const batch = await evaluate(prepared, {
      ...common,
      driver: options.student,
      candidate: options.candidate,
      caseIds: requestedIds,
      replicate: rep,
    });
    studentRolloutsSpent += batch.results.length;
    for (const r of batch.results) {
      outputsByCase.get(r.caseId)?.push(r);
    }
  }

  const available = (row: EvaluationResult) => row.status === 'scored' && row.outcome.kind === 'returned';
  const failedGates = (row: EvaluationResult) => Object.keys(row.gates).filter((key) => !row.gates[key]);
  const selfDisagreements: SelfDisagreement[] = [];
  for (const tc of selectedCases) {
    const runs = (outputsByCase.get(tc.id) ?? []).filter(available);
    if (runs.length < 2) continue;
    const counts = new Map<string, { value: unknown; count: number }>();
    for (const run of runs) {
      const val = project(run);
      const key = canonical(val ?? null);
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { value: cloneData(val ?? null), count: 1 });
    }
    if (counts.size > 1) {
      const top = Math.max(...[...counts.values()].map((c) => c.count));
      selfDisagreements.push({
        caseId: tc.id,
        input: cloneData(tc.input),
        distinctOutputs: [...counts.values()].map((c) => c.value),
        agreementRate: Number((top / runs.length).toFixed(4)),
      });
    }
  }
  selfDisagreements.sort((a, b) => a.agreementRate - b.agreementRate || a.caseId.localeCompare(b.caseId));

  const baselines = baseBatch.results
    .filter((r) => requestedIds.includes(r.caseId))
    .map((r) => ({
      caseId: r.caseId,
      failedGates: failedGates(r),
      status: (!available(r)
        ? 'unavailable'
        : Object.values(r.gates).every(Boolean) && r.quality === 1
          ? 'passed'
          : 'failed') as ProbeStatus,
    }));
  const reviewEvidence: NonNullable<LocalProbeReport['reviewEvidence']>[number][] = [];
  function describe(baseCaseId: string, c: EvaluationCase, r: EvaluationResult, label?: string) {
    if (!options.describeFailure || c.split !== 'train' || r.split !== 'train') return;
    const evidence = options.describeFailure(cloneData(c), cloneData(r.outcome.value ?? null));
    if (evidence !== undefined)
      reviewEvidence.push({ baseCaseId, ...(label === undefined ? {} : { label }), evidence: cloneData(evidence) });
  }
  if (options.describeFailure) {
    for (const entry of baselines) {
      if (entry.status !== 'failed') continue;
      const c = selectedCases.find((c) => c.id === entry.caseId);
      const r = baseById.get(entry.caseId);
      if (c && r) describe(c.id, c, r);
    }
  }
  const contrasts: NonNullable<LocalProbeReport['contrasts']>[number][] = [];
  // 3. Metamorphic / invariance perturbations (local student only!)
  const invarianceViolations: InvarianceViolation[] = [];
  if (options.perturb) {
    const held = prepared.cases.filter((c) => c.split !== 'train');
    const protectedInputs = new Set(held.map((c) => fingerprint(c.input)));
    const protectedGroups = new Set(held.map((c) => c.group));
    const oracle = prepared.suite.teaching?.oracle;
    const pertCases: EvaluationCase[] = [];
    const seen = new Set(prepared.cases.map((c) => fingerprint(c.input)));
    const pertMeta = new Map<string, { base: EvaluationCase; spec: LocalPerturbation; fork: EvaluationCase }>();
    for (const tc of selectedCases) {
      const specs = options.perturb(tc);
      for (let i = 0; i < specs.length; i++) {
        const spec = specs[i]!;
        const hash = fingerprint(spec.input);
        if (protectedInputs.has(hash) || seen.has(hash)) continue;
        seen.add(hash);
        const group = oracle ? oracle.group(spec.input) : tc.group;
        if (!group || protectedGroups.has(group)) continue;
        const pid = `probe:${tc.id}:${i}:${fingerprint(spec.input).slice(0, 8)}`;
        pertCases.push({
          id: pid,
          split: 'train',
          group,
          input: cloneData(spec.input),
          ...(oracle
            ? { expected: await oracle.expected(spec.input) }
            : tc.expected === undefined
              ? {}
              : { expected: tc.expected }),
        });
        pertMeta.set(pid, { base: tc, spec, fork: pertCases.at(-1)! });
      }
    }
    if (pertCases.length) {
      const probeSuite: PreparedSuite = {
        ...prepared,
        cases: [...prepared.cases, ...pertCases],
        suiteHash: fingerprint({ base: prepared.suiteHash, probe: pertCases.map((c) => c.id) }),
      };
      const pertBatch = await evaluate(probeSuite, {
        ...common,
        driver: options.student,
        candidate: options.candidate,
        caseIds: pertCases.map((c) => c.id),
      });
      studentRolloutsSpent += pertBatch.results.length;
      for (const pRow of pertBatch.results) {
        const info = pertMeta.get(pRow.caseId);
        if (!info) continue;
        const bRow = baseById.get(info.base.id);
        if (!bRow) continue;
        const record = (status: ProbeStatus) =>
          contrasts.push({
            baseCaseId: info.base.id,
            label: info.spec.label,
            changes: info.spec.changes ?? [],
            failedGates: failedGates(pRow),
            status,
          });
        if (!available(bRow) || !available(pRow)) {
          record('unavailable');
          continue;
        }
        const expectSame = info.spec.expectSame !== false;
        const bOut = project(bRow);
        const pOut = project(pRow);
        const ok = info.spec.invariant
          ? info.spec.invariant(bRow, pRow)
          : expectSame
            ? canonical(bOut ?? null) === canonical(pOut ?? null)
            : canonical(bOut ?? null) !== canonical(pOut ?? null);
        record(ok ? 'passed' : 'failed');
        if (!ok) {
          describe(info.base.id, info.fork, pRow, info.spec.label);
          invarianceViolations.push({
            baseCaseId: info.base.id,
            label: info.spec.label,
            perturbedInput: cloneData(info.spec.input),
            expectSame,
            baseOutput: cloneData(bOut ?? null),
            perturbedOutput: cloneData(pOut ?? null),
          });
        }
      }
    }
  }

  const boundaryInputs: { input: unknown; reason: string; baseCaseId: string }[] = [];
  const seenInputs = new Set<string>();
  for (const v of invarianceViolations) {
    const h = fingerprint(v.perturbedInput);
    if (seenInputs.has(h)) continue;
    seenInputs.add(h);
    boundaryInputs.push({
      input: v.perturbedInput,
      reason: `failed postcondition (${v.label})`,
      baseCaseId: v.baseCaseId,
    });
  }
  for (const d of selfDisagreements) {
    const h = fingerprint(d.input);
    if (seenInputs.has(h)) continue;
    seenInputs.add(h);
    boundaryInputs.push({
      input: d.input,
      reason: `local self-disagreement (agreement ${d.agreementRate}, ${d.distinctOutputs.length} distinct outputs)`,
      baseCaseId: d.caseId,
    });
  }

  return {
    schema: 'natlang.local-probe/v1',
    baselines,
    contrasts,
    ...(options.describeFailure ? { reviewEvidence } : {}),
    frontierCallsSpent: (gateway.ledger.roles?.judge?.modelCalls ?? 0) - judgeBefore,
    studentRolloutsSpent,
    invarianceViolations,
    selfDisagreements,
    boundaryInputs,
  };
}

export type CausalCulpritKind = 'action' | 'turn' | 'procedure' | 'milestone' | 'kb';

export type CausalCulpritEntry = {
  rank: number;
  kind: CausalCulpritKind;
  label: string;
  turnIndex?: number;
  detail: string;
  score: number;
};

export type FailedAttemptCausalInput = {
  taskId?: string;
  actions?: readonly unknown[];
  trajectory?: readonly Record<string, unknown>[];
  executionGraph?: readonly Record<string, unknown>[];
  calledProcedures?: readonly string[];
  appliedKbIds?: readonly string[];
  milestones?: readonly { name?: string; status?: string; detail?: string }[];
  traceSummary?: string;
  failureMode?: string;
  verifierSummary?: string;
  verifierStderr?: string;
  maxCulprits?: number;
};

export type FailedAttemptCausalSummary = {
  schema: 'natlang.attempt-causal-attribution/v1';
  culprits: CausalCulpritEntry[];
  firstFailureTurn?: number;
  failedActionCount: number;
  totalActionCount: number;
  summary: string;
};

function compactDiagLine(raw: unknown, maxChars = 160): string {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return s.length <= maxChars ? s : `${s.slice(0, maxChars - 1)}…`;
}

/**
 * Zero-throw, zero-LLM-cost causal culprit attribution for a single failed evolution attempt.
 *
 * Inspects failing actions, trajectory turns/tool errors, called procedures, unreached milestones,
 * and injected KB records to produce a compact ranked culprit summary for the Architect's diagnosis prompt.
 */
export function attributeFailedAttemptCausal(input: FailedAttemptCausalInput): FailedAttemptCausalSummary {
  try {
    const actions = Array.isArray(input.actions) ? input.actions : [];
    const trajectory = Array.isArray(input.trajectory) ? input.trajectory : [];
    const milestones = Array.isArray(input.milestones) ? input.milestones : [];
    const maxCulprits = Math.max(1, Math.min(8, Math.floor(input.maxCulprits ?? 5)));

    const rawCulprits: Array<Omit<CausalCulpritEntry, 'rank'>> = [];
    let failedActionCount = 0;
    let firstFailureTurn: number | undefined;
    const repeatedToolFailures = new Map<string, number>();

    for (let i = 0; i < actions.length; i++) {
      const item = actions[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as { tool?: unknown; ok?: unknown; args?: unknown };
      if (rec.ok !== false) continue;
      failedActionCount += 1;
      const tool = typeof rec.tool === 'string' && rec.tool ? rec.tool : 'action';
      const argsObj = rec.args && typeof rec.args === 'object' ? (rec.args as Record<string, unknown>) : {};
      const cmdOrPath =
        typeof argsObj.command === 'string'
          ? compactDiagLine(argsObj.command, 80)
          : typeof argsObj.relPath === 'string'
            ? compactDiagLine(argsObj.relPath, 80)
            : '';
      const errDetail =
        typeof argsObj.error === 'string'
          ? compactDiagLine(argsObj.error, 140)
          : typeof argsObj.stderr === 'string'
            ? compactDiagLine(argsObj.stderr, 140)
            : typeof argsObj.exitCode === 'number'
              ? `exitCode=${argsObj.exitCode}`
              : 'failed';
      const key = `${tool}:${cmdOrPath || errDetail.slice(0, 40)}`;
      const count = (repeatedToolFailures.get(key) ?? 0) + 1;
      repeatedToolFailures.set(key, count);
      const isFirst = failedActionCount === 1;
      const isEvalErr = tool === 'eval';
      const score = Number(((isFirst ? 0.95 : 0.7) + (isEvalErr ? 0.15 : 0) + Math.min(0.3, (count - 1) * 0.15)).toFixed(3));
      const detail = [cmdOrPath ? `target=${cmdOrPath}` : '', errDetail, count > 1 ? `(${count}x)` : '']
        .filter(Boolean)
        .join(' | ');
      rawCulprits.push({
        kind: 'action',
        label: `${tool}#${i + 1}`,
        turnIndex: i + 1,
        detail: compactDiagLine(detail, 170),
        score,
      });
    }

    for (let t = 0; t < trajectory.length; t++) {
      const turn = trajectory[t];
      if (!turn || typeof turn !== 'object') continue;
      const ctx = Array.isArray(turn.context) ? (turn.context as Array<{ role?: string; content?: unknown }>) : [];
      const assistant = turn.assistant as { calls?: Array<{ tool?: string; arguments?: unknown }> } | undefined;
      const toolNames = Array.isArray(assistant?.calls)
        ? assistant!.calls.map((c) => (typeof c?.tool === 'string' ? c.tool : '')).filter(Boolean)
        : [];
      for (const msg of ctx) {
        if (!msg || msg.role !== 'tool') continue;
        const text = typeof msg.content === 'string' ? msg.content : '';
        if (!text) continue;
        if (/(?:Error:|exitCode["']?\s*[:=]\s*[1-9]|unbound-name|typescript-syntax|Loop detected|blocked|ENOENT|Permission denied)/i.test(text)) {
          if (firstFailureTurn === undefined) firstFailureTurn = t + 1;
          rawCulprits.push({
            kind: 'turn',
            label: `turn ${t + 1}${toolNames.length ? ` (${toolNames.slice(0, 2).join(',')})` : ''}`,
            turnIndex: t + 1,
            detail: compactDiagLine(text, 160),
            score: t === 0 ? 0.85 : 0.75,
          });
          break;
        }
      }
    }

    if (firstFailureTurn === undefined && failedActionCount > 0) {
      const firstFailIdx = actions.findIndex((a) => Boolean(a && typeof a === 'object' && (a as { ok?: unknown }).ok === false));
      if (firstFailIdx >= 0) firstFailureTurn = firstFailIdx + 1;
    }

    for (const m of milestones) {
      if (m && typeof m.name === 'string' && m.status && m.status !== 'reached') {
        rawCulprits.push({
          kind: 'milestone',
          label: `milestone:${m.name}`,
          detail: `status=${m.status}${m.detail ? ` (${compactDiagLine(m.detail, 100)})` : ''}`,
          score: 0.65,
        });
      }
    }

    if (input.calledProcedures?.length) {
      rawCulprits.push({
        kind: 'procedure',
        label: `procedures(${input.calledProcedures.slice(0, 4).join(', ')})`,
        detail: `Invoked during failing attempt (${input.calledProcedures.length} total)`,
        score: 0.55,
      });
    }

    if (input.appliedKbIds?.length) {
      rawCulprits.push({
        kind: 'kb',
        label: `kb(${input.appliedKbIds.slice(0, 4).join(', ')})`,
        detail: 'Injected KB records did not prevent failure; inspect/refine if incomplete or misleading',
        score: 0.5,
      });
    }

    if (rawCulprits.length === 0 && (input.failureMode || input.verifierSummary || input.verifierStderr)) {
      rawCulprits.push({
        kind: 'turn',
        label: 'attempt-outcome',
        detail: compactDiagLine(input.failureMode || input.verifierStderr || input.verifierSummary || 'failed attempt', 170),
        score: 0.6,
      });
    }

    // Deduplicate by (kind, label, detail prefix) and keep top-ranked culprits.
    const seen = new Set<string>();
    const ranked = rawCulprits
      .sort((a, b) => b.score - a.score || (a.turnIndex ?? 999) - (b.turnIndex ?? 999) || a.label.localeCompare(b.label))
      .filter((c) => {
        const key = `${c.kind}:${c.label}:${c.detail.slice(0, 48)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, maxCulprits)
      .map((c, idx) => ({ rank: idx + 1, ...c }));

    const header =
      `Causal culprit attribution (${failedActionCount}/${actions.length} failed actions` +
      `${firstFailureTurn !== undefined ? `, first failure at step/turn ${firstFailureTurn}` : ''}):`;
    const lines = ranked.map(
      (c) => `  ${c.rank}. [${c.kind}] ${c.label}: ${c.detail}`,
    );
    const summary = lines.length ? `${header}\n${lines.join('\n')}` : `${header} no failing actions recorded.`;

    return {
      schema: 'natlang.attempt-causal-attribution/v1',
      culprits: ranked,
      ...(firstFailureTurn !== undefined ? { firstFailureTurn } : {}),
      failedActionCount,
      totalActionCount: actions.length,
      summary: summary.slice(0, 900),
    };
  } catch {
    return {
      schema: 'natlang.attempt-causal-attribution/v1',
      culprits: [],
      failedActionCount: 0,
      totalActionCount: 0,
      summary: 'Causal culprit attribution unavailable for this attempt.',
    };
  }
}
