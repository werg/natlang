import { cloneData, fingerprint } from '../adaptation/identity.js';
import type { Candidate, ExecutorIdentity } from '../adaptation/types.js';
import type { PreparedSuite } from '../evaluation/types.js';
import { UsageGateway } from '../evaluation/usage.js';
import { AUTHORED_IMPROVER } from '../improvement/authored-source.js';
import { createNatlangRuntime } from '../platform/node.js';
import type { ModelDriver } from '../runtime/runtime.js';
import { loadVirtualNatlang } from '../runtime/virtual-project.js';
import type { CausalDiagnosisReport, LocalProbeReport, ProbeLocalWeaknessesOptions } from './causal.js';
import type { InterventionKind, ParetoEntry } from './pareto.js';
import {
  listSkillBundles,
  matchSkillBundles,
  packageSkillBundle,
  saveSkillBundle,
  screenSkillTransfer,
  type SkillBundle,
  type SkillBundleContract,
  type SkillBundleMatch,
  type SkillTransferScreenResult,
} from './skill-bundles.js';
import { teach, type TeachingMethod, type TeachingOptions, type TeachingStudent } from './teaching.js';

export type CampaignMove =
  | 'diagnose'
  | 'probe'
  | 'transfer'
  | 'memory-probe'
  | 'practice'
  | 'refactor'
  | 'fit'
  | 'compress'
  | 'confirm'
  | 'stop';

export type CampaignDecision = {
  move: CampaignMove;
  reason: string;
  method?: string;
  bundleId?: string;
  steps?: number;
};

export type AdaptCampaignOptions = Omit<TeachingOptions, 'teacher' | 'teacherIdentity'> & {
  /** Frontier strategist/teacher model driving campaign decisions and causal swaps. */
  strategist: ModelDriver;
  strategistIdentity: ExecutorIdentity;
  /** Optional local metamorphic/invariance perturbations for zero-teacher-cost probing. */
  perturb?: ProbeLocalWeaknessesOptions['perturb'];
  /** Local consistency replicates for `probe()` (default 2). */
  probeReplicates?: number;
  /** Optional directory or explicit list of cross-application typed skill bundles to match & screen. */
  skillBundleIndexDir?: string;
  skillBundles?: readonly SkillBundle[];
  /** Contract/tag query used to match candidate cross-application skill bundles. */
  skillQuery?: { inputShape?: string; outputShape?: string; tags?: readonly string[]; limit?: number };
  /** Max local training cases used to screen a transferred skill bundle (default 8). */
  transferScreenCases?: number;
  /** Default number of micro-steps per `practice` move (default 2). */
  practiceStepsPerMove?: number;
};

const VALID_MOVES: ReadonlySet<CampaignMove> = new Set([
  'diagnose',
  'probe',
  'transfer',
  'memory-probe',
  'practice',
  'refactor',
  'fit',
  'compress',
  'confirm',
  'stop',
]);

/**
 * Executable Natlang-native adaptation strategist (`plans/ADAPTATION_CAMPAIGN_DECOMPOSITION.md`).
 *
 * Wraps the crisp primitives (`diagnose`, `probe`, `transfer`, `experiment`, `pareto`, `confirm`,
 * `publish`, `exportSkillBundle`) behind a natural-language campaign strategist (`adaptCampaign.nl`)
 * bounded by crisp verifiers and a shared budget gateway.
 */
export function adapt(prepared: PreparedSuite, options: AdaptCampaignOptions) {
  const lesson = teach(prepared, {
    ...options,
    teacher: options.strategist,
    teacherIdentity: options.strategistIdentity,
  });

  const methods: Readonly<Record<string, TeachingMethod>> = options.methods ?? {};
  const availableMethods = Object.keys(methods);
  const loadedBundles: SkillBundle[] = [
    ...(options.skillBundles ?? []),
    ...(options.skillBundleIndexDir ? listSkillBundles(options.skillBundleIndexDir) : []),
  ];
  const matchedBundles: SkillBundleMatch[] =
    loadedBundles.length && options.skillQuery
      ? matchSkillBundles(loadedBundles, options.skillQuery)
      : loadedBundles.map((bundle) => ({ bundle, score: 1, matchedTags: [], contractMatched: false }));

  const campaignSource = (AUTHORED_IMPROVER as Record<string, string>)['adaptCampaign.nl'];
  const strategistGateway = new UsageGateway(prepared.suite.budget);
  const strategistFn = campaignSource
    ? loadVirtualNatlang({ 'adaptCampaign.nl': campaignSource }, 'adaptCampaign.nl')
    : null;
  const strategistRuntime = createNatlangRuntime({
    model: { driver: strategistGateway.driver(options.strategist, 'reflection', options.signal) },
    calls: false,
    signal: options.signal,
  });

  let causalReport: CausalDiagnosisReport | null = null;
  let probeReport: LocalProbeReport | null = null;
  let confirmedReport: Awaited<ReturnType<typeof lesson.examine>> | null = null;
  const transferResults: SkillTransferScreenResult[] = [];
  const triedMethods = new Set<string>();
  const campaignHistory: { decision: CampaignDecision; outcome: unknown }[] = [];

  async function diagnose(opts?: { caseIds?: readonly string[]; maxPairChecks?: number }) {
    causalReport = await lesson.diagnose(opts);
    return causalReport;
  }

  async function probe(opts?: Pick<ProbeLocalWeaknessesOptions, 'caseIds' | 'perturb' | 'replicates'>) {
    probeReport = await lesson.probe({
      caseIds: opts?.caseIds,
      perturb: opts?.perturb ?? options.perturb,
      replicates: opts?.replicates ?? options.probeReplicates,
    });
    return probeReport;
  }

  async function transfer(bundleId?: string): Promise<SkillTransferScreenResult | null> {
    const match = bundleId
      ? matchedBundles.find((m) => m.bundle.id === bundleId)
      : matchedBundles.find((m) => !transferResults.some((r) => r.bundleId === m.bundle.id));
    if (!match) return null;
    const screen = await screenSkillTransfer(prepared, match.bundle, {
      student: options.student,
      studentIdentity: prepared.suite.executorIdentity,
      maxCases: options.transferScreenCases ?? 8,
      seed: options.seed,
      signal: options.signal,
      judge: options.judge,
      decisionModel: options.decisionModel,
    });
    transferResults.push(screen);
    if (screen.accepted && screen.student) {
      await lesson.registerCandidate({
        label: `skill-transfer:${match.bundle.id}`,
        interventionKind: 'skill-transfer',
        student: screen.student,
        meta: {
          bundleId: match.bundle.id,
          bundleDigest: match.bundle.digest,
          pairedDelta: screen.pairedDelta,
        },
      });
    }
    return screen;
  }

  async function runMethod(name: string, fallbackKind: InterventionKind) {
    const method = methods[name];
    if (!method) {
      throw new Error(`Adaptation method ${name} is not registered. Available: ${availableMethods.join(', ') || 'none'}.`);
    }
    triedMethods.add(name);
    const t0 = Date.now();
    const descriptors = prepared.program.components.filter((d) => prepared.components.includes(d.key));
    const baselineCandidate: Candidate = Object.fromEntries(descriptors.map((d) => [d.key, d.baseline]));
    const student: TeachingStudent = await method.fit({
      objective: options.objective ?? prepared.suite.teaching?.objective ?? '',
      cases: prepared.cases.filter((c) => c.split === 'train'),
      corrections: [],
      instructions: baselineCandidate,
      causal: causalReport,
      signal: options.signal,
    });
    const trainingMs = Date.now() - t0;
    return lesson.registerCandidate({
      label: `${method.interventionKind ?? fallbackKind}:${name}`,
      interventionKind: method.interventionKind ?? fallbackKind,
      student,
      trainingMs,
      meta: student.meta,
    });
  }

  async function experiment(spec: {
    kind: 'memory-probe' | 'practice' | 'refactor' | 'fit' | 'compress';
    method?: string;
    steps?: number;
  }) {
    if (spec.kind === 'practice') {
      return lesson.practice(spec.steps ?? options.practiceStepsPerMove ?? 2);
    }
    if (spec.kind === 'memory-probe') {
      return runMethod(spec.method ?? 'memory-probe', 'memory-probe');
    }
    if (spec.kind === 'refactor') {
      return runMethod(spec.method ?? 'structural-refactor', 'structural');
    }
    if (spec.kind === 'compress') {
      const target =
        spec.method ??
        (availableMethods.includes('crisp-promote')
          ? 'crisp-promote'
          : availableMethods.includes('decision-compile')
            ? 'decision-compile'
            : '');
      return runMethod(target, 'crisp-promote');
    }
    const fitTarget =
      spec.method ??
      availableMethods.find((m) => !['memory-probe', 'structural-refactor', 'decision-compile', 'crisp-promote'].includes(m)) ??
      availableMethods[0] ??
      '';
    return runMethod(fitTarget, 'fit');
  }

  async function confirm() {
    confirmedReport = await lesson.examine();
    return confirmedReport;
  }

  async function run(maxRounds = 6) {
    if (!strategistFn) {
      throw new Error('adaptCampaign.nl is not bundled in AUTHORED_IMPROVER; rebuild with bundle-improver.mjs.');
    }
    for (let round = 0; round < maxRounds; round++) {
      const view = {
        objective: options.objective ?? prepared.suite.teaching?.objective ?? '',
        remainingRounds: maxRounds - round,
        availableMethods,
        hasPerturbations: Boolean(options.perturb),
        matchedBundleIds: matchedBundles.map((m) => m.bundle.id),
        causalDone: causalReport !== null,
        probeDone: probeReport !== null,
        transferredBundleIds: transferResults.map((r) => r.bundleId),
        triedMethods: [...triedMethods].sort(),
        ...(causalReport
          ? {
              causal: {
                recommendedTargets: causalReport.recommendedTargets,
                designOrOracleGaps: causalReport.designOrOracleGaps,
                components: causalReport.components.map((c) => ({
                  component: c.component,
                  ablationBreaks: c.ablationBreaks,
                  studentUpRescues: c.studentUpRescues,
                  leverageScore: c.leverageScore,
                })),
                pairRescues: causalReport.pairRescues,
              },
            }
          : {}),
        ...(probeReport
          ? {
              probe: {
                invarianceViolations: probeReport.invarianceViolations.length,
                selfDisagreements: probeReport.selfDisagreements.length,
                boundaryInputs: probeReport.boundaryInputs.length,
              },
            }
          : {}),
        pareto: lesson.pareto(),
        history: campaignHistory.map((h) => ({ move: h.decision.move, reason: h.decision.reason })),
      };

      const rawDecision = (await strategistRuntime.run(() =>
        strategistFn(JSON.parse(JSON.stringify(view))),
      )) as CampaignDecision;
      const move = VALID_MOVES.has(rawDecision?.move) ? rawDecision.move : 'stop';
      const decision: CampaignDecision = { ...rawDecision, move };

      let outcome: unknown = null;
      if (move === 'stop') {
        campaignHistory.push({ decision, outcome: 'stopped' });
        break;
      } else if (move === 'diagnose') {
        outcome = await diagnose();
      } else if (move === 'probe') {
        outcome = await probe();
      } else if (move === 'transfer') {
        outcome = await transfer(decision.bundleId);
      } else if (move === 'memory-probe') {
        outcome = availableMethods.includes(decision.method ?? 'memory-probe')
          ? await experiment({ kind: 'memory-probe', method: decision.method })
          : { skipped: 'memory-probe method not registered' };
      } else if (move === 'practice') {
        outcome = await experiment({ kind: 'practice', steps: decision.steps });
      } else if (move === 'refactor') {
        outcome = availableMethods.includes(decision.method ?? 'structural-refactor')
          ? await experiment({ kind: 'refactor', method: decision.method })
          : { skipped: 'structural-refactor method not registered' };
      } else if (move === 'fit') {
        outcome = availableMethods.length
          ? await experiment({ kind: 'fit', method: decision.method })
          : { skipped: 'no fitting method registered' };
      } else if (move === 'compress') {
        const compMethod =
          decision.method ??
          (availableMethods.includes('crisp-promote')
            ? 'crisp-promote'
            : availableMethods.includes('decision-compile')
              ? 'decision-compile'
              : undefined);
        outcome = compMethod && availableMethods.includes(compMethod)
          ? await experiment({ kind: 'compress', method: compMethod })
          : { skipped: 'no compression method registered' };
      } else if (move === 'confirm') {
        outcome = await confirm();
        campaignHistory.push({ decision, outcome });
        break;
      }
      campaignHistory.push({ decision, outcome });
    }

    return {
      directory: lesson.directory,
      causal: causalReport,
      probe: probeReport,
      transfers: transferResults,
      pareto: lesson.pareto(),
      paretoTable: lesson.paretoTable(),
      confirmed: confirmedReport,
      history: cloneData(campaignHistory),
      strategistDigest: fingerprint({ moves: campaignHistory.map((h) => h.decision.move) }),
    };
  }

  function exportSkillBundle(spec: {
    id: string;
    name: string;
    contract: SkillBundleContract;
    instructionGuidance?: string;
    indexDir?: string;
  }): { bundle: SkillBundle; path?: string } {
    const entries: readonly ParetoEntry[] = lesson.pareto();
    const base = entries.find((e) => e.interventionKind === 'baseline');
    const best = entries.reduce<ParetoEntry | undefined>(
      (acc, e) => (!acc || e.quality > acc.quality ? e : acc),
      undefined,
    );
    const verifiedLift = best && base ? Number((best.quality - base.quality).toFixed(4)) : 0;
    const bundle = packageSkillBundle({
      id: spec.id,
      name: spec.name,
      contract: spec.contract,
      contrastInputs: probeReport?.boundaryInputs.map((b) => b.input) ?? [],
      payload: {
        ...(spec.instructionGuidance ? { instructionGuidance: spec.instructionGuidance } : {}),
      },
      sourceEvidence: {
        originApp: prepared.program.id,
        verifiedLift,
        regressions: best?.regressions ?? 0,
      },
    });
    const outDir = spec.indexDir ?? options.skillBundleIndexDir;
    const path = outDir ? saveSkillBundle(outDir, bundle) : undefined;
    return { bundle, ...(path ? { path } : {}) };
  }

  async function close() {
    try {
      await lesson.close();
    } finally {
      strategistRuntime.close();
    }
  }

  return {
    directory: lesson.directory,
    diagnose,
    probe,
    transfer,
    experiment,
    demonstrate: lesson.demonstrate,
    reuse: lesson.reuse,
    registerCandidate: lesson.registerCandidate,
    pareto: lesson.pareto,
    paretoTable: lesson.paretoTable,
    confirm,
    publish: lesson.publish,
    exportSkillBundle,
    run,
    close,
  };
}
