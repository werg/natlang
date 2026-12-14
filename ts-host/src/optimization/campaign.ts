import { cloneData, fingerprint } from '../adaptation/identity.js';
import type { AdaptationArtifact, ExecutorIdentity } from '../adaptation/types.js';
import type { PreparedSuite } from '../evaluation/types.js';
import { UsageGateway } from '../evaluation/usage.js';
import { AUTHORED_IMPROVER } from '../improvement/authored-source.js';
import { createNatlangRuntime } from '../platform/node.js';
import type { ModelDriver } from '../runtime/runtime.js';
import { loadVirtualNatlang } from '../runtime/virtual-project.js';
import type { CausalDiagnosisReport, LocalProbeReport, ProbeLocalWeaknessesOptions } from './causal.js';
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
import { guide } from './guide.js';
import { teach, type TeachingMethod, type TeachingOptions } from './teaching.js';

export type CampaignMove =
  | 'diagnose'
  | 'probe'
  | 'curriculum'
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
  exercises?: number[];
};

export type AdaptCampaignOptions = Omit<TeachingOptions, 'teacher' | 'teacherIdentity'> & {
  /** Frontier strategist/teacher model driving campaign decisions and causal swaps. */
  strategist: ModelDriver;
  strategistIdentity: ExecutorIdentity;
  /** Optional local metamorphic/invariance perturbations for zero-teacher-cost probing. */
  perturb?: ProbeLocalWeaknessesOptions['perturb'];
  /** Local consistency replicates for `probe()` (default 2). */
  probeReplicates?: number;
  project?: ProbeLocalWeaknessesOptions['project'];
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
  'curriculum',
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
  const gateway = new UsageGateway(prepared.suite.budget);
  const lesson = teach(
    prepared,
    {
      ...options,
      teacher: options.strategist,
      teacherIdentity: options.strategistIdentity,
    },
    gateway,
  );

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

  const compatible = matchedBundles.filter(
    ({ bundle }) =>
      !bundle.payload.instruction ||
      prepared.program.components.filter(
        (c) =>
          prepared.components.includes(c.key) &&
          c.kind === 'lambda.instructions' &&
          c.contractHash === bundle.payload.instruction!.contractHash,
      ).length === 1,
  );
  let published: AdaptationArtifact | undefined;
  async function publish() {
    published = await lesson.publish();
    return published;
  }

  const campaignSource = (AUTHORED_IMPROVER as Record<string, string>)['adaptCampaign.nl'];

  const strategistFn = campaignSource
    ? loadVirtualNatlang({ 'adaptCampaign.nl': campaignSource }, 'adaptCampaign.nl')
    : null;
  const strategistRuntime = createNatlangRuntime({
    model: { driver: gateway.driver(options.strategist, 'reflection', options.signal) },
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

  async function probe(
    opts?: Pick<ProbeLocalWeaknessesOptions, 'caseIds' | 'perturb' | 'replicates' | 'project' | 'describeFailure'>,
  ) {
    probeReport = await lesson.probe({
      caseIds: opts?.caseIds,
      describeFailure: opts?.describeFailure,
      perturb: opts?.perturb ?? options.perturb,
      project: opts?.project ?? options.project,
      replicates: opts?.replicates ?? options.probeReplicates,
    });
    return probeReport;
  }

  /** Apply the developer guide within the same allowance. Only aggregate diagnostics leave the host by default. */
  async function advise(rehearsal?: { report(probe: LocalProbeReport): unknown }) {
    if (confirmedReport) throw Error('Start a new campaign after confirmation.');
    if (!probeReport) throw Error('Run probe() before requesting a review.');
    const evidence = {
      findings: rehearsal
        ? rehearsal.report(probeReport)
        : { baselines: probeReport.baselines, contrasts: probeReport.contrasts },
      ...(probeReport.reviewEvidence ? { examples: probeReport.reviewEvidence } : {}),
      disagreements: probeReport.selfDisagreements.length,
      usage: gateway.snapshot(),
    };
    return strategistRuntime.run(() =>
      guide('developer').advise({
        goal: options.objective ?? prepared.suite.teaching?.objective ?? '',
        evidence,
      }),
    );
  }

  async function transfer(bundleId?: string): Promise<SkillTransferScreenResult | null> {
    const match = bundleId
      ? compatible.find((m) => m.bundle.id === bundleId)
      : compatible.find((m) => !transferResults.some((r) => r.bundleId === m.bundle.id));
    if (!match) return null;
    const screen = await screenSkillTransfer(prepared, match.bundle, {
      student: options.student,
      studentIdentity: prepared.suite.executorIdentity,
      gateway,
      maxCases: options.transferScreenCases ?? 8,
      seed: options.seed,
      signal: options.signal,
      judge: options.judge,
      decisionModel: options.decisionModel,
    });
    transferResults.push(screen);
    if (screen.accepted && (screen.student || screen.candidate)) {
      await lesson.registerCandidate({
        label: `skill-transfer:${match.bundle.id}`,
        interventionKind: 'skill-transfer',
        student: screen.student ?? { driver: options.student, identity: prepared.suite.executorIdentity },
        candidate: screen.candidate,
        meta: {
          bundleId: match.bundle.id,
          bundleDigest: match.bundle.digest,
          pairedDelta: screen.pairedDelta,
        },
      });
    }
    return screen;
  }

  async function runMethod(name: string) {
    const method = Object.hasOwn(methods, name) ? methods[name] : undefined;
    if (!method) {
      throw new Error(
        `Adaptation method ${name} is not registered. Available: ${availableMethods.join(', ') || 'none'}.`,
      );
    }
    triedMethods.add(name);
    return lesson.fit(name);
  }

  const used = new Set<string>();
  function exercises() {
    if (!prepared.suite.teaching?.oracle) return [];
    return (probeReport?.boundaryInputs ?? []).filter(
      (b) =>
        !used.has(fingerprint(b.input)) && !prepared.cases.some((c) => fingerprint(c.input) === fingerprint(b.input)),
    );
  }

  async function curriculum(indices: readonly number[]) {
    const pool = exercises();
    const chosen = [...new Set(indices)].map((i) => pool[i]);
    if (!chosen.length || chosen.some((b) => !b)) throw Error('Choose exercise indices from the current probe.');
    const accepted = await lesson.demonstrate(chosen.map((b) => b!.input));
    for (const b of chosen) used.add(fingerprint(b!.input));
    causalReport = null;
    return { accepted };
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
      return runMethod(spec.method ?? 'memory-probe');
    }
    if (spec.kind === 'refactor') {
      return runMethod(spec.method ?? 'structural-refactor');
    }
    if (spec.kind === 'compress') {
      const target =
        spec.method ??
        (availableMethods.includes('crisp-promote')
          ? 'crisp-promote'
          : availableMethods.includes('decision-compile')
            ? 'decision-compile'
            : '');
      return runMethod(target);
    }
    const fitTarget =
      spec.method ??
      availableMethods.find(
        (m) => !['memory-probe', 'structural-refactor', 'decision-compile', 'crisp-promote'].includes(m),
      ) ??
      availableMethods[0] ??
      '';
    return runMethod(fitTarget);
  }

  async function confirm() {
    confirmedReport = await lesson.examine();
    return cloneData(confirmedReport);
  }

  /** Reports only independently confirmed transfers. No extra reads of the test split. */
  function verifyTransfer(bundleId: string) {
    const bundle = compatible.find((m) => m.bundle.id === bundleId)?.bundle;
    if (!bundle) throw Error('Choose a compatible registered bundle.');
    const screened = transferResults.some((r) => r.bundleId === bundleId && r.accepted);
    const selected = screened && !!confirmedReport && confirmedReport.selectedCandidate.bundleDigest === bundle.digest;
    const verified = !!(selected && confirmedReport?.passed && (confirmedReport.economics.lift ?? 0) > 0);
    return {
      bundleId,
      screened,
      selected,
      verified,
      evidence: selected && confirmedReport ? cloneData(confirmedReport.economics) : null,
    };
  }

  async function run(maxRounds = 6) {
    if (confirmedReport) throw Error('Start a new campaign after confirmation.');
    if (!Number.isSafeInteger(maxRounds) || maxRounds < 0) throw Error('Supply a nonnegative round count.');
    if (!strategistFn) {
      throw new Error('adaptCampaign.nl is not bundled in AUTHORED_IMPROVER; rebuild with bundle-improver.mjs.');
    }
    for (let round = 0; round < maxRounds; round++) {
      const view = {
        objective: options.objective ?? prepared.suite.teaching?.objective ?? '',
        remainingRounds: maxRounds - round,
        allowance: { limits: gateway.limits, spent: gateway.snapshot() },
        exercises: exercises().map((b, index) => ({ index, ...b })),
        availableMethods,
        hasPerturbations: Boolean(options.perturb),
        matchedBundleIds: compatible.map((m) => m.bundle.id),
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
                contrasts: probeReport.contrasts,
                baselines: probeReport.baselines,
                invarianceViolations: probeReport.invarianceViolations.length,
                selfDisagreements: probeReport.selfDisagreements.length,
                boundaryInputs: probeReport.boundaryInputs.length,
              },
            }
          : {}),
        pareto: lesson.pareto(),
        history: campaignHistory.map((h) => ({
          move: h.decision.move,
          reason: h.decision.reason,
          ...(['diagnose', 'probe'].includes(h.decision.move) ? {} : { result: h.outcome }),
        })),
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
      } else if (move === 'curriculum') {
        outcome =
          decision.exercises?.length && decision.exercises.every((i) => Number.isSafeInteger(i) && exercises()[i])
            ? await curriculum(decision.exercises)
            : { skipped: 'Choose available exercise indices.' };
      } else if (move === 'transfer') {
        const screen = await transfer(decision.bundleId);
        outcome = screen ? { accepted: screen.accepted, reason: screen.reason } : null;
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
        outcome =
          compMethod && availableMethods.includes(compMethod)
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
      confirmed: cloneData(confirmedReport),
      history: cloneData(campaignHistory),
      strategistDigest: fingerprint({ moves: campaignHistory.map((h) => h.decision.move) }),
    };
  }

  function exportSkillBundle(spec: {
    id: string;
    name: string;
    contract: SkillBundleContract;
    instructionGuidance?: string;
    component?: string;
    indexDir?: string;
  }): { bundle: SkillBundle; path?: string } {
    if (!published) throw Error('Publish the confirmed adaptation before exporting a skill.');
    if (!confirmedReport?.passed || !confirmedReport.test || !confirmedReport.baselineTest)
      throw Error('Confirm a successful candidate before exporting a skill.');
    const verifiedLift = Number((confirmedReport.test.quality! - confirmedReport.baselineTest.quality!).toFixed(4));
    const selected = published.components.find((c) => c.key === spec.component);
    if (
      spec.component &&
      (!selected ||
        selected.value.kind !== 'lambda.instructions' ||
        fingerprint(selected.value) === selected.baselineHash)
    )
      throw Error('Choose a changed function from the published adaptation.');
    if (!selected && !spec.instructionGuidance?.trim())
      throw Error('Choose a published component or supply guidance for independent screening.');
    const bundle = packageSkillBundle({
      id: spec.id,
      name: spec.name,
      contract: spec.contract,
      contrastInputs: options.exportTraining ? (probeReport?.boundaryInputs.map((b) => b.input) ?? []) : [],
      payload: {
        ...(selected
          ? { instruction: { contractHash: selected.contractHash, value: selected.value } }
          : spec.instructionGuidance
            ? { instructionGuidance: spec.instructionGuidance }
            : {}),
      },
      sourceEvidence: {
        originApp: prepared.program.id,
        verifiedLift,
        regressions: 0,
        notes: 'Source campaign outcome only. Revalidate this guidance in the receiving program.',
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
    advise,
    diagnose,
    probe,
    transfer,
    verifyTransfer,
    experiment,
    exercises,
    curriculum,
    review: lesson.review,
    usage: () => gateway.snapshot(),
    demonstrate: lesson.demonstrate,
    reuse: lesson.reuse,
    registerCandidate: lesson.registerCandidate,
    pareto: lesson.pareto,
    paretoTable: lesson.paretoTable,
    confirm,
    publish,
    exportSkillBundle,
    run,
    close,
  };
}
