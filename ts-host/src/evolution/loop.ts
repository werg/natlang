/**
 * Living Professional Agent Evolution Loop & Consolidation Pass.
 *
 * Implements the fast engineering loop (`plans/LIVING_DOMAIN_AGENTS_PLAN.md` §3):
 *   1. Route & dynamically mount matching domain packages,
 *   2. Execute inside a real resettable Git/Docker sandbox with `milestone(...)` capture,
 *   3. Verify independently (environment verifier ceiling + optional read-only Rubric),
 *   4. Update the live Capability Map (`.natlang/capabilities/graph.json`),
 *   5. Optionally invoke the Architect to repair locally or generalize into shared packages
 *      (gated by quick sanity check + zero new critical failures + rollback),
 *   6. Export all 4 training streams while blocking holdout contamination.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
import { FourChannelExporter, type EvolutionSplit } from './exporter.js';

export type DomainTaskSpec = {
  id: string;
  domain: string;
  taskFamily?: string;
  sourceGroup?: string;
  split?: EvolutionSplit;
  prompt: string;
  /** Source workspace directory to copy into the resettable sandbox. */
  sourceDir: string;
  /** Optional explicit package names to mount in addition to crisp matches. */
  packages?: string[];
  tags?: string[];
  capabilities?: string[];
  sandbox?: 'git' | 'docker';
  dockerImage?: string;
  verifierCommand?: string;
  verifierDir?: string;
  verifierFn?: (workspaceRoot: string) => Promise<EnvironmentVerifierResult> | EnvironmentVerifierResult;
  rubric?: RubricSpec<unknown>;
  security?: Partial<SecurityPolicy>;
};

export type ExecutorRunOutput = {
  output?: unknown;
  modelId?: string;
  turns?: number;
  tokens?: number;
  frontierAssisted?: boolean;
  compiledHit?: boolean;
  traceSummary?: string;
  failureMode?: string;
};

export type DomainExecutorFn = (ctx: {
  task: DomainTaskSpec;
  env: ResettableEnvironment;
  bundle: MountedDomainBundle;
}) => Promise<ExecutorRunOutput> | ExecutorRunOutput;

export type ArchitectInterventionResult = {
  actionKind: 'local_repair' | 'shared_package_edit' | 'refactor' | 'compile' | 'retire';
  changedFiles: string[];
  /** Optional rollback callback invoked if the quick sanity check or re-verification fails. */
  rollback?: () => Promise<void> | void;
  note?: string;
};

export type DomainArchitectFn = (ctx: {
  task: DomainTaskSpec;
  env: ResettableEnvironment;
  bundle: MountedDomainBundle;
  initialRun: ExecutorRunOutput;
  initialVerification: EnvironmentVerifierResult;
  initialRubric?: RubricEvaluation;
  milestones: readonly MilestoneEvent[];
}) => Promise<ArchitectInterventionResult | null> | ArchitectInterventionResult | null;

export type EvolutionStepResult = {
  taskId: string;
  domain: string;
  split: EvolutionSplit;
  mountedPackages: string[];
  initialPassed: boolean;
  finalPassed: boolean;
  initialScore: number;
  finalScore: number;
  criticalFailure: boolean;
  architectIntervened: boolean;
  architectAdmitted: boolean;
  milestones: MilestoneEvent[];
  verifierSummary: string;
  warnings: string[];
};

export async function createTaskEnvironment(task: DomainTaskSpec): Promise<ResettableEnvironment> {
  if (task.sandbox === 'docker') {
    return DockerSandboxEnvironment.create({
      id: task.id,
      sourceDir: task.sourceDir,
      image: task.dockerImage,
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

/** Run one task end-to-end through the living evolution loop inside a resettable sandbox. */
export async function runLivingEvolutionStep(options: {
  domainRoot: string;
  task: DomainTaskSpec;
  executor: DomainExecutorFn;
  architect?: DomainArchitectFn;
  /** Optional fast sanity-check callback run before admitting a shared package edit. */
  quickSanityCheck?: () => Promise<{ ok: boolean; criticalFailure?: boolean; reason?: string }>;
  exporter?: FourChannelExporter;
  /** Save capability graph updates to `<domainRoot>/.natlang/capabilities/graph.json` (default true). */
  persistCapabilityGraph?: boolean;
}): Promise<EvolutionStepResult> {
  const domainRoot = resolve(options.domainRoot);
  const { task } = options;
  const split: EvolutionSplit = task.split ?? 'train';
  const graph = loadCapabilityGraph(domainRoot);
  const env = await createTaskEnvironment(task);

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

    // 1. Initial executor attempt with milestone capture
    const first = await withMilestoneCollector(() => options.executor({ task, env, bundle }));
    const initialRun = first.result;
    const initialVerification = await env.verify();
    const initialRubric = task.rubric
      ? await evaluateRubric(
          task.rubric,
          { output: initialRun.output, workspaceRoot: env.workspaceRoot, milestones: first.milestones },
          { envResult: initialVerification },
        )
      : undefined;

    const initialPassed = initialRubric ? initialRubric.passed : initialVerification.passed;
    const initialScore = initialRubric ? initialRubric.totalScore : initialVerification.score;
    let finalPassed = initialPassed;
    let finalScore = initialScore;
    let finalCritical = Boolean(initialVerification.criticalFailure || initialRubric?.criticalFailure);
    let finalMilestones = first.milestones;
    let finalSummary = initialVerification.summary;
    let finalRun = initialRun;
    let architectIntervened = false;
    let architectAdmitted = false;

    // 2. If failed (and not a clean holdout eval), invoke Architect & re-verify from a clean world reset
    if (!initialPassed && split !== 'holdout' && options.architect) {
      const intervention = await options.architect({
        task,
        env,
        bundle,
        initialRun,
        initialVerification,
        initialRubric,
        milestones: first.milestones,
      });
      if (intervention) {
        architectIntervened = true;
        // True counterfactual re-execution from a clean sandbox reset!
        await env.reset();
        const refreshedBundle = mountDomainPackages(domainRoot, requestedPackages, {
          domain: task.domain,
          capabilityGraph: graph,
        });
        const second = await withMilestoneCollector(() =>
          options.executor({ task, env, bundle: refreshedBundle }),
        );
        const secondVerification = await env.verify();
        const secondRubric = task.rubric
          ? await evaluateRubric(
              task.rubric,
              { output: second.result.output, workspaceRoot: env.workspaceRoot, milestones: second.milestones },
              { envResult: secondVerification },
            )
          : undefined;
        const secondPassed = secondRubric ? secondRubric.passed : secondVerification.passed;
        const secondScore = secondRubric ? secondRubric.totalScore : secondVerification.score;
        const secondCritical = Boolean(secondVerification.criticalFailure || secondRubric?.criticalFailure);

        let sanityOk = true;
        let sanityReason = 'ok';
        if (intervention.actionKind !== 'local_repair' && options.quickSanityCheck) {
          const sanity = await options.quickSanityCheck();
          sanityOk = sanity.ok && !sanity.criticalFailure;
          sanityReason = sanity.reason ?? (sanityOk ? 'sanity passed' : 'sanity check failed');
        }

        const improved = secondScore > initialScore || (secondPassed && !initialPassed);
        if (!secondCritical && improved && sanityOk) {
          architectAdmitted = true;
          finalPassed = secondPassed;
          finalScore = secondScore;
          finalCritical = secondCritical;
          finalMilestones = second.milestones;
          finalSummary = secondVerification.summary;
          finalRun = second.result;
        } else {
          if (intervention.rollback) await intervention.rollback();
          sanityReason = secondCritical
            ? 'blocked: introduced critical failure'
            : !improved
              ? `rejected: no target improvement (${initialScore} -> ${secondScore})`
              : sanityReason;
        }

        options.exporter?.recordArchitect({
          domain: task.domain,
          taskId: task.id,
          sourceGroup: task.sourceGroup,
          split,
          actionKind: intervention.actionKind,
          mountedPackages: bundle.mountedNames,
          changedFiles: intervention.changedFiles,
          admitted: architectAdmitted,
          reason: architectAdmitted ? (intervention.note ?? 'admitted') : sanityReason,
          beforeScore: initialScore,
          afterScore: secondScore,
          criticalFailure: secondCritical,
        });
      }
    }

    // 3. Update live Capability Map (skip mutating shared graph during holdout eval)
    const exercisedCapabilities = [
      ...new Set([...(task.capabilities ?? []), ...bundle.providedCapabilities]),
    ];
    if (split !== 'holdout') {
      for (const capId of exercisedCapabilities.length ? exercisedCapabilities : [`domain:${task.domain}`]) {
        recordCapabilityObservation(graph, {
          id: capId,
          passed: finalPassed,
          frontierAssisted: Boolean(finalRun.frontierAssisted || architectIntervened),
          criticalFailure: finalCritical,
          compiledHit: Boolean(finalRun.compiledHit),
          turns: finalRun.turns,
          tokens: finalRun.tokens,
          sourceGroup: task.sourceGroup,
          environment: task.sandbox ?? 'git',
          ...(finalRun.failureMode && !finalPassed ? { failureMode: finalRun.failureMode } : {}),
        });
      }
      if (options.persistCapabilityGraph !== false) {
        saveCapabilityGraph(domainRoot, graph);
      }
    }

    // 4. Export executor trajectory stream (cleanly blocked if split === 'holdout')
    options.exporter?.recordExecutor({
      domain: task.domain,
      taskId: task.id,
      taskFamily: task.taskFamily,
      sourceGroup: task.sourceGroup,
      split,
      modelId: finalRun.modelId,
      mountedPackages: bundle.mountedNames,
      capabilities: exercisedCapabilities,
      passed: finalPassed,
      reward: finalScore,
      criticalFailure: finalCritical,
      frontierAssisted: Boolean(finalRun.frontierAssisted || architectIntervened),
      compiledHit: Boolean(finalRun.compiledHit),
      turns: finalRun.turns ?? 1,
      tokens: finalRun.tokens ?? 0,
      milestones: finalMilestones,
      verifierSummary: finalSummary,
      traceSummary: finalRun.traceSummary,
    });

    return {
      taskId: task.id,
      domain: task.domain,
      split,
      mountedPackages: bundle.mountedNames,
      initialPassed,
      finalPassed,
      initialScore,
      finalScore,
      criticalFailure: finalCritical,
      architectIntervened,
      architectAdmitted,
      milestones: finalMilestones,
      verifierSummary: finalSummary,
      warnings: bundle.warnings,
    };
  } finally {
    await env.dispose();
  }
}

export type ConsolidationReport = {
  domainRoot: string;
  graduated: Array<{ target: string; count: number; skillPath: string }>;
  pruned: Array<{ target: string; removedCount: number }>;
  weakCapabilities: WeakCapabilitySummary[];
  packageCount: number;
};

/**
 * Periodic cleanup & compression ("sleep") pass for a living domain codebase:
 * graduates high-lift KB lessons into readable `SKILL.md` playbooks, optionally prunes
 * negative-lift/stale KB bloat, and ranks weak capabilities for targeted practice.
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
