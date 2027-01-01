/**
 * Unified Four-Channel Training Stream Exporter + Fail-Closed Task Eligibility.
 *
 * Writes rich, provenance-tagged JSONL records from living-domain evolution runs:
 *  1. `architect_trajectories.jsonl` (decisions, inputs, actual file diffs, sanity check, outcomes)
 *  2. `executor_trajectories.jsonl` (EVERY attempt — both initial failed & repaired — linked by attemptId,
 *     with callStore callId, actions, workspace diff, milestones, separated costs, and provenance)
 *  3. `adaptation_episodes.jsonl` (before/after lift, cost deltas, method, admission)
 *  4. `kb_curation_episodes.jsonl` (curation actions with taskIds/sourceGroups for strict exclusion checks)
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { MilestoneEvent } from '../runtime/milestones.js';

export type EvolutionSplit = 'train' | 'sanity' | 'holdout';
export type TaskEligibility = 'trainable' | 'sanity_only' | 'holdout' | 'blocked_unknown';

export type TaskEligibilityResult = {
  eligibility: TaskEligibility;
  canLearn: boolean;
  canExport: boolean;
  canMutateSharedState: boolean;
  reason: string;
};

/**
 * Resolve task eligibility ONCE before execution (fail closed on missing/unknown splits or any exclusion hit).
 */
export function resolveTaskEligibility(
  task: { id: string; split?: string; sourceGroup?: string; taskFamily?: string },
  excludedIds?: ReadonlySet<string> | readonly string[],
): TaskEligibilityResult {
  const excluded = excludedIds instanceof Set ? excludedIds : new Set(excludedIds ?? []);
  if (excluded.has(task.id)) {
    return {
      eligibility: 'holdout',
      canLearn: false,
      canExport: false,
      canMutateSharedState: false,
      reason: `task id "${task.id}" is in exclusion registry`,
    };
  }
  if (task.sourceGroup && excluded.has(task.sourceGroup)) {
    return {
      eligibility: 'holdout',
      canLearn: false,
      canExport: false,
      canMutateSharedState: false,
      reason: `sourceGroup "${task.sourceGroup}" is in exclusion registry`,
    };
  }
  if (task.taskFamily && excluded.has(task.taskFamily)) {
    return {
      eligibility: 'holdout',
      canLearn: false,
      canExport: false,
      canMutateSharedState: false,
      reason: `taskFamily "${task.taskFamily}" is in exclusion registry`,
    };
  }

  if (task.split === 'holdout') {
    return {
      eligibility: 'holdout',
      canLearn: false,
      canExport: false,
      canMutateSharedState: false,
      reason: 'explicit holdout split',
    };
  }
  if (task.split === 'sanity') {
    return {
      eligibility: 'sanity_only',
      canLearn: false,
      canExport: false,
      canMutateSharedState: false,
      reason: 'sanity check split (read-only verification only)',
    };
  }
  if (task.split === 'train') {
    return {
      eligibility: 'trainable',
      canLearn: true,
      canExport: true,
      canMutateSharedState: true,
      reason: 'explicit train split cleared of exclusions',
    };
  }
  return {
    eligibility: 'blocked_unknown',
    canLearn: false,
    canExport: false,
    canMutateSharedState: false,
    reason: `missing or unknown split "${String(task.split)}" (fail closed)`,
  };
}

/** Load an exclusion registry from JSON (array or `{ excludedIds: [...] }`) or newline-delimited text. */
export function loadExclusionIds(filePath: string): Set<string> {
  const abs = resolve(filePath);
  if (!existsSync(abs)) return new Set();
  const raw = readFileSync(abs, 'utf8').trim();
  if (!raw) return new Set();
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return new Set(parsed.map(String).filter(Boolean));
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const list = Array.isArray(obj.excludedIds)
        ? obj.excludedIds
        : Array.isArray(obj.exclusions)
          ? obj.exclusions
          : [];
      return new Set(list.map(String).filter(Boolean));
    }
  }
  return new Set(
    raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#')),
  );
}

export type RunProvenance = {
  codeRevision?: string;
  codeDirty?: boolean;
  isolatedWorkspace?: boolean;
  sourceDomainRoot?: string;
  workingDomainRoot?: string;
  memoryVersion?: string;
  notesStoreDigest?: string;
  packageVersions?: Record<string, string>;
  environmentKind?: string;
  dockerImage?: string;
  verifierIdentity?: string;
  callStoreDir?: string;
};

export type SeparatedLearningCosts = {
  initialTokens: number;
  initialTurns: number;
  diagnosisTokens: number;
  architectTokens: number;
  retryTokens: number;
  retryTurns: number;
  verificationMs: number;
  /** Total tokens spent across initial + diagnosis + architect + retry. */
  totalLearningTokens: number;
  /** Tokens spent in serving the final accepted attempt. */
  servingTokens: number;
};

export type ArchitectTrajectoryRecord = {
  schema: 'natlang.train.architect/v1';
  timestamp: string;
  domain: string;
  taskId: string;
  taskFamily?: string;
  sourceGroup?: string;
  split: EvolutionSplit;
  attemptId: string;
  failedAttemptId: string;
  retryAttemptId?: string;
  architectModelId?: string;
  usedStrongerModel: boolean;
  callId?: string;
  actionKind: 'local_repair' | 'shared_package_edit' | 'refactor' | 'compile' | 'retire';
  mountedPackages: string[];
  inputSummary: string;
  decisionSummary?: string;
  changedFiles: string[];
  fileDiffs: Record<string, string>;
  sanityCheckRan: boolean;
  admitted: boolean;
  admissionTier?: 'student_verified' | 'reference_verified';
  reason: string;
  tokens: number;
  beforeScore: number;
  afterScore: number;
  criticalFailure: boolean;
  /** Canonical compacted `trajectoryTurn` records (context messages, tools, assistant calls, RL captures). */
  trajectory?: readonly Record<string, unknown>[];
  /** Whole-episode execution graph nodes (`model_turn`, `block_write`, `block_read`). */
  executionGraph?: readonly Record<string, unknown>[];
  /** Optional asynchronous horizon settlement metadata (multi-horizon trading / delayed RL). */
  horizonMs?: number;
  settledAt?: number;
  shadowGroupId?: string;
  policyVersion?: number;
  regimeTag?: string;
  portfolioMetrics?: Record<string, unknown>;
  provenance?: RunProvenance;
};

export type ExecutorTrajectoryRecord = {
  schema: 'natlang.train.executor/v1';
  timestamp: string;
  domain: string;
  taskId: string;
  taskFamily?: string;
  sourceGroup?: string;
  split: EvolutionSplit;
  attemptId: string;
  attemptIndex: number;
  pairedWithAttemptId?: string;
  modelId?: string;
  callId?: string;
  mountedPackages: string[];
  mountedCapabilities: string[];
  exercisedCapabilities: string[];
  /** Mounted `.nl` procedures and crisp TS helpers actually invoked during execution. */
  calledProcedures?: string[];
  /** Count of nested NatLang child invocations (`parentCallId !== null`, e.g. `nl(...)` or `.nl` subcalls). */
  nestedChildCalls?: number;
  /** Local weight adapters / JIT adapters active during execution. */
  activeWeightAdapters?: string[];
  /** Native soft-prompt states active during execution. */
  activeSoftStates?: string[];
  /** Experience KB record IDs retrieved and actually injected into the prompt during this attempt. */
  retrievedKbIds?: string[];
  appliedKbIds?: string[];
  prompt: string;
  output?: unknown;
  actions?: readonly unknown[];
  workspaceDiff?: string;
  passed: boolean;
  reward: number;
  criticalFailure: boolean;
  strongerModelAssisted: boolean;
  teacherDemonstration?: boolean;
  compiledHit: boolean;
  turns: number;
  tokens: number;
  costs?: SeparatedLearningCosts;
  milestones: MilestoneEvent[];
  verifierSummary: string;
  traceSummary?: string;
  /** Canonical compacted `trajectoryTurn` records (context messages, tools, assistant calls, exact RL sampling captures). */
  trajectory?: readonly Record<string, unknown>[];
  /** Whole-episode execution graph nodes (`model_turn`, `block_write`, `block_read`). */
  executionGraph?: readonly Record<string, unknown>[];
  /** Optional asynchronous horizon settlement metadata (multi-horizon trading / delayed RL). */
  horizonMs?: number;
  settledAt?: number;
  shadowGroupId?: string;
  policyVersion?: number;
  regimeTag?: string;
  portfolioMetrics?: Record<string, unknown>;
  provenance?: RunProvenance;
};

export type AdaptationEpisodeRecord = {
  schema: 'natlang.train.adaptation/v1';
  timestamp: string;
  domain: string;
  taskId: string;
  taskFamily?: string;
  sourceGroup?: string;
  split: EvolutionSplit;
  beforeAttemptId?: string;
  afterAttemptId?: string;
  method: 'nl_procedure' | 'crisp_helper' | 'kb' | 'prompt_refactor' | 'decision_calibration' | 'crisp_fast_path' | 'latent_ttt' | 'weight_adapter';
  targetComponent: string;
  beforePassed: boolean;
  afterPassed: boolean;
  beforeScore?: number;
  afterScore?: number;
  beforeCostTokens?: number;
  afterCostTokens?: number;
  admitted: boolean;
  provenance?: RunProvenance;
};

export type KbCurationEpisodeRecord = {
  schema: 'natlang.train.kb-curation/v1';
  timestamp: string;
  domain: string;
  taskId?: string;
  taskIds?: readonly string[];
  sourceGroup?: string;
  sourceGroups?: readonly string[];
  split?: EvolutionSplit;
  action: 'SKIP' | 'ADD' | 'MERGE' | 'REPLACE' | 'GRADUATE' | 'RETIRE';
  scope: string;
  recordId: string;
  text?: string;
  observedLift?: number;
  uses?: number;
  reason?: string;
};

export type CausalNoteOutcomeRecord = {
  schema: 'natlang.causal-note-outcome/v1';
  timestamp: string;
  domain: string;
  taskId: string;
  taskFamily?: string;
  sourceGroup?: string;
  split?: EvolutionSplit;
  query: string;
  noteId: string;
  noteScope?: string;
  noteText?: string;
  passedWithNotes: boolean;
  passedWithoutNotes: boolean;
  scoreWithNotes: number;
  scoreWithoutNotes: number;
  deltaScore: number;
  label: 'helped' | 'hurt' | 'neutral';
  provenance?: RunProvenance;
};

export type FourChannelExporterOptions = {
  outDir: string;
  /** Task IDs, source groups, or task families forbidden from training export. */
  excludedIds?: ReadonlySet<string> | readonly string[];
};

export class FourChannelExporter {
  readonly outDir: string;
  readonly excluded: ReadonlySet<string>;
  readonly counts = {
    architect: 0,
    executor: 0,
    adaptation: 0,
    kbCuration: 0,
    causalNoteOutcomes: 0,
    skippedIneligible: 0,
  };

  constructor(options: FourChannelExporterOptions) {
    this.outDir = resolve(options.outDir);
    this.excluded = options.excludedIds instanceof Set ? new Set(options.excludedIds) : new Set(options.excludedIds ?? []);
    mkdirSync(this.outDir, { recursive: true });
  }

  private isBlocked(meta: {
    split?: string;
    taskId?: string;
    taskIds?: readonly string[];
    sourceGroup?: string;
    sourceGroups?: readonly string[];
    taskFamily?: string;
    allowUnassignedSplit?: boolean;
  }): boolean {
    if (!meta.allowUnassignedSplit && meta.split !== 'train') return true;
    if (meta.split && meta.split !== 'train') return true;
    if (meta.taskId && this.excluded.has(meta.taskId)) return true;
    if (meta.sourceGroup && this.excluded.has(meta.sourceGroup)) return true;
    if (meta.taskFamily && this.excluded.has(meta.taskFamily)) return true;
    if (meta.taskIds?.some((id) => this.excluded.has(id))) return true;
    if (meta.sourceGroups?.some((g) => this.excluded.has(g))) return true;
    return false;
  }

  private write(fileName: string, record: object): void {
    appendFileSync(join(this.outDir, fileName), `${JSON.stringify(record)}\n`, 'utf8');
  }

  recordArchitect(record: Omit<ArchitectTrajectoryRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked(record)) {
      this.counts.skippedIneligible++;
      return false;
    }
    this.write('architect_trajectories.jsonl', {
      schema: 'natlang.train.architect/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.architect++;
    return true;
  }

  recordExecutor(record: Omit<ExecutorTrajectoryRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked(record)) {
      this.counts.skippedIneligible++;
      return false;
    }
    this.write('executor_trajectories.jsonl', {
      schema: 'natlang.train.executor/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.executor++;
    return true;
  }

  recordAdaptation(record: Omit<AdaptationEpisodeRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked(record)) {
      this.counts.skippedIneligible++;
      return false;
    }
    this.write('adaptation_episodes.jsonl', {
      schema: 'natlang.train.adaptation/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.adaptation++;
    return true;
  }

  recordKbCuration(record: Omit<KbCurationEpisodeRecord, 'schema' | 'timestamp'>): boolean {
    // Consolidation records must carry taskIds/sourceGroups when derived from tasks so exclusions apply.
    if (this.isBlocked({ ...record, allowUnassignedSplit: true })) {
      this.counts.skippedIneligible++;
      return false;
    }
    this.write('kb_curation_episodes.jsonl', {
      schema: 'natlang.train.kb-curation/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.kbCuration++;
    return true;
  }

  recordCausalNoteOutcome(record: Omit<CausalNoteOutcomeRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked({ ...record, allowUnassignedSplit: true })) {
      this.counts.skippedIneligible++;
      return false;
    }
    this.write('causal_note_outcomes.jsonl', {
      schema: 'natlang.causal-note-outcome/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.causalNoteOutcomes++;
    return true;
  }
}
