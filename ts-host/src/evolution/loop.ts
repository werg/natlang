/**
 * Living Professional Agent Evolution Loop, Transactional Admission & Consolidation Pass.
 *
 * Key invariants:
 *  - Fail-closed task eligibility resolved ONCE before execution (`resolveTaskEligibility`).
 *  - Shared domain edits execute in an isolated candidate copy (`candidateDomainRoot`) and are
 *    published back to `domainRoot` ONLY after passing re-verification + sanity check (never leaking
 *    rejected or throwing edits to disk).
 *  - Local repairs (`actionKind === 'local_repair'`) verify directly without wiping the local fix.
 *  - BOTH failed initial attempts and repaired retries are exported with linked `attemptId`s,
 *    full diffs, separated learning costs, and provenance.
 *  - Capability scores separate mounted availability from actual exercised invocations/milestones.
 */
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
  DockerSandboxEnvironment,
  GitWorktreeEnvironment,
  type EnvironmentVerifierResult,
  type ResettableEnvironment,
  type SecurityPolicy,
} from '../environments/index.js';
import { openProjectKb } from '../memory/project-kb.js';
import {
  discoverDomainPackages,
  loadCapabilityGraph,
  matchDomainPackages,
  mountDomainPackages,
  rankWeakCapabilities,
  recordCapabilityObservation,
  saveCapabilityGraph,
  type MountedDomainBundle,
  type WeakCapabilitySummary,
} from '../package/domain-packages.js';
import { withMilestoneCollector, type MilestoneEvent } from '../runtime/milestones.js';
import { evaluateRubric, type RubricEvaluation, type RubricSpec } from '../rubric/index.js';
import {
  FourChannelExporter,
  resolveTaskEligibility,
  type EvolutionSplit,
  type RunProvenance,
  type SeparatedLearningCosts,
  type TaskEligibility,
} from './exporter.js';

export type DomainTaskSpec = {
  id: string;
  domain: string;
  taskFamily?: string;
  sourceGroup?: string;
  /** Explicit split (`train`, `sanity`, `holdout`). Missing/unknown fails closed (no learning or export). */
  split?: EvolutionSplit;
  prompt: string;
  sourceDir: string;
  packages?: string[];
  tags?: string[];
  capabilities?: string[];
  sandbox?: 'git' | 'docker';
  dockerImage?: string;
  containerWorkdir?: string;
  verifierCommand?: string;
  verifierDir?: string;
  verifierFn?: (workspaceRoot: string) => Promise<EnvironmentVerifierResult> | EnvironmentVerifierResult;
  rubric?: RubricSpec<unknown>;
  security?: Partial<SecurityPolicy>;
};

export type ExecutorRunOutput = {
  output?: unknown;
  modelId?: string;
  callId?: string;
  callStoreDir?: string;
  turns?: number;
  tokens?: number;
  strongerModelAssisted?: boolean;
  compiledHit?: boolean;
  /** Capabilities actually exercised during execution (supplemented by recorded milestones). */
  exercisedCapabilities?: string[];
  actions?: readonly unknown[];
  trajectory?: readonly Record<string, unknown>[];
  executionGraph?: readonly Record<string, unknown>[];
  traceSummary?: string;
  failureMode?: string;
};

export type DomainExecutorFn = (ctx: {
  task: DomainTaskSpec;
  env: ResettableEnvironment;
  bundle: MountedDomainBundle;
  attemptIndex: number;
  domainRoot: string;
}) => Promise<ExecutorRunOutput> | ExecutorRunOutput;

export type ArchitectInterventionResult = {
  actionKind: 'local_repair' | 'shared_package_edit' | 'refactor' | 'compile' | 'retire';
  architectModelId?: string;
  usedStrongerModel?: boolean;
  callId?: string;
  callStoreDir?: string;
  diagnosisTokens?: number;
  architectTokens?: number;
  decisionSummary?: string;
  changedFiles?: string[];
  note?: string;
  trajectory?: readonly Record<string, unknown>[];
  executionGraph?: readonly Record<string, unknown>[];
};

export type DomainArchitectFn = (ctx: {
  task: DomainTaskSpec;
  env: ResettableEnvironment;
  /** Isolated staging copy of `domainRoot` for safe transactional shared edits (NEVER mutate live `domainRoot` directly). */
  candidateDomainRoot: string;
  bundle: MountedDomainBundle;
  initialRun: ExecutorRunOutput;
  initialVerification: EnvironmentVerifierResult;
  initialRubric?: RubricEvaluation;
  milestones: readonly MilestoneEvent[];
}) => Promise<ArchitectInterventionResult | null> | ArchitectInterventionResult | null;

export type EvolutionStepResult = {
  taskId: string;
  domain: string;
  eligibility: TaskEligibility;
  split?: EvolutionSplit;
  mountedPackages: string[];
  initialPassed: boolean;
  finalPassed: boolean;
  initialScore: number;
  finalScore: number;
  criticalFailure: boolean;
  architectIntervened: boolean;
  architectAdmitted: boolean;
  sanityCheckRan: boolean;
  costs: SeparatedLearningCosts;
  milestones: MilestoneEvent[];
  verifierSummary: string;
  warnings: string[];
};

export type PreflightTaskResult = {
  taskId: string;
  domain: string;
  eligibility: TaskEligibility;
  baselinePassed: boolean;
  resetVerified: boolean;
  criticalFailure: boolean;
  verifierSummary: string;
  durationMs: number;
};

export async function createTaskEnvironment(task: DomainTaskSpec): Promise<ResettableEnvironment> {
  if (task.sandbox === 'docker') {
    return DockerSandboxEnvironment.create({
      id: task.id,
      sourceDir: task.sourceDir,
      image: task.dockerImage,
      containerWorkdir: task.containerWorkdir,
      verifierCommand: task.verifierCommand,
      verifierDir: task.verifierDir,
      verifierFn: task.verifierFn,
      security: task.security,
    });
  }
  return GitWorktreeEnvironment.create({
    id: task.id,
    sourceDir: task.sourceDir,
    verifierCommand: task.verifierCommand,
    verifierDir: task.verifierDir,
    verifierFn: task.verifierFn,
    security: task.security,
  });
}

function readGitProvenance(dir: string): { codeRevision?: string; codeDirty?: boolean } {
  try {
    const rev = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
    return { codeRevision: rev, codeDirty: status.length > 0 };
  } catch {
    return {};
  }
}

function captureWorkspaceDiff(workspaceRoot: string): string | undefined {
  try {
    const out = execFileSync('git', ['diff', '--no-color'], {
      cwd: workspaceRoot,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 1024 * 1024,
    }).toString('utf8');
    return out.trim() ? out.slice(0, 16_000) : undefined;
  } catch {
    return undefined;
  }
}

function listTreeFiles(root: string): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = relative(root, full).split(sep).join('/');
        try {
          map.set(rel, readFileSync(full, 'utf8'));
        } catch {
          // Skip unreadable binary files.
        }
      }
    }
  };
  walk(root);
  return map;
}

function computeCandidateDiffs(
  liveRoot: string,
  candidateRoot: string,
): { changedFiles: string[]; deletedFiles: string[]; fileDiffs: Record<string, string> } {
  const before = listTreeFiles(liveRoot);
  const after = listTreeFiles(candidateRoot);
  const changedFiles: string[] = [];
  const deletedFiles: string[] = [];
  const fileDiffs: Record<string, string> = {};

  for (const [rel, nextText] of after.entries()) {
    const prevText = before.get(rel);
    if (prevText !== nextText) {
      changedFiles.push(rel);
      const preview =
        prevText === undefined
          ? `+++ ${rel} (new file, ${nextText.length} chars)\n${nextText.slice(0, 2000)}`
          : `--- ${rel}\n+++ ${rel}\n[before ${prevText.length} chars -> after ${nextText.length} chars]\n${nextText.slice(0, 2000)}`;
      fileDiffs[rel] = preview;
    }
  }
  for (const rel of before.keys()) {
    if (!after.has(rel)) {
      deletedFiles.push(rel);
      changedFiles.push(rel);
      fileDiffs[rel] = `--- ${rel} (deleted)`;
    }
  }
  changedFiles.sort();
  return { changedFiles, deletedFiles, fileDiffs };
}

function publishCandidateChanges(
  liveRoot: string,
  candidateRoot: string,
  changedFiles: readonly string[],
  deletedFiles: readonly string[],
): void {
  const deleted = new Set(deletedFiles);
  for (const rel of changedFiles) {
    const dest = join(liveRoot, rel);
    if (deleted.has(rel)) {
      if (existsSync(dest)) rmSync(dest, { force: true });
      continue;
    }
    const src = join(candidateRoot, rel);
    if (!existsSync(src)) continue;
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(src));
  }
}

/**
 * Preflight check for task sandboxes & verifiers ONLY.
 * Never updates capability graphs, never runs the architect, and never writes training records.
 */
export async function preflightDomainTask(
  task: DomainTaskSpec,
  options: { excludedIds?: ReadonlySet<string> | readonly string[] } = {},
): Promise<PreflightTaskResult> {
  const started = Date.now();
  const elig = resolveTaskEligibility(task, options.excludedIds);
  const env = await createTaskEnvironment(task);
  try {
    const v1 = await env.verify();
    await env.reset();
    const v2 = await env.verify();
    return {
      taskId: task.id,
      domain: task.domain,
      eligibility: elig.eligibility,
      baselinePassed: v1.passed,
      resetVerified: v1.passed === v2.passed && v1.exitCode === v2.exitCode,
      criticalFailure: Boolean(v1.criticalFailure || v2.criticalFailure),
      verifierSummary: v1.summary,
      durationMs: Date.now() - started,
    };
  } finally {
    await env.dispose();
  }
}

/** Run one task end-to-end through the transactional living evolution loop inside a resettable sandbox. */
export async function runLivingEvolutionStep(options: {
  domainRoot: string;
  task: DomainTaskSpec;
  executor: DomainExecutorFn;
  architect?: DomainArchitectFn;
  /** Sanity check run against the isolated `candidateDomainRoot` before publishing any shared package edit. */
  quickSanityCheck?: (candidateDomainRoot: string) => Promise<{ ok: boolean; criticalFailure?: boolean; reason?: string }>;
  /** Require `quickSanityCheck` to be provided and pass before admitting any shared edit (default true). */
  requireSanityCheckForShared?: boolean;
  /** Exclusion registry enforced BEFORE execution, learning, capability updates, and export. */
  excludedIds?: ReadonlySet<string> | readonly string[];
  exporter?: FourChannelExporter;
  persistCapabilityGraph?: boolean;
}): Promise<EvolutionStepResult> {
  const domainRoot = resolve(options.domainRoot);
  const { task } = options;
  const mergedExclusions = new Set<string>([
    ...(options.excludedIds ?? []),
    ...(options.exporter?.excluded ?? []),
  ]);
  const elig = resolveTaskEligibility(task, mergedExclusions);
  const graph = loadCapabilityGraph(domainRoot);
  const env = await createTaskEnvironment(task);
  const gitProv = readGitProvenance(domainRoot);

  const costs: SeparatedLearningCosts = {
    initialTokens: 0,
    initialTurns: 0,
    diagnosisTokens: 0,
    architectTokens: 0,
    retryTokens: 0,
    retryTurns: 0,
    verificationMs: 0,
    totalLearningTokens: 0,
    servingTokens: 0,
  };

  try {
    const workspaceFiles = await env.listFiles();
    const availablePackages = discoverDomainPackages(domainRoot);
    const matched = matchDomainPackages(availablePackages, {
      domain: task.domain,
      files: workspaceFiles,
      tags: task.tags,
      taskText: task.prompt,
    });
    const requestedPackages = [...new Set([...matched.map((m) => m.pkg.id), ...(task.packages ?? [])])];
    const bundle = mountDomainPackages(domainRoot, requestedPackages, {
      domain: task.domain,
      capabilityGraph: graph,
    });
    const packageVersions = Object.fromEntries(bundle.mounted.map((p) => [p.id, p.version]));
    const baseProvenance: RunProvenance = {
      ...gitProv,
      packageVersions,
      environmentKind: env.kind,
      ...(task.dockerImage ? { dockerImage: task.dockerImage } : {}),
      verifierIdentity: task.verifierCommand ?? (task.verifierFn ? 'custom-fn' : 'none'),
    };

    // 1. Initial executor attempt
    const initialAttemptId = `${task.id}:a0:${Date.now()}`;
    const first = await withMilestoneCollector(() =>
      options.executor({ task, env, bundle, attemptIndex: 0, domainRoot }),
    );
    const initialRun = first.result;
    costs.initialTokens = initialRun.tokens ?? 0;
    costs.initialTurns = initialRun.turns ?? 0;

    const verifyStart0 = Date.now();
    const initialVerification = await env.verify();
    costs.verificationMs += Date.now() - verifyStart0;
    const initialRubric = task.rubric
      ? await evaluateRubric(
          task.rubric,
          { output: initialRun.output, workspaceRoot: env.workspaceRoot, milestones: first.milestones },
          { envResult: initialVerification },
        )
      : undefined;

    const initialPassed = initialRubric ? initialRubric.passed : initialVerification.passed;
    const initialScore = initialRubric ? initialRubric.totalScore : initialVerification.score;
    const initialCritical = Boolean(initialVerification.criticalFailure || initialRubric?.criticalFailure);
    const initialDiff = captureWorkspaceDiff(env.workspaceRoot);

    const exercisedFromInitial = deriveExercisedCapabilities(initialRun, first.milestones);
    const mountedCapabilities = [...new Set([...(task.capabilities ?? []), ...bundle.providedCapabilities])];

    // Export initial attempt (paired failure data is preserved even when a later repair succeeds!)
    if (elig.canExport && options.exporter) {
      options.exporter.recordExecutor({
        domain: task.domain,
        taskId: task.id,
        taskFamily: task.taskFamily,
        sourceGroup: task.sourceGroup,
        split: 'train',
        attemptId: initialAttemptId,
        attemptIndex: 0,
        modelId: initialRun.modelId,
        callId: initialRun.callId,
        mountedPackages: bundle.mountedNames,
        mountedCapabilities,
        exercisedCapabilities: exercisedFromInitial,
        prompt: task.prompt,
        output: initialRun.output,
        actions: initialRun.actions,
        workspaceDiff: initialDiff,
        passed: initialPassed,
        reward: initialScore,
        criticalFailure: initialCritical,
        strongerModelAssisted: Boolean(initialRun.strongerModelAssisted),
        compiledHit: Boolean(initialRun.compiledHit),
        turns: costs.initialTurns,
        tokens: costs.initialTokens,
        costs: { ...costs, totalLearningTokens: costs.initialTokens, servingTokens: costs.initialTokens },
        milestones: first.milestones,
        verifierSummary: initialVerification.summary,
        traceSummary: initialRun.traceSummary,
        ...(initialRun.trajectory?.length ? { trajectory: initialRun.trajectory } : {}),
        ...(initialRun.executionGraph?.length ? { executionGraph: initialRun.executionGraph } : {}),
        provenance: { ...baseProvenance, ...(initialRun.callStoreDir ? { callStoreDir: initialRun.callStoreDir } : {}) },
      });
    }

    let finalPassed = initialPassed;
    let finalScore = initialScore;
    let finalCritical = initialCritical;
    let finalMilestones = first.milestones;
    let finalSummary = initialVerification.summary;
    let finalRun = initialRun;
    let finalExercised = exercisedFromInitial;
    let architectIntervened = false;
    let architectAdmitted = false;
    let sanityCheckRan = false;
    let strongerModelUsed = Boolean(initialRun.strongerModelAssisted);

    // 2. Transactional Architect intervention (ONLY on cleared trainable tasks)
    if (!initialPassed && elig.canLearn && options.architect) {
      const candidateDomainRoot = mkdtempSync(join(tmpdir(), 'natlang-candidate-domain-'));
      cpSync(domainRoot, candidateDomainRoot, {
        recursive: true,
        filter: (p) => {
          const rel = relative(domainRoot, p).split(sep).join('/');
          return rel !== '.git' && !rel.startsWith('.git/') && rel !== 'node_modules' && !rel.startsWith('node_modules/');
        },
      });

      try {
        const intervention = await options.architect({
          task,
          env,
          candidateDomainRoot,
          bundle,
          initialRun,
          initialVerification,
          initialRubric,
          milestones: first.milestones,
        });

        if (intervention) {
          architectIntervened = true;
          costs.diagnosisTokens = intervention.diagnosisTokens ?? 0;
          costs.architectTokens = intervention.architectTokens ?? 0;
          const usedStronger =
            intervention.usedStrongerModel
            ?? Boolean(
              intervention.architectModelId
              && initialRun.modelId
              && intervention.architectModelId !== initialRun.modelId,
            );
          if (usedStronger) strongerModelUsed = true;

          const retryAttemptId = `${task.id}:a1:${Date.now()}`;
          const isLocalRepair = intervention.actionKind === 'local_repair';

          // For shared edits, check whether the Architect actually changed anything before spending retry/sanity tokens.
          const preDiff = isLocalRepair
            ? { changedFiles: intervention.changedFiles ?? [], deletedFiles: [], fileDiffs: {} }
            : computeCandidateDiffs(domainRoot, candidateDomainRoot);

          if (!isLocalRepair && preDiff.changedFiles.length === 0) {
            costs.totalLearningTokens =
              costs.initialTokens + costs.diagnosisTokens + costs.architectTokens;
            costs.servingTokens = costs.initialTokens;
            if (elig.canExport && options.exporter) {
              options.exporter.recordArchitect({
                domain: task.domain,
                taskId: task.id,
                taskFamily: task.taskFamily,
                sourceGroup: task.sourceGroup,
                split: 'train',
                attemptId: `${task.id}:arch:${Date.now()}`,
                failedAttemptId: initialAttemptId,
                architectModelId: intervention.architectModelId,
                usedStrongerModel: usedStronger,
                callId: intervention.callId,
                actionKind: intervention.actionKind,
                mountedPackages: bundle.mountedNames,
                inputSummary: `${initialVerification.summary} | milestones=${first.milestones.map((m) => `${m.name}:${m.status}`).join(',')}`,
                decisionSummary: intervention.decisionSummary ?? intervention.note,
                changedFiles: [],
                fileDiffs: {},
                sanityCheckRan: false,
                admitted: false,
                reason: 'rejected: architect made no changes to candidate domain',
                tokens: costs.diagnosisTokens + costs.architectTokens,
                beforeScore: initialScore,
                afterScore: initialScore,
                criticalFailure: false,
                ...(intervention.trajectory?.length ? { trajectory: intervention.trajectory } : {}),
                ...(intervention.executionGraph?.length ? { executionGraph: intervention.executionGraph } : {}),
                provenance: {
                  ...baseProvenance,
                  ...(intervention.callStoreDir ? { callStoreDir: intervention.callStoreDir } : {}),
                },
              });
            }
          } else {
          let secondRun: ExecutorRunOutput;
          let secondMilestones: MilestoneEvent[];
          if (isLocalRepair) {
            // Local repair: DO NOT wipe the workspace with env.reset(); verify the repaired workspace directly
            // (or re-run executor on the repaired workspace without destroying the local edit).
            const second = await withMilestoneCollector(() =>
              options.executor({ task, env, bundle, attemptIndex: 1, domainRoot }),
            );
            secondRun = second.result;
            secondMilestones = second.milestones;
          } else {
            // Shared edit: true counterfactual reset + execute against isolated candidateDomainRoot
            await env.reset();
            const candidateBundle = mountDomainPackages(candidateDomainRoot, requestedPackages, {
              domain: task.domain,
              capabilityGraph: graph,
            });
            const second = await withMilestoneCollector(() =>
              options.executor({
                task,
                env,
                bundle: candidateBundle,
                attemptIndex: 1,
                domainRoot: candidateDomainRoot,
              }),
            );
            secondRun = second.result;
            secondMilestones = second.milestones;
          }

          costs.retryTokens = secondRun.tokens ?? 0;
          costs.retryTurns = secondRun.turns ?? 0;
          const verifyStart1 = Date.now();
          const secondVerification = await env.verify();
          costs.verificationMs += Date.now() - verifyStart1;
          const secondRubric = task.rubric
            ? await evaluateRubric(
                task.rubric,
                { output: secondRun.output, workspaceRoot: env.workspaceRoot, milestones: secondMilestones },
                { envResult: secondVerification },
              )
            : undefined;

          const secondPassed = secondRubric ? secondRubric.passed : secondVerification.passed;
          const secondScore = secondRubric ? secondRubric.totalScore : secondVerification.score;
          const secondCritical = Boolean(secondVerification.criticalFailure || secondRubric?.criticalFailure);
          const secondDiff = captureWorkspaceDiff(env.workspaceRoot);
          const secondExercised = deriveExercisedCapabilities(secondRun, secondMilestones);

          const { changedFiles, deletedFiles, fileDiffs } = preDiff;

          const improved = secondScore > initialScore || (secondPassed && !initialPassed);
          let sanityOk = true;
          let rejectReason = 'admitted';
          if (!isLocalRepair && !secondCritical && improved) {
            const requireSanity = options.requireSanityCheckForShared ?? true;
            if (options.quickSanityCheck) {
              sanityCheckRan = true;
              const sanity = await options.quickSanityCheck(candidateDomainRoot);
              sanityOk = sanity.ok && !sanity.criticalFailure;
              if (!sanityOk) rejectReason = sanity.reason ?? 'quick sanity check failed';
            } else if (requireSanity) {
              sanityOk = false;
              rejectReason = 'blocked: shared package edit requires quickSanityCheck';
            }
          }

          const newlyAdmittedKbRecords: ReturnType<ReturnType<typeof openProjectKb>['list']> = [];
          if (!secondCritical && improved && sanityOk) {
            if (!isLocalRepair && changedFiles.length > 0) {
              if (changedFiles.includes('.natlang/kb/store.json')) {
                const prevIds = new Set(openProjectKb(domainRoot).list().map((r) => r.recordId));
                for (const rec of openProjectKb(candidateDomainRoot).list()) {
                  if (!prevIds.has(rec.recordId)) newlyAdmittedKbRecords.push(rec);
                }
              }
              publishCandidateChanges(domainRoot, candidateDomainRoot, changedFiles, deletedFiles);
            }
            architectAdmitted = true;
            finalPassed = secondPassed;
            finalScore = secondScore;
            finalCritical = secondCritical;
            finalMilestones = secondMilestones;
            finalSummary = secondVerification.summary;
            finalRun = secondRun;
            finalExercised = secondExercised;
          } else {
            rejectReason = secondCritical
              ? 'blocked: introduced critical failure'
              : !improved
                ? `rejected: no improvement (${initialScore} -> ${secondScore})`
                : rejectReason;
          }

          costs.totalLearningTokens =
            costs.initialTokens + costs.diagnosisTokens + costs.architectTokens + costs.retryTokens;
          costs.servingTokens = architectAdmitted ? costs.retryTokens : costs.initialTokens;

          if (elig.canExport && options.exporter) {
            for (const rec of newlyAdmittedKbRecords) {
              options.exporter.recordKbCuration({
                domain: task.domain,
                taskId: task.id,
                taskIds: [task.id],
                sourceGroup: task.sourceGroup,
                sourceGroups: task.sourceGroup ? [task.sourceGroup] : [],
                split: 'train',
                action: 'ADD',
                scope: rec.scope,
                recordId: rec.recordId,
                text: rec.text,
                observedLift: secondScore - initialScore,
                uses: rec.uses,
                reason: intervention.decisionSummary ?? intervention.note,
              });
            }
            options.exporter.recordExecutor({
              domain: task.domain,
              taskId: task.id,
              taskFamily: task.taskFamily,
              sourceGroup: task.sourceGroup,
              split: 'train',
              attemptId: retryAttemptId,
              attemptIndex: 1,
              pairedWithAttemptId: initialAttemptId,
              modelId: secondRun.modelId,
              callId: secondRun.callId,
              mountedPackages: bundle.mountedNames,
              mountedCapabilities,
              exercisedCapabilities: secondExercised,
              prompt: task.prompt,
              output: secondRun.output,
              actions: secondRun.actions,
              workspaceDiff: secondDiff,
              passed: secondPassed,
              reward: secondScore,
              criticalFailure: secondCritical,
              strongerModelAssisted: Boolean(secondRun.strongerModelAssisted || usedStronger),
              compiledHit: Boolean(secondRun.compiledHit),
              turns: costs.retryTurns,
              tokens: costs.retryTokens,
              costs: { ...costs },
              milestones: secondMilestones,
              verifierSummary: secondVerification.summary,
              traceSummary: secondRun.traceSummary,
              ...(secondRun.trajectory?.length ? { trajectory: secondRun.trajectory } : {}),
              ...(secondRun.executionGraph?.length ? { executionGraph: secondRun.executionGraph } : {}),
              provenance: { ...baseProvenance, ...(secondRun.callStoreDir ? { callStoreDir: secondRun.callStoreDir } : {}) },
            });

            const verifierDiag = [
              initialVerification.summary,
              initialVerification.stdout ? initialVerification.stdout.slice(-1000) : '',
              initialVerification.stderr ? initialVerification.stderr.slice(-600) : '',
            ]
              .filter(Boolean)
              .join(' | ');
            options.exporter.recordArchitect({
              domain: task.domain,
              taskId: task.id,
              taskFamily: task.taskFamily,
              sourceGroup: task.sourceGroup,
              split: 'train',
              attemptId: `${task.id}:arch:${Date.now()}`,
              failedAttemptId: initialAttemptId,
              retryAttemptId,
              architectModelId: intervention.architectModelId,
              usedStrongerModel: usedStronger,
              callId: intervention.callId,
              actionKind: intervention.actionKind,
              mountedPackages: bundle.mountedNames,
              inputSummary: `${verifierDiag} | milestones=${first.milestones.map((m) => `${m.name}:${m.status}`).join(',')}`,
              decisionSummary: intervention.decisionSummary ?? intervention.note,
              changedFiles: changedFiles.length ? changedFiles : (intervention.changedFiles ?? []),
              fileDiffs,
              sanityCheckRan,
              admitted: architectAdmitted,
              reason: architectAdmitted ? (intervention.note ?? 'admitted') : rejectReason,
              tokens: costs.diagnosisTokens + costs.architectTokens,
              beforeScore: initialScore,
              afterScore: secondScore,
              criticalFailure: secondCritical,
              ...(intervention.trajectory?.length ? { trajectory: intervention.trajectory } : {}),
              ...(intervention.executionGraph?.length ? { executionGraph: intervention.executionGraph } : {}),
              provenance: {
                ...baseProvenance,
                ...(intervention.callStoreDir ? { callStoreDir: intervention.callStoreDir } : {}),
              },
            });

            options.exporter.recordAdaptation({
              domain: task.domain,
              taskId: task.id,
              taskFamily: task.taskFamily,
              sourceGroup: task.sourceGroup,
              split: 'train',
              beforeAttemptId: initialAttemptId,
              afterAttemptId: retryAttemptId,
              method:
                intervention.actionKind === 'compile'
                  ? 'crisp_fast_path'
                  : intervention.actionKind === 'local_repair'
                    ? 'kb'
                    : 'prompt_refactor',
              targetComponent: (changedFiles[0] ?? bundle.mountedNames[0] ?? `domain:${task.domain}`),
              beforePassed: initialPassed,
              afterPassed: secondPassed,
              beforeScore: initialScore,
              afterScore: secondScore,
              beforeCostTokens: costs.initialTokens,
              afterCostTokens: costs.retryTokens,
              admitted: architectAdmitted,
              provenance: baseProvenance,
            });
          }
          }
        }
      } finally {
        // Transactional guarantee: candidate staging dir is ALWAYS removed; live domainRoot untouched on reject/throw.
        rmSync(candidateDomainRoot, { recursive: true, force: true });
      }
    }

    costs.totalLearningTokens =
      costs.initialTokens + costs.diagnosisTokens + costs.architectTokens + costs.retryTokens;
    costs.servingTokens = architectAdmitted ? costs.retryTokens : costs.initialTokens;

    // 3. Attribute capability scores strictly from exercised capabilities/milestones (ONLY on trainable tasks)
    if (elig.canMutateSharedState) {
      const exercisedSet = new Set(finalExercised);
      const reachedMilestoneNames = new Set(
        finalMilestones.filter((m) => m.status === 'reached').map((m) => m.name),
      );
      for (const capId of mountedCapabilities) {
        if (!exercisedSet.has(capId)) {
          recordCapabilityObservation(graph, {
            id: capId,
            availableOnly: true,
            passed: false,
            environment: env.kind,
          });
        }
      }
      for (const capId of exercisedSet) {
        recordCapabilityObservation(graph, {
          id: capId,
          availableOnly: false,
          completed: reachedMilestoneNames.has(capId) || finalPassed,
          passed: finalPassed,
          frontierAssisted: strongerModelUsed,
          criticalFailure: finalCritical,
          compiledHit: Boolean(finalRun.compiledHit),
          turns: costs.initialTurns + costs.retryTurns,
          tokens: costs.totalLearningTokens,
          sourceGroup: task.sourceGroup,
          environment: env.kind,
          ...(finalRun.failureMode && !finalPassed ? { failureMode: finalRun.failureMode } : {}),
        });
      }
      if (options.persistCapabilityGraph !== false) {
        saveCapabilityGraph(domainRoot, graph);
      }
    }

    return {
      taskId: task.id,
      domain: task.domain,
      eligibility: elig.eligibility,
      ...(task.split ? { split: task.split } : {}),
      mountedPackages: bundle.mountedNames,
      initialPassed,
      finalPassed,
      initialScore,
      finalScore,
      criticalFailure: finalCritical,
      architectIntervened,
      architectAdmitted,
      sanityCheckRan,
      costs,
      milestones: finalMilestones,
      verifierSummary: finalSummary,
      warnings: bundle.warnings,
    };
  } finally {
    await env.dispose();
  }
}

function deriveExercisedCapabilities(run: ExecutorRunOutput, milestones: readonly MilestoneEvent[]): string[] {
  const out = new Set<string>();
  for (const cap of run.exercisedCapabilities ?? []) {
    if (cap.trim()) out.add(cap.trim());
  }
  for (const m of milestones) {
    if (m.name.trim()) out.add(m.name.trim());
  }
  return [...out];
}

export type ConsolidationReport = {
  domainRoot: string;
  graduated: Array<{ target: string; count: number; skillPath: string }>;
  pruned: Array<{ target: string; removedCount: number }>;
  weakCapabilities: WeakCapabilitySummary[];
  packageCount: number;
};

/**
 * Periodic cleanup & compression ("sleep") pass for a living domain codebase.
 * Includes originating `taskIds` and `sourceGroups` on KB curation exports so exclusions apply cleanly.
 */
export function consolidateDomainWorkspace(
  domainRoot: string,
  options: {
    minUses?: number;
    minLift?: number;
    prune?: boolean;
    maxLiftToPrune?: number;
    exporter?: FourChannelExporter;
    domain?: string;
  } = {},
): ConsolidationReport {
  const root = resolve(domainRoot);
  const packages = discoverDomainPackages(root);
  const graduated: ConsolidationReport['graduated'] = [];
  const pruned: ConsolidationReport['pruned'] = [];
  const targets = [
    { name: 'domain-root', dir: root, skillPath: join(root, 'SKILL.md') },
    ...packages.map((p) => ({ name: `pkg:${p.id}`, dir: p.root, skillPath: p.skillPath ?? join(p.root, 'SKILL.md') })),
  ];

  for (const target of targets) {
    if (!existsSync(target.dir)) continue;
    const kb = openProjectKb(target.dir);
    const entries = kb.list();
    if (!entries.length) continue;

    const minUses = options.minUses ?? 2;
    const minLift = options.minLift ?? 0.05;
    const existingSkill = existsSync(target.skillPath) ? readFileSync(target.skillPath, 'utf8') : '';
    const toGraduate = entries.filter(
      (e) => e.uses >= minUses && e.observedLift >= minLift && !existingSkill.includes(`<!-- kb:${e.recordId} -->`),
    );

    if (toGraduate.length) {
      const additions = toGraduate.map(
        (e) => `\n<!-- kb:${e.recordId} -->\n- **[${e.scope} | lift=${e.observedLift.toFixed(2)}]** ${e.text}\n`,
      );
      const header = existingSkill.trim().length
        ? `${existingSkill.trimEnd()}\n\n## Graduated Experience\n`
        : `# ${target.name} Playbook\n\n## Graduated Experience\n`;
      mkdirSync(dirname(target.skillPath), { recursive: true });
      writeFileSync(target.skillPath, `${header}${additions.join('')}`, 'utf8');
      graduated.push({ target: target.name, count: toGraduate.length, skillPath: target.skillPath });
      for (const entry of toGraduate) {
        options.exporter?.recordKbCuration({
          domain: options.domain ?? 'unknown',
          action: 'GRADUATE',
          scope: entry.scope,
          recordId: entry.recordId,
          taskIds: entry.taskIds,
          sourceGroups: entry.sourceGroups,
          text: entry.text,
          uses: entry.uses,
          observedLift: entry.observedLift,
          reason: `Graduated to ${target.skillPath}`,
        });
      }
    }

    if (options.prune) {
      const maxLift = options.maxLiftToPrune ?? -0.05;
      const toPrune = kb.list().filter((e) => e.uses >= minUses && e.observedLift <= maxLift);
      if (toPrune.length) {
        for (const entry of toPrune) {
          kb.remove(entry.recordId);
          options.exporter?.recordKbCuration({
            domain: options.domain ?? 'unknown',
            action: 'RETIRE',
            scope: entry.scope,
            recordId: entry.recordId,
            taskIds: entry.taskIds,
            sourceGroups: entry.sourceGroups,
            text: entry.text,
            uses: entry.uses,
            observedLift: entry.observedLift,
            reason: 'Pruned negative-lift entry during consolidation',
          });
        }
        pruned.push({ target: target.name, removedCount: toPrune.length });
      }
    }
  }

  const graph = loadCapabilityGraph(root);
  return {
    domainRoot: root,
    graduated,
    pruned,
    weakCapabilities: rankWeakCapabilities(graph),
    packageCount: packages.length,
  };
}
