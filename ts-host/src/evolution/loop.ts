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
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
  DockerSandboxEnvironment,
  GitWorktreeEnvironment,
  HARDENED_GIT_FLAGS,
  sanitizeGitConfigForHost,
  type EnvironmentVerifierResult,
  type ResettableEnvironment,
  type SecurityPolicy,
} from '../environments/index.js';
import { loadCallableFolder, type ItemRecord, type ModuleRecord } from '../runtime/loader.js';
import { nodeSourceFiles } from '../runtime/node-source-files.js';
import { checkProject, nodeProjectFiles } from '../compiler/node-project.js';
import { checkDomainAndPackages } from '../compiler/project.js';
import type { DurableSupportRecord, PendingCallTraceRecord } from '../runtime/jit.js';
import { openFileDurableJitSupportStore } from '../runtime/jit-support-store-node.js';
import { isExperienceScope, type ExperienceScope } from '../memory/experience-kb.js';
import { checkKbLessonHygiene, isTaskDiaryNoise, retrieveFromProjectKbEntries, type ProjectKbEntry } from '../memory/project-kb.js';
import { openUnifiedMemory } from '../memory/unified-store.js';
import { attributeFailedAttemptCausal, type FailedAttemptCausalSummary } from '../optimization/causal.js';
import { selectParetoCandidate, type ParetoCandidateScore } from '../optimization/pareto.js';
import {
  discoverDomainPackages,
  matchDomainPackages,
  mountDomainPackages,
  type CapabilityObservation,
  type DiscoveredDomainPackage,
  type MountedDomainBundle,
  type WeakCapabilitySummary,
} from '../package/domain-packages.js';
import { withMilestoneCollector, type MilestoneEvent } from '../runtime/milestones.js';
import { copyDomainForCandidate } from './domain-copy.js';
import type { DomainTaskSpec } from './domain-types.js';
import { buildVerifiedExemplar, recordVerifiedExemplar } from './exemplar-bank.js';
import {
  archivePathForDomain,
  loadParetoArchive,
  registerArchiveCandidate,
  saveParetoArchive,
} from './pareto-archive.js';
import type { AuditLogEntry } from './simulated-tools.js';
import { evaluateRubric, type RubricEvaluation, type RubricSpec } from '../rubric/index.js';
import {
  FourChannelExporter,
  resolveTaskEligibility,
  type EvolutionSplit,
  type RunProvenance,
  type SeparatedLearningCosts,
  type TaskEligibility,
} from './exporter.js';
import {
  evaluateCandidateActionSignals,
  type CandidateForSelection,
  type CandidateSelectionResult,
  type SpecViolation,
} from './spec-critic.js';

export type { DomainTaskSpec } from './domain-types.js';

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
  /** Mounted `.nl` procedures and crisp TS helpers actually invoked during execution. */
  calledProcedures?: string[];
  /** Count of nested NatLang child invocations (`parentCallId !== null`). */
  nestedChildCalls?: number;
  /** Local weight adapters / JIT adapters active during execution. */
  activeWeightAdapters?: string[];
  /** Native soft-prompt states active during execution. */
  activeSoftStates?: string[];
  /** Experience KB record IDs retrieved / injected into the prompt during execution. */
  retrievedKbIds?: string[];
  appliedKbIds?: string[];
  actions?: readonly unknown[];
  trajectory?: readonly Record<string, unknown>[];
  executionGraph?: readonly Record<string, unknown>[];
  traceSummary?: string;
  failureMode?: string;
  /** Final hidden ground-truth state of any mounted `task.simulatedServices` (strictly outside agent workspace). */
  simulatedToolState?: Record<string, Record<string, unknown>>;
  /** Immutable audit log recorded by `SimulatedEnterpriseToolHost` during the run. */
  simulatedToolAuditLog?: readonly AuditLogEntry[];
  /** Opt-in adversarial spec-critic telemetry (omitted when spec-critic is disabled). */
  specCriticRan?: boolean;
  specCriticViolations?: readonly SpecViolation[];
  specCriticRepaired?: boolean;
  /** Latest deterministic post-write auto-check diagnostics per written file. */
  autoChecks?: Record<string, string>;
  /**
   * Optional post-verification oracle feedback hook attached when JIT site compilation is active.
   * Invoked by `runLivingEvolutionStep` after `env.verify()` completes so T1/T2/T3 JIT receives
   * verified oracle support (`recordDelayedOutcome` / `recordVerifiedJitSupport`) under `'oracle_only'`.
   */
  recordOracleOutcome?: (outcome: {
    passed: boolean;
    score: number;
    criticalFailure?: boolean;
    summary?: string;
    taskId?: string;
    sourceGroup?: string;
  }) => Promise<number> | number;
};

export type DomainExecutorFn = (ctx: {
  task: DomainTaskSpec;
  env: ResettableEnvironment;
  bundle: MountedDomainBundle;
  attemptIndex: number;
  domainRoot: string;
  /** Optional remaining wall-clock budget in seconds (set for staged best-of-N candidate >= 1). */
  remainingSeconds?: number;
  /** Optional KB record IDs suppressed during paired causal counterfactual note evaluation. */
  suppressKbIds?: readonly string[];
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
  /** Set when the architect call failed or quiesced; candidate edits are discarded while costs/warnings are preserved. */
  failed?: boolean;
  failureReason?: string;
  trajectory?: readonly Record<string, unknown>[];
  executionGraph?: readonly Record<string, unknown>[];
};

export type EvolutionSelectionStrategy = 'greedy' | 'pareto';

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
  /** 1-based refinement round index when `maxArchitectRounds > 1`. */
  round?: number;
  /** Concrete failure or sanity-regression feedback from the previous refinement round, if any. */
  previousRoundFeedback?: string;
  /** Compact causal culprit summary produced by `attributeFailedAttemptCausal`. */
  causalSummary?: string;
  /** Structured causal culprit attribution for the failed attempt. */
  causalAttribution?: FailedAttemptCausalSummary;
  /** Why the Architect was triggered (`'failure'` on failing attempts, `'expensive_pass'` on slow/high-token passes). */
  triggerReason?: 'failure' | 'expensive_pass';
  /** Turns spent on the initial executor attempt. */
  initialTurns?: number;
  /** Tokens spent on the initial executor attempt. */
  initialTokens?: number;
}) => Promise<ArchitectInterventionResult | null> | ArchitectInterventionResult | null;

export type QuickSanityCheckContext = {
  changedFiles: readonly string[];
  newlyAddedKbRecords: readonly ProjectKbEntry[];
};

export type EvolutionStepResult = {
  taskId: string;
  domain: string;
  eligibility: TaskEligibility;
  split?: EvolutionSplit;
  initialAttemptId?: string;
  mountedPackages: string[];
  appliedKbIds?: string[];
  compiledHit?: boolean;
  initialPassed: boolean;
  finalPassed: boolean;
  initialScore: number;
  finalScore: number;
  criticalFailure: boolean;
  architectIntervened: boolean;
  architectAdmitted: boolean;
  admissionTier?: 'student_verified' | 'reference_verified';
  selectionStrategy?: EvolutionSelectionStrategy;
  paretoFrontier?: readonly ParetoCandidateScore[];
  sanityCheckRan: boolean;
  costs: SeparatedLearningCosts;
  milestones: MilestoneEvent[];
  verifierSummary: string;
  failureMode?: string;
  traceSummary?: string;
  warnings: string[];
  /** Opt-in adversarial spec-critic telemetry (omitted when spec-critic is disabled). */
  specCriticRan?: boolean;
  specCriticViolations?: readonly SpecViolation[];
  specCriticRepaired?: boolean;
  /** Latest deterministic post-write auto-check diagnostics per written file. */
  autoChecks?: Record<string, string>;
  /** Number of parallel candidates generated when `bestOfN > 1` (omitted when 1). */
  bestOfN?: number;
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

/**
 * Normalize a task's `verifierCommand` defensively: accept either a shell command string or
 * a JSON string array (`argv`), shell-quoting array elements safely (`shlex`-style single-quote
 * escaping) instead of letting JS `.toString()` join them with commas.
 */
export function normalizeVerifierCommand(command: string | readonly string[] | undefined): string | undefined {
  if (command === undefined || command === null) return undefined;
  if (typeof command === 'string') return command;
  if (Array.isArray(command)) {
    if (command.length === 0) return undefined;
    return command
      .map((raw) => {
        const s = String(raw);
        if (s.length > 0 && /^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
        return `'${s.replace(/'/g, "'\\''")}'`;
      })
      .join(' ');
  }
  return String(command);
}

let cachedDockerAvailable: boolean | undefined;
function isDockerDaemonAvailable(): boolean {
  if (cachedDockerAvailable !== undefined) return cachedDockerAvailable;
  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3_000,
    });
    cachedDockerAvailable = true;
  } catch {
    cachedDockerAvailable = false;
  }
  return cachedDockerAvailable;
}

export async function createTaskEnvironment(task: DomainTaskSpec): Promise<ResettableEnvironment> {
  const verifierCommand = normalizeVerifierCommand(task.verifierCommand);
  const useDocker =
    task.sandbox === 'docker'
    || (task.sandbox === undefined && Boolean(task.dockerImage) && isDockerDaemonAvailable());
  if (useDocker) {
    return DockerSandboxEnvironment.create({
      id: task.id,
      sourceDir: task.sourceDir,
      image: task.dockerImage,
      containerWorkdir: task.containerWorkdir,
      verifierCommand,
      verifierDir: task.verifierDir,
      verifierFn: task.verifierFn,
      security: task.security,
    });
  }
  return GitWorktreeEnvironment.create({
    id: task.id,
    sourceDir: task.sourceDir,
    verifierCommand,
    verifierDir: task.verifierDir,
    verifierFn: task.verifierFn,
    security: task.security,
  });
}

function readGitProvenance(dir: string): { codeRevision?: string; codeDirty?: boolean } {
  try {
    const rev = execFileSync('git', [...HARDENED_GIT_FLAGS, 'rev-parse', 'HEAD'], {
      cwd: dir,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' },
    })
      .toString('utf8')
      .trim();
    const status = execFileSync('git', [...HARDENED_GIT_FLAGS, 'status', '--porcelain'], {
      cwd: dir,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' },
    })
      .toString('utf8')
      .trim();
    return { codeRevision: rev, codeDirty: status.length > 0 };
  } catch {
    return {};
  }
}

export function captureWorkspaceDiff(workspaceRoot: string): string | undefined {
  try {
    if (!sanitizeGitConfigForHost(workspaceRoot)) return undefined;
    const out = execFileSync('git', [...HARDENED_GIT_FLAGS, 'diff', '--no-ext-diff', '--no-textconv', '--no-color'], {
      cwd: workspaceRoot,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
      },
    }).toString('utf8');
    return out.trim() ? out.slice(0, 16_000) : undefined;
  } catch {
    return undefined;
  }
}

const SKIPPED_DIFF_DIRS = new Set(['.git', 'node_modules', 'meta-bank', 'hkb', 'weights', 'calls']);
const SKIPPED_DIFF_EXTS = /\.(?:safetensors|pt|pth|bin|gguf|sqlite|sqlite-wal|sqlite-shm|db|npz|npy|parquet|arrow)$/i;
const MAX_TREE_DIFF_FILE_BYTES = 4 * 1024 * 1024;

function listTreeFiles(root: string): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_DIFF_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        if (SKIPPED_DIFF_EXTS.test(entry.name)) continue;
        try {
          if (statSync(full).size > MAX_TREE_DIFF_FILE_BYTES) continue;
          const rel = relative(root, full).split(sep).join('/');
          map.set(rel, readFileSync(full, 'utf8'));
        } catch {
          // Skip unreadable or oversized binary files.
        }
      }
    }
  };
  walk(root);
  return map;
}

const INTERNAL_BOOKKEEPING_DIFF_RE =
  /(?:^|\/)\.natlang\/(?:jit-support\.jsonl|capabilities\/graph\.json|kb\/lattice_state\.pt|kb\/causal_note_outcomes\.jsonl)$/;

function isInternalBookkeepingPath(rel: string): boolean {
  return INTERNAL_BOOKKEEPING_DIFF_RE.test(rel.replace(/\\/g, '/'));
}

export function classifyAdaptationTarget(
  changedFiles: readonly string[],
  actionKind: ArchitectInterventionResult['actionKind'],
  fallbackTarget: string,
): {
  method: 'nl_procedure' | 'crisp_helper' | 'kb' | 'prompt_refactor' | 'crisp_fast_path';
  targetComponent: string;
} {
  const substantive = changedFiles.filter((f) => !isInternalBookkeepingPath(f));
  const nlFile = substantive.find((f) => f.endsWith('.nl'));
  const tsFile = substantive.find((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));
  const skillFile = substantive.find((f) => f === 'SKILL.md' || f.endsWith('/SKILL.md'));
  const kbFile = substantive.find((f) => f.endsWith('.natlang/kb/store.json'));
  const targetComponent = nlFile ?? tsFile ?? skillFile ?? kbFile ?? substantive[0] ?? fallbackTarget;

  if (actionKind === 'compile') {
    return { method: 'crisp_fast_path', targetComponent };
  }
  if (nlFile) {
    return { method: 'nl_procedure', targetComponent };
  }
  if (tsFile) {
    return { method: 'crisp_helper', targetComponent };
  }
  if (
    actionKind === 'local_repair' ||
    (substantive.length > 0 && substantive.every((f) => f.endsWith('.natlang/kb/store.json')))
  ) {
    return { method: 'kb', targetComponent };
  }
  return { method: 'prompt_refactor', targetComponent };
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
    if (isInternalBookkeepingPath(rel)) continue;
    const prevText = before.get(rel);
    if (prevText !== nextText) {
      changedFiles.push(rel);
      const bounded =
        nextText.length <= 4800
          ? nextText
          : `${nextText.slice(0, 2000)}\n... [${nextText.length - 4000} chars omitted] ...\n${nextText.slice(-2000)}`;
      const preview =
        prevText === undefined
          ? `+++ ${rel} (new file, ${nextText.length} chars)\n${bounded}`
          : `--- ${rel}\n+++ ${rel}\n[before ${prevText.length} chars -> after ${nextText.length} chars]\n${bounded}`;
      fileDiffs[rel] = preview;
    }
  }
  for (const rel of before.keys()) {
    if (isInternalBookkeepingPath(rel)) continue;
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

const TRIVIAL_EXPLORATION_CMD_RE =
  /^(?:ls|ll|la|pwd|cat|head|tail|echo|printf|uname|find|cd|tree|file|wc|which|type|stat|env|id|whoami|grep|rg|du|df|date|true)\b/;

function isSubstantiveReusableCommand(cmd: string): boolean {
  const parts = cmd
    .split(/\s*(?:&&|\|\||;)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return false;
  return parts.some((p) => !TRIVIAL_EXPLORATION_CMD_RE.test(p));
}

function extractSuccessKbLesson(options: {
  task: DomainTaskSpec;
  mountedPackages: readonly string[];
  actions?: readonly unknown[];
  summary?: string;
}): { scope: ExperienceScope; text: string } | null {
  const actions = Array.isArray(options.actions) ? options.actions : [];
  const okCommands: string[] = [];
  for (const raw of actions) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as { tool?: unknown; ok?: unknown; args?: unknown };
    if (rec.ok !== true) continue;
    if (rec.tool === 'env.exec' && rec.args && typeof rec.args === 'object') {
      const cmd = String((rec.args as { command?: unknown }).command ?? '').trim().replace(/\s+/g, ' ');
      if (cmd.length >= 10 && cmd.length <= 160 && !cmd.includes('\n') && isSubstantiveReusableCommand(cmd)) {
        const cleaned = cmd
          .replace(/\/tmp\/[^\s'"]+/g, '<tmp>')
          .replace(/\/app\/task_file\/[^\s'"]+/g, '<task-file>');
        if (!okCommands.includes(cleaned)) okCommands.push(cleaned);
      }
    }
  }
  const rawSummary = String(options.summary ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\/app\/task_file\/[^\s'"]+/g, '<task-file>');
  // Require substantive reusable engineering signal; never dump raw exploration command diaries into the KB.
  if (rawSummary.length < 70 || (!okCommands.length && rawSummary.length < 110)) return null;

  const firstLine = options.task.prompt
    .split(/[\n.!?]/)
    .map((s) => s.trim())
    .find((s) => s.length >= 16);
  const topic = (firstLine ?? options.task.taskFamily ?? options.task.domain)
    .replace(/^#+\s*task\s*:\s*/i, '')
    .slice(0, 120);
  const cmdPart = okCommands.length ? ` Pattern: ${okCommands.slice(0, 2).join(' ; ')}.` : '';
  const text = `${topic} — ${rawSummary.slice(0, 260)}${cmdPart}`.trim().slice(0, 520);
  if (text.length < 70 || !checkLessonGraduationHygiene(text).ok) return null;

  const primaryPkg = options.mountedPackages.find((p) => p !== 'platform-linux-docker') ?? options.mountedPackages[0];
  const scope = (primaryPkg ? `pkg:${primaryPkg}` : `domain:${options.task.domain}`) as ExperienceScope;
  return { scope, text };
}

const KNOWN_BUILTIN_CAMEL_CALLS = new Set([
  // NatLang sandbox / runtime / eval APIs
  'writeFile', 'readFile', 'listFiles', 'editFile', 'patchFile', 'sliceOutput', 'searchOutput',
  'readSkill', 'spawnInspector', 'askBatch', 'compressOutput', 'iterateOn', 'withMeasure', 'withLimit',
  'readText', 'writeText', 'checkDomain', 'scaffoldPackage', 'recordOutcome', 'curateWithCanaryGuard',
  'returnResult', 'compactHistory', 'readPage', 'readCode', 'listLessons', 'addLesson', 'retireLesson',
  'mergeLessonsFrom', 'compactLessons', 'asNatlangService',
  // Standard JS/TS / Node / Python / Web camelCase methods & helpers
  'toString', 'valueOf', 'hasOwnProperty', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf',
  'toLowerCase', 'toUpperCase', 'charAt', 'charCodeAt', 'slice', 'splice', 'concat', 'forEach',
  'flatMap', 'findIndex', 'findLast', 'findLastIndex', 'reduceRight', 'toSorted', 'toReversed', 'toSpliced',
  'isArray', 'fromEntries', 'defineProperty', 'getPrototypeOf', 'getOwnPropertyNames', 'getOwnPropertyDescriptor',
  'hasOwn', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'parseInt', 'parseFloat',
  'isFinite', 'isNaN', 'isInteger', 'isSafeInteger', 'encodeURIComponent', 'decodeURIComponent',
  'readFileSync', 'writeFileSync', 'existsSync', 'mkdirSync', 'readdirSync', 'rmSync', 'chmodSync',
  'execFileSync', 'execSync', 'spawnSync', 'statSync', 'lstatSync', 'realpathSync', 'readlinkSync',
  'unlinkSync', 'renameSync', 'copyFileSync', 'cpSync', 'appendFileSync', 'openSync', 'closeSync',
  'writeSync', 'readSync', 'toFixed', 'toPrecision', 'toExponential', 'toISOString', 'toLocaleString',
  'getTime', 'getFullYear', 'getMonth', 'getDate', 'getHours', 'getMinutes', 'getSeconds', 'getMilliseconds',
  'trimStart', 'trimEnd', 'padStart', 'padEnd', 'replaceAll', 'matchAll', 'localeCompare',
  'fromCharCode', 'fromCodePoint', 'codePointAt', 'allSettled', 'addEventListener', 'removeEventListener',
  'querySelector', 'querySelectorAll', 'getElementById', 'createElement', 'appendChild', 'removeChild',
  'setAttribute', 'getAttribute', 'hasAttribute', 'preventDefault', 'stopPropagation', 'arrayBuffer', 'getReader',
]);

const KNOWN_EXTERNAL_RECEIVERS = new Set([
  // Standard JS/Node/Web globals & stdlib modules
  'JSON', 'Math', 'Object', 'Array', 'Number', 'String', 'Date', 'Promise', 'RegExp', 'Map', 'Set',
  'WeakMap', 'WeakSet', 'Symbol', 'BigInt', 'Error', 'Buffer', 'Reflect', 'Intl', 'URL', 'URLSearchParams',
  'TextEncoder', 'TextDecoder', 'console', 'process', 'globalThis', 'window', 'document', 'navigator',
  'crypto', 'fs', 'path', 'os', 'child_process', 'http', 'https', 'net', 'tls', 'dns', 'stream',
  'zlib', 'util', 'vm', 'assert', 'timers',
  // Standard Python / Java / C++ libraries & namespaces
  'plt', 'np', 'pd', 're', 'sys', 'subprocess', 'shutil', 'sqlite3', 'datetime', 'collections',
  'itertools', 'functools', 'unittest', 'pytest', 'logging', 'argparse', 'json', 'csv', 'xml',
  'urllib', 'requests', 'flask', 'django', 'torch', 'tf', 'cv2', 'sklearn', 'scipy', 'sympy',
  'matplotlib', 'seaborn', 'PIL', 'Image', 'System', 'Collections', 'Arrays', 'Files', 'Paths',
  'Objects', 'Optional', 'Stream', 'Collectors', 'Integer', 'Double', 'Long', 'Boolean',
  'BigDecimal', 'BigInteger', 'LocalDate', 'LocalDateTime', 'Instant', 'Duration', 'Pattern',
  'Matcher', 'Runtime', 'Thread', 'ProcessBuilder', 'DriverManager', 'PreparedStatement', 'ResultSet', 'std',
]);

/** Collect all real exported function/module names from `.ts` and `.nl` files in a package (and optional domain kernel). */
export function collectPackageExportedHelpers(dirAbs: string): Set<string> {
  const out = new Set<string>();
  if (!existsSync(dirAbs)) return out;
  const collectItems = (items: Record<string, ItemRecord>) => {
    for (const [name, item] of Object.entries(items)) {
      out.add(name);
      if (item.kind === 'module') {
        const mod = item as ModuleRecord;
        for (const expName of Object.keys(mod.exports ?? {})) {
          if (expName !== 'default') out.add(expName);
        }
        if (mod.codebase) collectItems(mod.codebase);
      } else if (item.kind === 'natlang' || item.kind === 'namespace') {
        if (item.codebase) collectItems(item.codebase);
      }
    }
  };
  try {
    collectItems(loadCallableFolder(dirAbs, nodeSourceFiles(dirAbs)));
  } catch {
    // Fallback: regex scan exported `.ts` function names and `.nl` basenames if package fails full load.
    try {
      for (const entry of readdirSync(dirAbs, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        if (entry.name.endsWith('.nl')) {
          out.add(entry.name.slice(0, -3));
        } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
          out.add(entry.name.slice(0, -3));
          const src = readFileSync(join(dirAbs, entry.name), 'utf8');
          for (const m of src.matchAll(/\bexport\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
            if (m[1]) out.add(m[1]);
          }
        }
      }
    } catch { /* ignore */ }
  }
  return out;
}

/**
 * Collect exported helper name sets for every package in a domain, including both the domain
 * `kernel/` exports and the transitive exports of sibling packages listed in `manifest.dependencies`.
 * Shared by `consolidateDomainWorkspace` and `evolve promote` so cross-package dependency helpers
 * (e.g. `build-c-cpp` calling `polyglot-build-test`) pass SKILL.md hygiene verification.
 */
export function collectDomainPackageExportSets(
  domainRoot: string,
  discovered?: readonly DiscoveredDomainPackage[],
): {
  kernelExports: Set<string>;
  pkgExportsById: Map<string, Set<string>>;
  allDomainExports: Set<string>;
} {
  const root = resolve(domainRoot);
  const packages = discovered ?? discoverDomainPackages(root);
  const kernelExports = collectPackageExportedHelpers(join(root, 'kernel'));
  const directById = new Map<string, Set<string>>();
  const pkgByKey = new Map<string, DiscoveredDomainPackage>();
  for (const pkg of packages) {
    directById.set(pkg.id, collectPackageExportedHelpers(pkg.root));
    pkgByKey.set(pkg.id, pkg);
    if (pkg.name) pkgByKey.set(pkg.name, pkg);
  }
  const pkgExportsById = new Map<string, Set<string>>();
  const allDomainExports = new Set<string>(kernelExports);
  for (const pkg of packages) {
    const merged = new Set<string>(kernelExports);
    const visited = new Set<string>();
    const queue: DiscoveredDomainPackage[] = [pkg];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);
      for (const h of directById.get(cur.id) ?? []) merged.add(h);
      const deps = cur.manifest?.dependencies;
      if (deps && typeof deps === 'object') {
        for (const depKey of Object.keys(deps)) {
          const depPkg = pkgByKey.get(depKey);
          if (depPkg && !visited.has(depPkg.id)) queue.push(depPkg);
        }
      }
    }
    pkgExportsById.set(pkg.id, merged);
    for (const h of merged) allDomainExports.add(h);
  }
  return { kernelExports, pkgExportsById, allDomainExports };
}

const NARROW_TASK_HARNESS_PROSE_RE =
  /\b(?:read\s+[`'"]?BRIEF\.md[`'"]?\s*(?:\+|and)\s*[`'"]?corpus\/index\.json[`'"]?|read\s+[`'"]?problem\.md[`'"]?\s*,|Plot\s+pre-computed\s+histogram\s+data|For\s+summing\s+one\s+signed\s+integer\s+per\s+line|Python\s+stdout\s+buffering\s+with\s+tee|write\s+the\s+file\s+FIRST,\s+then\s+verify|immediately\s+write\s+the\s+file\s+with\s+the\s+required\s+function)/i;

const MAX_GRADUATED_PROSE_BULLET_CHARS = 360;
const MAX_GRADUATED_BULLETS_PER_SKILL = 6;

/**
 * Stricter graduation gate applied to newly graduated `SKILL.md` bullets (used by both
 * `consolidateDomainWorkspace` and `evolve promote`). Rejects narrow single-task harness prose
 * recipes and overly verbose prose bullets (>360 chars) that do not reference an exported helper
 * function — pushing recurring deterministic mechanics into crisp `.ts` helpers instead of prose bloat.
 */
export function checkSkillGraduationPolicy(
  text: string,
  exportedHelpers?: ReadonlySet<string>,
): { ok: true } | { ok: false; reason: string } {
  const base = checkLessonGraduationHygiene(text, exportedHelpers);
  if (!base.ok) return base;
  const trimmed = text.trim();
  if (NARROW_TASK_HARNESS_PROSE_RE.test(trimmed)) {
    return {
      ok: false,
      reason: 'contains narrow single-task harness filename recipe or micro-task prose; encode reusable workflows as a typed .nl callable folder (or minimal crisp .ts mechanic where exactness requires it) instead of graduating to SKILL.md',
    };
  }
  const bodyWithoutPrefix = trimmed.replace(/^-\s*\*\*\[[^\]]+\]\*\*\s*/, '').trim();
  if (bodyWithoutPrefix.length > MAX_GRADUATED_PROSE_BULLET_CHARS) {
    let referencesExportedHelper = false;
    if (exportedHelpers && exportedHelpers.size > 0) {
      for (const h of exportedHelpers) {
        if (h.length >= 4 && bodyWithoutPrefix.includes(h)) {
          referencesExportedHelper = true;
          break;
        }
      }
    }
    if (!referencesExportedHelper) {
      return {
        ok: false,
        reason: `graduated prose bullet is ${bodyWithoutPrefix.length} chars (>${MAX_GRADUATED_PROSE_BULLET_CHARS}) and references zero exported package procedures/helpers; extract recurring workflows into a typed .nl callable folder (or minimal crisp .ts mechanic) instead`,
      };
    }
  }
  return { ok: true };
}

/**
 * Hygiene gate for graduating a KB lesson into a durable `SKILL.md` playbook.
 * Rejects raw task solution code, hardcoded task-specific paths, and calls to camelCase helper
 * functions that do not actually exist in the target package's `.ts`/`.nl` exports.
 */
export function checkLessonGraduationHygiene(
  text: string,
  exportedHelpers?: ReadonlySet<string>,
): { ok: true } | { ok: false; reason: string } {
  const baseHygiene = checkKbLessonHygiene(text);
  if (!baseHygiene.ok) return baseHygiene;
  const trimmed = text.trim();
  // 3. Reject calls to unverified non-existent camelCase helper functions (bare or module-qualified `mod.fakeFn()`)
  // not exported by the target package.
  if (exportedHelpers) {
    for (const m of trimmed.matchAll(/(?<![\w$/])(?:([A-Za-z_$][A-Za-z0-9_$]*)\s*\.\s*)?([a-z][a-z0-9]*[A-Z][A-Za-z0-9]*)\s*\(/g)) {
      const receiver = m[1];
      const fnName = m[2]!;
      if (receiver && KNOWN_EXTERNAL_RECEIVERS.has(receiver)) continue;
      if (KNOWN_BUILTIN_CAMEL_CALLS.has(fnName)) continue;
      if (!exportedHelpers.has(fnName)) {
        const display = receiver ? `${receiver}.${fnName}()` : `${fnName}()`;
        return {
          ok: false,
          reason: `references unverified non-existent helper function "${display}" not exported by the target package`,
        };
      }
    }
  }
  return { ok: true };
}

function countJitSupportLines(rootDir: string): number {
  const filePath = join(rootDir, '.natlang', 'jit-support.jsonl');
  if (!existsSync(filePath)) return 0;
  try {
    return readFileSync(filePath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean).length;
  } catch {
    return 0;
  }
}

/**
 * Persist newly appended JIT support records written inside a transient `candidateDomainRoot`
 * (during counterfactual retry or reference execution) atomically to `liveDomainRoot/.natlang/jit-support.jsonl`
 * so oracle-verified JIT support is never discarded when `candidateDomainRoot` is cleaned up.
 */
function persistCandidateJitSupport(
  liveDomainRoot: string,
  candidateRoot: string,
  priorLineCount: number,
): number {
  const candPath = join(candidateRoot, '.natlang', 'jit-support.jsonl');
  if (!existsSync(candPath)) return priorLineCount;
  let lines: string[];
  try {
    lines = readFileSync(candPath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return priorLineCount;
  }
  if (lines.length <= priorLineCount) return lines.length;
  const liveStore = openFileDurableJitSupportStore(join(liveDomainRoot, '.natlang', 'jit-support.jsonl'));
  for (const line of lines.slice(priorLineCount)) {
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (parsed.entry_kind === 'pending_trace') {
        const { entry_kind: _ignored, ...trace } = parsed;
        liveStore.recordPendingTrace(trace as unknown as PendingCallTraceRecord);
      } else {
        const { entry_kind: _ignored, ...rec } = parsed;
        liveStore.append(rec as unknown as DurableSupportRecord);
      }
    } catch {
      // Skip malformed line cleanly.
    }
  }
  return lines.length;
}

function recordKbOutcomesAcrossDomain(
  domainRoot: string,
  mountedPackageNames: readonly string[],
  recordIds: readonly string[],
  lift: number,
  options: { queryText?: string; heldExcluded?: boolean; taskId?: string; sourceGroup?: string } = {},
): number {
  const uniq = [...new Set(recordIds.filter(Boolean))];
  if (!uniq.length || !Number.isFinite(lift)) return 0;
  const rootMemory = openUnifiedMemory(domainRoot);
  const targets = [
    domainRoot,
    ...mountedPackageNames.map((pkg) => join(domainRoot, 'packages', pkg)),
  ];
  let total = 0;
  for (const dir of targets) {
    if (!existsSync(join(dir, '.natlang', 'kb', 'store.json'))) continue;
    try {
      const subMem = rootMemory.forSubRoot(dir);
      const entriesById = new Map(subMem.listLessons().map((e) => [e.recordId, e]));
      const eligibleUpdates: Array<{ recordId: string; lift: number }> = [];
      const creditedEntries: ProjectKbEntry[] = [];
      for (const recordId of uniq) {
        const entry = entriesById.get(recordId);
        if (!entry) continue;
        // Anti-self-grading guard: NEVER allow positive KB lift/credit on the exact task that created
        // or already credited this lesson (e.g., origin-task retries or sanity re-runs).
        if (lift > 0 && options.taskId && entry.taskIds.includes(options.taskId)) {
          continue;
        }
        eligibleUpdates.push({ recordId, lift });
        if (lift > 0 && options.taskId) {
          creditedEntries.push(entry);
        }
      }
      if (!eligibleUpdates.length) continue;
      total += subMem.recordKbOutcomes(eligibleUpdates, options).updated;
      // Record distinct transfer taskIds/sourceGroups onto positively credited lessons so
      // consolidation can verify genuine cross-task transfer and prevent repeat self-credit.
      if (options.taskId && creditedEntries.length > 0) {
        const refreshed = new Map(subMem.listLessons().map((e) => [e.recordId, e]));
        const toMerge: ProjectKbEntry[] = [];
        for (const prev of creditedEntries) {
          const cur = refreshed.get(prev.recordId);
          if (!cur || cur.taskIds.includes(options.taskId)) continue;
          const nextGroups =
            options.sourceGroup && !cur.sourceGroups.includes(options.sourceGroup)
              ? [...cur.sourceGroups, options.sourceGroup]
              : cur.sourceGroups;
          toMerge.push({
            ...cur,
            taskIds: [...cur.taskIds, options.taskId],
            sourceGroups: nextGroups,
          });
        }
        if (toMerge.length > 0) {
          subMem.mergeLessonsFrom(toMerge, { reason: `transfer-credit:${options.taskId}` });
        }
      }
    } catch { /* never fail a task on KB accounting */ }
  }
  return total;
}

/** Run one task end-to-end through the transactional living evolution loop inside a resettable sandbox. */
export async function runLivingEvolutionStep(options: {
  domainRoot: string;
  task: DomainTaskSpec;
  executor: DomainExecutorFn;
  /** Optional executor used for counterfactual retries after an Architect edit (e.g. slightly higher T to avoid verbatim syntax loops). */
  retryExecutor?: DomainExecutorFn;
  /**
   * Optional stronger/reference executor (e.g. Terra or Inkling) used when the student fails on a
   * candidate Architect codebase: if the reference executor passes the real verifier + sanity check,
   * the Architect codebase is admitted (`reference_verified`) AND the reference execution trace is
   * exported as a verified teacher demonstration for student distillation/RL!
   */
  referenceExecutor?: DomainExecutorFn;
  architect?: DomainArchitectFn;
  /** Maximum interactive Architect refinement rounds per failing task (default 2; pass 1 to opt out). */
  maxArchitectRounds?: number;
  /** Trigger the Architect to refactor passing attempts that took at least this many turns (default 10; 0 disables). */
  expensivePassMinTurns?: number;
  /** Trigger the Architect to refactor passing attempts that consumed at least this many tokens (default 120000; 0 disables). */
  expensivePassMinTokens?: number;
  /** Minimum serving-token reduction fraction required to admit an expensive-pass refactor (default 0.20). */
  expensivePassMinSavingsRatio?: number;
  /** Candidate selection strategy: `'pareto'` (default; nondominated Pareto front over quality & serving cost) or `'greedy'` (accept first verified improvement). */
  strategy?: EvolutionSelectionStrategy;
  /** Sanity check run against the isolated `candidateDomainRoot` before publishing any shared package edit. */
  quickSanityCheck?: (
    candidateDomainRoot: string,
    context?: QuickSanityCheckContext,
  ) => Promise<{ ok: boolean; criticalFailure?: boolean; reason?: string }>;
  /** Require `quickSanityCheck` to be provided and pass before admitting any shared edit (default true). */
  requireSanityCheckForShared?: boolean;
  /** Exclusion registry enforced BEFORE execution, learning, capability updates, and export. */
  excludedIds?: ReadonlySet<string> | readonly string[];
  exporter?: FourChannelExporter;
  persistCapabilityGraph?: boolean;
  /** Optional adaptive candidate count for test-time scaling (default 1 = disabled). */
  bestOfN?: number;
  /** Optional wall-clock budget in seconds used for staged/adaptive best-of-N early exit and Candidate 1 budgeting. */
  maxSeconds?: number;
  /** Optional executor used for candidate indices >= 1 when `bestOfN > 1` (e.g. mild exploration temperature). */
  diverseExecutor?: DomainExecutorFn;
  /** Optional candidate selector used when `bestOfN > 1` (e.g. `selectBestCandidateWithCritic`, strictly non-oracle). */
  selectBestCandidate?: (
    candidates: readonly CandidateForSelection<{
      run: ExecutorRunOutput;
      env: ResettableEnvironment;
      milestones: MilestoneEvent[];
    }>[],
  ) => Promise<
    CandidateSelectionResult<{
      run: ExecutorRunOutput;
      env: ResettableEnvironment;
      milestones: MilestoneEvent[];
    }>
  >;
  /**
   * Fraction in `[0, 1]` of tasks with applied KB notes that run a paired counterfactual no-note probe
   * to measure true causal lift `score_with_notes - score_without_notes` (default `0.25`; `0` disables).
   */
  causalNoteProbeRate?: number;
  /** Optional JSONL path where measured `(query, note, helped/hurt, deltaScore)` causal pairs are appended. */
  causalNoteDatasetPath?: string;
  /** Optional unseen sibling tasks (same family/domain, distinct id & sourceGroup) used to gate shared edits. */
  unseenFamilyTasks?: readonly DomainTaskSpec[];
  /** When `unseenFamilyTasks` are supplied, require non-regressing and (when any unseen sibling fails baseline) strictly positive unseen-family lift before admitting shared edits (default true). */
  requireUnseenFamilyGain?: boolean;
  /** Provenance metadata recording whether self-improvement is running in an isolated staging copy. */
  isolatedWorkspace?: boolean;
  sourceDomainRoot?: string;
}): Promise<EvolutionStepResult> {
  const domainRoot = resolve(options.domainRoot);
  const { task } = options;
  const mergedExclusions = new Set<string>([
    ...(options.excludedIds ?? []),
    ...(options.exporter?.excluded ?? []),
  ]);
  const elig = resolveTaskEligibility(task, mergedExclusions);
  const domainMemory = openUnifiedMemory(domainRoot);
  const graph = domainMemory.loadCapabilityGraph();
  let env = await createTaskEnvironment(task);
  const extraEnvs: ResettableEnvironment[] = [];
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
    const mountForRoot = (rootDir: string): MountedDomainBundle => {
      const availablePackages = discoverDomainPackages(rootDir);
      const matched = matchDomainPackages(availablePackages, {
        domain: task.domain,
        files: workspaceFiles,
        tags: task.tags,
        taskText: task.prompt,
      });
      const reqPkgs = [...new Set([...matched.map((m) => m.pkg.id), ...(task.packages ?? [])])];
      return mountDomainPackages(rootDir, reqPkgs, {
        domain: task.domain,
        capabilityGraph: graph,
      });
    };
    const bundle = mountForRoot(domainRoot);
    const packageVersions = Object.fromEntries(bundle.mounted.map((p) => [p.id, p.version]));
    const baseProvenance: RunProvenance = {
      ...gitProv,
      ...(options.isolatedWorkspace !== undefined ? { isolatedWorkspace: options.isolatedWorkspace } : {}),
      ...(options.sourceDomainRoot ? { sourceDomainRoot: resolve(options.sourceDomainRoot) } : {}),
      workingDomainRoot: domainRoot,
      packageVersions,
      environmentKind: env.kind,
      ...(task.dockerImage ? { dockerImage: task.dockerImage } : {}),
      verifierIdentity: normalizeVerifierCommand(task.verifierCommand) ?? (task.verifierFn ? 'custom-fn' : 'none'),
    };

    // 1. Initial executor attempt (or staged/adaptive best-of-N with non-oracle spec-critic + pairwise selection when bestOfN > 1)
    const initialAttemptId = `${task.id}:a0:${Date.now()}`;
    const bestOfN = Math.max(1, Math.floor(options.bestOfN ?? 1));
    let first: { result: ExecutorRunOutput; milestones: MilestoneEvent[] };
    if (bestOfN <= 1) {
      first = await withMilestoneCollector(() =>
        options.executor({ task, env, bundle, attemptIndex: 0, domainRoot }),
      );
      costs.initialTokens = first.result.tokens ?? 0;
      costs.initialTurns = first.result.turns ?? 0;
    } else {
      const stagedStartMs = Date.now();
      const cand0Collected = await withMilestoneCollector(() =>
        options.executor({ task, env, bundle, attemptIndex: 0, domainRoot }),
      );
      const runs: Array<{
        id: string;
        env: ResettableEnvironment;
        run: ExecutorRunOutput;
        milestones: MilestoneEvent[];
      }> = [
        {
          id: 'candidate-1',
          env,
          run: cand0Collected.result,
          milestones: cand0Collected.milestones,
        },
      ];

      const c0Signals = evaluateCandidateActionSignals(cand0Collected.result.actions, cand0Collected.result.failureMode);
      const c0CriticClean =
        Boolean(cand0Collected.result.specCriticRan) &&
        !cand0Collected.result.failureMode &&
        (cand0Collected.result.specCriticViolations?.length ?? 0) === 0;
      const elapsedAfterC0Sec = (Date.now() - stagedStartMs) / 1000;
      const budgetHalfExhausted =
        typeof options.maxSeconds === 'number' &&
        Number.isFinite(options.maxSeconds) &&
        options.maxSeconds > 0 &&
        elapsedAfterC0Sec >= options.maxSeconds * 0.5;

      // Staged/adaptive N=2: on coding/SQL tasks, do NOT skip Candidate 2 merely because a read-only
      // LLM critic returned 0 violations without a passing real project test suite.
      const isCodingOrSqlTask =
        task.domain === 'software-engineering' ||
        task.domain === 'data-analytics' ||
        bundle.mountedNames.some((p) =>
          /^(?:lang-|build-|polyglot-|sql-|sys-sql-|dev-git|platform-linux)/.test(p),
        ) ||
        workspaceFiles.some((f) => /\.(?:py|ts|tsx|js|jsx|cpp|cc|c|h|hpp|rs|go|java|sql|sqlite|sqlite3|db)$/i.test(f));
      const c0VerifiedForEarlyExit = isCodingOrSqlTask
        ? c0CriticClean && !c0Signals.hasFailingTestOrBuild && c0Signals.passedRealTestSuite
        : c0CriticClean && !c0Signals.hasFailingTestOrBuild;
      const shouldSkipExtraCandidates = c0VerifiedForEarlyExit || budgetHalfExhausted;

      if (!shouldSkipExtraCandidates) {
        for (let i = 1; i < bestOfN; i++) {
          const elapsedSec = (Date.now() - stagedStartMs) / 1000;
          let remainingSeconds: number | undefined;
          if (typeof options.maxSeconds === 'number' && Number.isFinite(options.maxSeconds) && options.maxSeconds > 0) {
            const rem = Math.floor(options.maxSeconds - elapsedSec);
            if (rem < 10) break;
            remainingSeconds = rem;
          }
          const extraEnv = await createTaskEnvironment(task);
          extraEnvs.push(extraEnv);
          const execFn = options.diverseExecutor ?? options.executor;
          const collected = await withMilestoneCollector(() =>
            execFn({
              task,
              env: extraEnv,
              bundle,
              attemptIndex: 0,
              domainRoot,
              ...(remainingSeconds !== undefined ? { remainingSeconds } : {}),
            }),
          );
          runs.push({
            id: `candidate-${i + 1}`,
            env: extraEnv,
            run: collected.result,
            milestones: collected.milestones,
          });
        }
      }

      let totalCandidateTokens = 0;
      let totalCandidateTurns = 0;
      for (const r of runs) {
        totalCandidateTokens += r.run.tokens ?? 0;
        totalCandidateTurns += r.run.turns ?? 0;
      }

      let winnerIdx = 0;
      if (runs.length > 1 && options.selectBestCandidate) {
        const selectionInput: CandidateForSelection<{
          run: ExecutorRunOutput;
          env: ResettableEnvironment;
          milestones: MilestoneEvent[];
        }>[] = runs.map((r) => {
          const signals = evaluateCandidateActionSignals(r.run.actions, r.run.failureMode);
          const hasPrecomputedPass =
            Boolean(r.run.specCriticRan) &&
            !r.run.failureMode &&
            (Boolean(r.run.specCriticRepaired) || (r.run.specCriticViolations?.length ?? 0) === 0);
          return {
            id: r.id,
            taskPrompt: task.prompt,
            env: r.env,
            candidateOutput: r.run.output,
            actions: r.run.actions,
            ...(r.run.autoChecks ? { autoChecks: r.run.autoChecks } : {}),
            objectivePassed: signals.objectivePassed,
            objectiveScore: signals.objectiveScore,
            ...(r.run.specCriticRan
              ? {
                  verdict: {
                    passed: hasPrecomputedPass,
                    violations: hasPrecomputedPass ? [] : [...(r.run.specCriticViolations ?? [])],
                    summary: hasPrecomputedPass
                      ? 'Spec-critic passed.'
                      : `${r.run.specCriticViolations?.length ?? 0} spec-critic violation(s).`,
                  },
                }
              : {}),
            payload: { run: r.run, env: r.env, milestones: r.milestones },
          };
        });
        const sel = await options.selectBestCandidate(selectionInput);
        winnerIdx = sel.selectedIndex;
        totalCandidateTokens += sel.totalCriticTokens;
        totalCandidateTurns += sel.totalCriticTurns;
      } else if (runs.length > 1) {
        // Fallback deterministic non-oracle ranking when no external selector was passed.
        const scoreCandidate = (r: (typeof runs)[number]): number => {
          const signals = evaluateCandidateActionSignals(r.run.actions, r.run.failureMode);
          let s = signals.objectiveScore;
          if (r.run.specCriticRan) {
            const clean = Boolean(r.run.specCriticRepaired) || (r.run.specCriticViolations?.length ?? 0) === 0;
            s += clean ? 10 : -(r.run.specCriticViolations?.length ?? 1);
          }
          return s;
        };
        for (let i = 1; i < runs.length; i++) {
          if (scoreCandidate(runs[i]!) > scoreCandidate(runs[winnerIdx]!)) {
            winnerIdx = i;
          }
        }
      }

      const winner = runs[winnerIdx]!;
      if (winner.env !== env) {
        extraEnvs.push(env);
        env = winner.env;
        const winnerExtraPos = extraEnvs.indexOf(winner.env);
        if (winnerExtraPos >= 0) extraEnvs.splice(winnerExtraPos, 1);
      }
      first = { result: winner.run, milestones: winner.milestones };
      costs.initialTokens = totalCandidateTokens;
      costs.initialTurns = totalCandidateTurns;
    }
    const initialRun = first.result;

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

    // Never poison KB credit, export 0-token junk, or burn Architect rounds on upstream transport/5xx outages.
    const initialInfraFailure =
      !initialPassed &&
      (initialRun.tokens ?? 0) === 0 &&
      (initialRun.actions?.length ?? 0) === 0 &&
      /HTTP 5\d\d|proxy_timeout|ECONNREFUSED|ETIMEDOUT|aborted due to timeout/i.test(
        initialRun.traceSummary ?? '',
      );

    const isTimeoutFailure = (run: ExecutorRunOutput): boolean =>
      /TimeoutError|aborted due to timeout|proxy_timeout|ETIMEDOUT|timed out/i.test(
        `${run.failureMode ?? ''} ${run.traceSummary ?? ''}`,
      );
    const initialTimedOut = !initialPassed && isTimeoutFailure(initialRun);

    // Causal counterfactual note credit: NEVER assign fake ±0.35 lift from raw pass/fail (which rewards
    // notes attached to easy tasks). Instead, run paired with-notes vs without-notes counterfactual probes
    // on a deterministic fraction of tasks (`causalNoteProbeRate`, default 0.25) and credit only the real
    // causal delta `scoreWithNotes - scoreWithoutNotes`, exporting `(query, note, helped/hurt)` labels to
    // both `causal_note_outcomes.jsonl` and the live Lattice KB sidecar for retriever training.
    const probeRate =
      typeof options.causalNoteProbeRate === 'number' && Number.isFinite(options.causalNoteProbeRate)
        ? Math.max(0, Math.min(1, options.causalNoteProbeRate))
        : 0.25;
    const appliedKbIds = [...new Set((initialRun.appliedKbIds ?? []).filter(Boolean))];
    if (elig.canLearn && !initialInfraFailure && !initialTimedOut && appliedKbIds.length > 0 && probeRate > 0) {
      const hashBucket =
        createHash('sha256').update(`causal-probe:${task.id}`).digest().readUInt32BE(0) / 0xffffffff;
      if (probeRate >= 1 || hashBucket < probeRate) {
        const strippedDomainRoot = mkdtempSync(join(tmpdir(), 'natlang-causal-nonote-'));
        try {
          copyDomainForCandidate(domainRoot, strippedDomainRoot);
          const appliedSet = new Set(appliedKbIds);
          const noteMetaById = new Map<string, { scope: string; text: string }>();
          const kbRoots = [
            strippedDomainRoot,
            ...bundle.mountedNames.map((pkg) => join(strippedDomainRoot, 'packages', pkg)),
          ];
          for (const kbDir of kbRoots) {
            const storePath = join(kbDir, '.natlang', 'kb', 'store.json');
            if (!existsSync(storePath)) continue;
            try {
              const raw = JSON.parse(readFileSync(storePath, 'utf8')) as {
                entries?: Array<{ recordId?: string; scope?: string; text?: string }>;
              };
              if (Array.isArray(raw.entries)) {
                const kept: typeof raw.entries = [];
                for (const entry of raw.entries) {
                  const rid = String(entry?.recordId ?? '');
                  if (appliedSet.has(rid)) {
                    noteMetaById.set(rid, {
                      scope: String(entry?.scope ?? ''),
                      text: String(entry?.text ?? ''),
                    });
                  } else {
                    kept.push(entry);
                  }
                }
                raw.entries = kept;
                writeFileSync(storePath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
              }
            } catch { /* ignore unreadable store during counterfactual strip */ }
          }

          const cfEnv = await createTaskEnvironment(task);
          extraEnvs.push(cfEnv);
          const cfBundle = mountForRoot(strippedDomainRoot);
          const cfCollected = await withMilestoneCollector(() =>
            options.executor({
              task,
              env: cfEnv,
              bundle: cfBundle,
              attemptIndex: 0,
              domainRoot: strippedDomainRoot,
              suppressKbIds: appliedKbIds,
            }),
          );
          const cfVerify = await cfEnv.verify();
          const cfRubric = task.rubric
            ? await evaluateRubric(
                task.rubric,
                { output: cfCollected.result.output, workspaceRoot: cfEnv.workspaceRoot, milestones: cfCollected.milestones },
                { envResult: cfVerify },
              )
            : undefined;
          const cfPassed = cfRubric ? cfRubric.passed : cfVerify.passed;
          const cfScore = cfRubric ? cfRubric.totalScore : cfVerify.score;
          const cfTimedOut = !cfPassed && isTimeoutFailure(cfCollected.result);
          if (!cfTimedOut) {
          const rawDelta = Number((initialScore - cfScore).toFixed(4));
          const causalDelta = initialCritical ? Math.min(-1.0, rawDelta) : rawDelta;
          const causalLabel: 'helped' | 'hurt' | 'neutral' =
            causalDelta > 0.01 || (initialPassed && !cfPassed)
              ? 'helped'
              : causalDelta < -0.01 || (!initialPassed && cfPassed)
                ? 'hurt'
                : 'neutral';

          recordKbOutcomesAcrossDomain(domainRoot, bundle.mountedNames, appliedKbIds, causalDelta, {
            queryText: task.prompt.slice(0, 480),
            heldExcluded: !elig.canLearn,
            taskId: task.id,
            sourceGroup: task.sourceGroup,
          });

          const sidecarUrl = (process.env.NATLANG_LATTICE_KB_URL ?? 'http://127.0.0.1:8765').replace(/\/+$/, '');
          for (const noteId of appliedKbIds) {
            const meta = noteMetaById.get(noteId);
            const recordPayload = {
              domain: task.domain,
              taskId: task.id,
              taskFamily: task.taskFamily,
              sourceGroup: task.sourceGroup,
              split: 'train' as const,
              query: task.prompt.slice(0, 600),
              noteId,
              noteScope: meta?.scope ?? '',
              noteText: meta?.text ?? '',
              passedWithNotes: initialPassed,
              passedWithoutNotes: cfPassed,
              scoreWithNotes: initialScore,
              scoreWithoutNotes: cfScore,
              deltaScore: causalDelta,
              label: causalLabel,
              provenance: baseProvenance,
            };
            const wroteViaExporter = Boolean(options.exporter?.recordCausalNoteOutcome(recordPayload));
            const exporterCausalPath = options.exporter
              ? resolve(join(options.exporter.outDir, 'causal_note_outcomes.jsonl'))
              : undefined;
            if (
              options.causalNoteDatasetPath &&
              (!wroteViaExporter || resolve(options.causalNoteDatasetPath) !== exporterCausalPath)
            ) {
              try {
                mkdirSync(dirname(resolve(options.causalNoteDatasetPath)), { recursive: true });
                appendFileSync(
                  resolve(options.causalNoteDatasetPath),
                  `${JSON.stringify({ schema: 'natlang.causal-note-outcome/v1', timestamp: new Date().toISOString(), ...recordPayload })}\n`,
                  'utf8',
                );
              } catch { /* non-fatal causal log write */ }
            }
            if (sidecarUrl && typeof fetch === 'function') {
              try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 1500);
                await fetch(`${sidecarUrl}/v1/kb/causal-outcome`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    domain_root: options.sourceDomainRoot ?? domainRoot,
                    query: recordPayload.query,
                    note_id: noteId,
                    note_scope: recordPayload.noteScope,
                    note_text: recordPayload.noteText,
                    task_id: task.id,
                    source_group: task.sourceGroup ?? '',
                    score_with_notes: initialScore,
                    score_without_notes: cfScore,
                    delta_score: causalDelta,
                    label: causalLabel,
                  }),
                  signal: ctrl.signal,
                });
                clearTimeout(timer);
              } catch { /* sidecar may be offline in unit tests */ }
            }
          }
          }
        } catch {
          /* never fail a task on causal counterfactual probe */
        } finally {
          rmSync(strippedDomainRoot, { recursive: true, force: true });
        }
      }
    }

    // Feed verified oracle outcomes back to live JIT site support (`recordDelayedOutcome` / `recordVerifiedJitSupport`)
    // so T1/T2/T3 JIT accumulates oracle-verified support instead of starving under `'oracle_only'`.
    if (elig.canLearn && !initialInfraFailure && initialRun.recordOracleOutcome) {
      try {
        await initialRun.recordOracleOutcome({
          passed: initialPassed,
          score: initialScore,
          criticalFailure: initialCritical,
          summary: initialVerification.summary,
          taskId: task.id,
          sourceGroup: task.sourceGroup,
        });
      } catch { /* never fail a task on JIT support recording */ }
    }

    // Zero-LLM-cost 'success' KB distillation on clean multi-step passes (starts at observedLift=0, uses=0;
    // earns credit ONLY through counterfactual causal note probes on unseen tasks).
    if (elig.canLearn && initialPassed && !initialCritical && costs.initialTurns >= 2) {
      const summaryText =
        typeof initialRun.output === 'string'
          ? initialRun.output
          : initialRun.output && typeof initialRun.output === 'object'
            ? String((initialRun.output as { summary?: unknown }).summary ?? '')
            : initialRun.traceSummary ?? '';
      const candidate = extractSuccessKbLesson({
        task,
        mountedPackages: bundle.mountedNames,
        actions: initialRun.actions,
        summary: summaryText,
      });
      if (candidate) {
        try {
          const memory = openUnifiedMemory(domainRoot);
          const nearDup = memory.projectKb.retrieve({
            query: candidate.text,
            scopes: [candidate.scope],
            topK: 1,
            minSimilarity: 0.55,
          });
          if (nearDup.length === 0) {
            const added = memory.curate({
              action: 'ADD_NEW',
              scope: candidate.scope,
              kind: 'success',
              text: candidate.text,
              taskIds: [task.id],
              ...(task.sourceGroup ? { sourceGroups: [task.sourceGroup] } : {}),
              reason: `auto-distilled from clean pass on ${task.id} (uncredited until causal probe)`,
              verified: false,
              observedLift: 0,
              recordOutcome: false,
              queryText: task.prompt.slice(0, 480),
            });
            if (added.recordId) {
              if (elig.canExport && options.exporter) {
                options.exporter.recordKbCuration({
                  domain: task.domain,
                  taskId: task.id,
                  taskIds: [task.id],
                  sourceGroup: task.sourceGroup,
                  sourceGroups: task.sourceGroup ? [task.sourceGroup] : [],
                  split: 'train',
                  action: 'ADD',
                  scope: candidate.scope,
                  recordId: added.recordId,
                  text: candidate.text,
                  uses: 0,
                  observedLift: 0,
                  reason: `auto-distilled success pattern (${costs.initialTurns} turns; awaiting causal probe)`,
                });
              }
            }
          }
        } catch { /* never fail a passing task on KB distillation */ }
      }
      // DSPy BootstrapFewShot-style automatic verified exemplar capture (train-only, zero-spoiler).
      try {
        const primaryPkg = bundle.mountedNames.find((p) => p !== 'platform-linux-docker') ?? bundle.mountedNames[0];
        if (primaryPkg) {
          const ex = buildVerifiedExemplar({
            domain: task.domain,
            packageId: primaryPkg,
            taskId: task.id,
            taskFamily: task.taskFamily,
            sourceGroup: task.sourceGroup,
            prompt: task.prompt,
            calledProcedures: initialRun.calledProcedures,
            actions: initialRun.actions,
            summary: summaryText,
            verifierSummary: initialVerification.summary,
            score: initialScore,
            turns: costs.initialTurns || initialRun.turns || 1,
            tokens: initialRun.tokens,
          });
          if (ex) recordVerifiedExemplar(domainRoot, ex);
        }
      } catch { /* never fail a passing task on exemplar capture */ }
    }

    // Export initial attempt (paired failure data is preserved even when a later repair succeeds!)
    if (elig.canExport && !initialInfraFailure && options.exporter) {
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
        ...(initialRun.calledProcedures?.length ? { calledProcedures: initialRun.calledProcedures } : {}),
        ...(typeof initialRun.nestedChildCalls === 'number' && initialRun.nestedChildCalls > 0 ? { nestedChildCalls: initialRun.nestedChildCalls } : {}),
        ...(initialRun.activeWeightAdapters?.length ? { activeWeightAdapters: initialRun.activeWeightAdapters } : {}),
        ...(initialRun.activeSoftStates?.length ? { activeSoftStates: initialRun.activeSoftStates } : {}),
        ...(initialRun.retrievedKbIds?.length ? { retrievedKbIds: initialRun.retrievedKbIds } : {}),
        ...(initialRun.appliedKbIds?.length ? { appliedKbIds: initialRun.appliedKbIds } : {}),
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
    let admittedServingTokens: number | undefined;
    let admissionTier: 'student_verified' | 'reference_verified' | undefined;
    const selectionStrategy: EvolutionSelectionStrategy = options.strategy ?? 'pareto';
    let paretoFrontier: readonly ParetoCandidateScore[] | undefined;
    let sanityCheckRan = false;
    let strongerModelUsed = Boolean(initialRun.strongerModelAssisted);
    const stepWarnings = [...bundle.warnings];

    // 2. Transactional Architect intervention (ONLY on cleared trainable tasks; skip pure sandbox/OS blocks)
    const initialTraceLower = (initialRun.traceSummary ?? '').toLowerCase();
    const isEnvironmentBlocked =
      initialTraceLower.includes('quiesced: blocked:') &&
      (initialTraceLower.includes('not installed') ||
        initialTraceLower.includes('cannot be installed') ||
        initialTraceLower.includes('missing from the sandbox') ||
        initialTraceLower.includes('not available in the sandbox') ||
        initialTraceLower.includes('no sudo') ||
        initialTraceLower.includes('temporary failure in name resolution'));
    const expensivePassMinTurns = options.expensivePassMinTurns ?? 24;
    const expensivePassMinTokens = options.expensivePassMinTokens ?? 200_000;
    const expensivePassMinSavingsRatio = Math.max(0.05, Math.min(0.9, options.expensivePassMinSavingsRatio ?? 0.2));
    const isExpensivePass =
      initialPassed &&
      !initialCritical &&
      ((expensivePassMinTurns > 0 && costs.initialTurns >= expensivePassMinTurns) ||
        (expensivePassMinTokens > 0 && costs.initialTokens >= expensivePassMinTokens));
    if ((!initialPassed || isExpensivePass) && elig.canLearn && options.architect && !isEnvironmentBlocked && !initialInfraFailure) {
      const candidateDomainRoot = mkdtempSync(join(tmpdir(), 'natlang-candidate-domain-'));
      copyDomainForCandidate(domainRoot, candidateDomainRoot);

      const collectAddedKbRecords = (changedFiles: readonly string[]): ProjectKbEntry[] => {
        const added: ProjectKbEntry[] = [];
        const kbRelDirs = new Set<string>();
        for (const rel of changedFiles) {
          if (rel === '.natlang/kb/store.json') kbRelDirs.add('');
          else if (rel.endsWith('/.natlang/kb/store.json')) kbRelDirs.add(rel.slice(0, -'/.natlang/kb/store.json'.length));
        }
        for (const sub of kbRelDirs) {
          const liveDir = sub ? join(domainRoot, sub) : domainRoot;
          const candDir = sub ? join(candidateDomainRoot, sub) : candidateDomainRoot;
          const prevIds = new Set(domainMemory.forSubRoot(liveDir).listLessons().map((r) => r.recordId));
          for (const rec of openUnifiedMemory(candDir, { jitStore: false }).listLessons()) {
            if (!prevIds.has(rec.recordId)) added.push(rec);
          }
        }
        return added;
      };

      const maxRounds = isExpensivePass ? 1 : Math.max(1, Math.min(4, Math.floor(options.maxArchitectRounds ?? 2)));
      const activeRetryExecutor = options.retryExecutor ?? options.executor;
      let previousRoundFeedback: string | undefined;
      let latestFailedRun = initialRun;
      let latestFailedVerification = initialVerification;
      let latestFailedRubric = initialRubric;
      let latestFailedMilestones = first.milestones;
      type ParetoRoundSnapshot = {
        id: string;
        label: string;
        passed: boolean;
        quality: number;
        gatesPassed: boolean;
        servingCostMultiplier: number;
        frontierSpend: number;
        regressions: number;
        criticalFailure: boolean;
        isBaseline?: boolean;
        isLocalRepair?: boolean;
        snapshotDir?: string;
        changedFiles: string[];
        deletedFiles: string[];
        newlyAddedKbRecords: ProjectKbEntry[];
        mountedNames: string[];
        admittedLift: number;
        roundTier?: 'student_verified' | 'reference_verified';
        servingTokens: number;
        studentImproved: boolean;
        retryApplied: string[];
        secondPassed: boolean;
        secondScore: number;
        secondCritical: boolean;
        secondMilestones: MilestoneEvent[];
        secondSummary: string;
        secondRun: ExecutorRunOutput;
        secondExercised: string[];
      };
      const paretoCandidates: ParetoRoundSnapshot[] = selectionStrategy === 'pareto'
        ? [{
            id: 'baseline',
            label: 'baseline',
            passed: initialPassed,
            quality: initialScore,
            gatesPassed: !initialCritical,
            servingCostMultiplier: 1,
            frontierSpend: 0,
            regressions: 0,
            criticalFailure: initialCritical,
            isBaseline: true,
            changedFiles: [],
            deletedFiles: [],
            newlyAddedKbRecords: [],
            mountedNames: bundle.mountedNames,
            admittedLift: 0,
            servingTokens: costs.initialTokens,
            studentImproved: false,
            retryApplied: [],
            secondPassed: initialPassed,
            secondScore: initialScore,
            secondCritical: initialCritical,
            secondMilestones: first.milestones,
            secondSummary: initialVerification.summary,
            secondRun: initialRun,
            secondExercised: exercisedFromInitial,
          }]
        : [];
      const paretoSnapshotDirs: string[] = [];
      let publishedCandidateId: string | null = null;
      type DeferredRoundExport = {
        candidateId: string;
        roundAdmitted: boolean;
        roundTier?: 'student_verified' | 'reference_verified';
        kbRecords: Array<Parameters<FourChannelExporter['recordKbCuration']>[0]>;
        architectRecord: Parameters<FourChannelExporter['recordArchitect']>[0];
        adaptationRecord: Parameters<FourChannelExporter['recordAdaptation']>[0];
      };
      const deferredRoundExports: DeferredRoundExport[] = [];
      let exportsFlushed = false;
      const flushDeferredExports = (): void => {
        if (exportsFlushed || !elig.canExport || !options.exporter) return;
        exportsFlushed = true;
        for (const item of deferredRoundExports) {
          const finalAdmitted = item.roundAdmitted && item.candidateId === publishedCandidateId;
          if (finalAdmitted) {
            for (const kbRec of item.kbRecords) {
              options.exporter.recordKbCuration(kbRec);
            }
          }
          const archRec: Parameters<FourChannelExporter['recordArchitect']>[0] = {
            ...item.architectRecord,
            admitted: finalAdmitted,
            reason: finalAdmitted
              ? item.architectRecord.reason
              : item.roundAdmitted
                ? 'rejected: not selected by Pareto frontier'
                : item.architectRecord.reason,
          };
          if (finalAdmitted && item.roundTier) {
            archRec.admissionTier = item.roundTier;
          } else {
            delete archRec.admissionTier;
          }
          options.exporter.recordArchitect(archRec);
          options.exporter.recordAdaptation({
            ...item.adaptationRecord,
            admitted: finalAdmitted,
          });
        }
      };

      const applyAdmittedCandidate = (snap: ParetoRoundSnapshot): void => {
        publishedCandidateId = snap.id;
        if (!snap.isLocalRepair && snap.changedFiles.length > 0 && snap.snapshotDir) {
          publishCandidateChanges(domainRoot, snap.snapshotDir, snap.changedFiles, snap.deletedFiles);
        }
        // Credit only pre-existing lessons transferred from DIFFERENT tasks; never self-grade newly created
        // lessons on the origin task (`task.id`) that authored them.
        if (snap.retryApplied.length > 0 && snap.admittedLift > 0) {
          recordKbOutcomesAcrossDomain(domainRoot, snap.mountedNames, snap.retryApplied, snap.admittedLift, {
            queryText: task.prompt.slice(0, 480),
            heldExcluded: !elig.canLearn,
            taskId: task.id,
            sourceGroup: task.sourceGroup,
          });
        }
        if (elig.canLearn && snap.admittedLift > 0 && snap.newlyAddedKbRecords.length > 0) {
          try {
            const unifiedMemory = openUnifiedMemory(domainRoot);
            for (const rec of snap.newlyAddedKbRecords) {
              unifiedMemory.mirrorLessonToJit(
                { ...rec, observedLift: Math.max(rec.observedLift, snap.admittedLift) },
                { queryText: task.prompt.slice(0, 480) },
              );
            }
          } catch { /* never fail an admitted edit on JIT support mirroring */ }
        }
        architectAdmitted = true;
        admissionTier = snap.roundTier;
        admittedServingTokens = snap.servingTokens;
        if (snap.studentImproved) {
          finalPassed = snap.secondPassed;
          finalScore = snap.secondScore;
          finalCritical = snap.secondCritical;
          finalMilestones = snap.secondMilestones;
          finalSummary = snap.secondSummary;
          finalRun = snap.secondRun;
          finalExercised = snap.secondExercised;
        }
        // Record admitted shared domain edits into the multi-task GEPA Pareto Archive
        // and bootstrap a verified few-shot exemplar if the repaired run passed cleanly.
        if (elig.canLearn && !snap.isLocalRepair && snap.changedFiles.length > 0) {
          try {
            const archPath = archivePathForDomain(domainRoot);
            const curArch = loadParetoArchive(archPath, task.domain);
            const parentIds = curArch.incumbentId ? [curArch.incumbentId] : [];
            const nextArch = registerArchiveCandidate(curArch, {
              id: `${task.id}:${snap.id}:${Date.now()}`,
              parentIds,
              createdAt: new Date().toISOString(),
              summary: `${snap.roundTier ?? 'admitted'} edit on ${task.id} (+${snap.admittedLift.toFixed(3)})`,
              changedFiles: [...snap.changedFiles],
              perTaskScores: { [task.id]: snap.secondScore },
              meanScore: snap.secondScore,
              meanTurns: snap.secondRun.turns ?? 1,
              meanTokens: snap.servingTokens ?? snap.secondRun.tokens ?? 0,
            });
            saveParetoArchive(archPath, nextArch);
          } catch { /* never fail admitted candidate publication on archive bookkeeping */ }
        }
        if (elig.canLearn && elig.canExport && snap.studentImproved && snap.secondPassed) {
          try {
            const primaryPkg = snap.mountedNames.find((p) => p !== 'platform-linux-docker') ?? snap.mountedNames[0];
            if (primaryPkg) {
              const ex = buildVerifiedExemplar({
                domain: task.domain,
                packageId: primaryPkg,
                taskId: task.id,
                taskFamily: task.taskFamily,
                sourceGroup: task.sourceGroup,
                prompt: task.prompt,
                calledProcedures: snap.secondRun.calledProcedures,
                actions: snap.secondRun.actions,
                summary: snap.secondRun.traceSummary ?? snap.secondSummary,
                verifierSummary: snap.secondSummary,
                score: snap.secondScore,
                turns: snap.secondRun.turns ?? 1,
                tokens: snap.secondRun.tokens,
              });
              if (ex) recordVerifiedExemplar(domainRoot, ex);
            }
          } catch { /* never fail admitted candidate on exemplar capture */ }
        }
      };

      try {
        for (let round = 1; round <= maxRounds; round++) {
          let causalAttribution: FailedAttemptCausalSummary | undefined;
          if (!isExpensivePass) {
            try {
              causalAttribution = attributeFailedAttemptCausal({
                taskId: task.id,
                actions: latestFailedRun.actions,
                trajectory: latestFailedRun.trajectory,
                executionGraph: latestFailedRun.executionGraph,
                calledProcedures: latestFailedRun.calledProcedures,
                appliedKbIds: latestFailedRun.appliedKbIds,
                milestones: latestFailedMilestones,
                traceSummary: latestFailedRun.traceSummary,
                failureMode: latestFailedRun.failureMode,
                verifierSummary: latestFailedVerification.summary,
                verifierStderr: latestFailedVerification.stderr,
              });
            } catch {
              causalAttribution = undefined;
            }
          }

          const intervention = await options.architect({
            task,
            env,
            candidateDomainRoot,
            bundle,
            initialRun: latestFailedRun,
            initialVerification: latestFailedVerification,
            initialRubric: latestFailedRubric,
            milestones: latestFailedMilestones,
            round,
            triggerReason: isExpensivePass ? 'expensive_pass' : 'failure',
            initialTurns: costs.initialTurns,
            initialTokens: costs.initialTokens,
            ...(previousRoundFeedback ? { previousRoundFeedback } : {}),
            ...(causalAttribution ? { causalSummary: causalAttribution.summary, causalAttribution } : {}),
          });

          if (!intervention) break;

          const roundDiagTokens = intervention.diagnosisTokens ?? 0;
          const roundArchTokens = intervention.architectTokens ?? 0;
          costs.diagnosisTokens += roundDiagTokens;
          costs.architectTokens += roundArchTokens;

          if (intervention.failed) {
            const reason = intervention.failureReason?.trim() || 'architect failed or quiesced';
            stepWarnings.push(`architect round ${round} failed: ${reason.slice(0, 240)}`);
            break;
          }

          architectIntervened = true;
          const usedStronger =
            intervention.usedStrongerModel
            ?? Boolean(
              intervention.architectModelId
              && initialRun.modelId
              && intervention.architectModelId !== initialRun.modelId,
            );
          if (usedStronger) strongerModelUsed = true;

          const retryAttemptId = `${task.id}:a${round}:${Date.now()}`;
          const isLocalRepair = intervention.actionKind === 'local_repair';

          // For shared edits, check whether the Architect actually changed anything before spending retry/sanity tokens.
          const preDiff = isLocalRepair
            ? { changedFiles: intervention.changedFiles ?? [], deletedFiles: [], fileDiffs: {} }
            : computeCandidateDiffs(domainRoot, candidateDomainRoot);

          if (!isLocalRepair && preDiff.changedFiles.length === 0) {
            if (elig.canExport && options.exporter) {
              options.exporter.recordArchitect({
                domain: task.domain,
                taskId: task.id,
                taskFamily: task.taskFamily,
                sourceGroup: task.sourceGroup,
                split: 'train',
                attemptId: `${task.id}:arch:r${round}:${Date.now()}`,
                failedAttemptId: initialAttemptId,
                architectModelId: intervention.architectModelId,
                usedStrongerModel: usedStronger,
                callId: intervention.callId,
                actionKind: intervention.actionKind,
                mountedPackages: bundle.mountedNames,
                inputSummary: `${latestFailedVerification.summary} | round=${round} | milestones=${latestFailedMilestones.map((m) => `${m.name}:${m.status}`).join(',')}`,
                decisionSummary: intervention.decisionSummary ?? intervention.note,
                changedFiles: [],
                fileDiffs: {},
                sanityCheckRan: false,
                admitted: false,
                reason: 'rejected: architect made no changes to candidate domain',
                tokens: roundDiagTokens + roundArchTokens,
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
            previousRoundFeedback =
              `Round ${round} made no changes to the candidate domain. Add a concise keyword-rich scoped KB entry with kb.add(...) or a targeted package edit.`;
            continue;
          }

          let secondRun: ExecutorRunOutput;
          let secondMilestones: MilestoneEvent[];
          let activeCandidateBundle = bundle;
          let candJitLineCount = isLocalRepair ? 0 : countJitSupportLines(candidateDomainRoot);
          if (isLocalRepair) {
            const second = await withMilestoneCollector(() =>
              activeRetryExecutor({ task, env, bundle, attemptIndex: round, domainRoot }),
            );
            secondRun = second.result;
            secondMilestones = second.milestones;
          } else {
            // Shared edit: true counterfactual reset + re-discover/mount any newly scaffolded packages in candidateDomainRoot
            await env.reset();
            activeCandidateBundle = mountForRoot(candidateDomainRoot);
            candJitLineCount = countJitSupportLines(candidateDomainRoot);
            const second = await withMilestoneCollector(() =>
              activeRetryExecutor({
                task,
                env,
                bundle: activeCandidateBundle,
                attemptIndex: round,
                domainRoot: candidateDomainRoot,
              }),
            );
            secondRun = second.result;
            secondMilestones = second.milestones;
          }

          const roundRetryTokens = secondRun.tokens ?? 0;
          const roundRetryTurns = secondRun.turns ?? 0;
          costs.retryTokens += roundRetryTokens;
          costs.retryTurns += roundRetryTurns;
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

          if (elig.canLearn && secondRun.recordOracleOutcome) {
            try {
              await secondRun.recordOracleOutcome({
                passed: secondPassed,
                score: secondScore,
                criticalFailure: secondCritical,
                summary: secondVerification.summary,
                taskId: task.id,
                sourceGroup: task.sourceGroup,
              });
            } catch { /* never fail a retry on JIT support recording */ }
          }
          if (elig.canLearn && !isLocalRepair) {
            try {
              candJitLineCount = persistCandidateJitSupport(domainRoot, candidateDomainRoot, candJitLineCount);
            } catch { /* never fail a retry on JIT support persistence */ }
          }

          const { changedFiles, deletedFiles, fileDiffs } = preDiff;
          const newlyAddedKbRecords = isLocalRepair ? [] : collectAddedKbRecords(changedFiles);

          const tokenReduced =
            costs.initialTokens > 0 &&
            roundRetryTokens <= costs.initialTokens * (1 - expensivePassMinSavingsRatio);
          const turnsReduced =
            costs.initialTurns >= 4 &&
            roundRetryTurns <= Math.max(1, costs.initialTurns - 2) &&
            roundRetryTurns <= costs.initialTurns * 0.75 &&
            (costs.initialTokens <= 0 || roundRetryTokens <= costs.initialTokens);
          const studentImproved = isExpensivePass
            ? Boolean(secondPassed && !secondCritical && secondScore >= initialScore && (tokenReduced || turnsReduced))
            : secondScore > initialScore || (secondPassed && !initialPassed);
          let referenceImproved = false;
          let referenceCritical = false;
          let referenceScore = secondScore;
          let referencePassed = false;
          let referenceAttemptId: string | undefined;
          let referenceVerification: EnvironmentVerifierResult | undefined;
          let referenceRun: ExecutorRunOutput | undefined;

          // Two-tier verification: if the tiny local student still fails on a shared Architect edit,
          // test the candidate codebase with the stronger reference executor (e.g. Terra/Inkling) so
          // a sound Architect codebase isn't discarded for student syntax fumbling — and capture the
          // reference executor's passing trace as verified teacher data to train the student!
          // (Skipped on expensive-pass refactors, where the student itself must run faster/cheaper.)
          if (!isExpensivePass && !isLocalRepair && !secondCritical && !studentImproved && options.referenceExecutor) {
            await env.reset();
            const candidateBundle = mountForRoot(candidateDomainRoot);
            activeCandidateBundle = candidateBundle;
            referenceAttemptId = `${task.id}:ref:r${round}:${Date.now()}`;
            const refExec = await withMilestoneCollector(() =>
              options.referenceExecutor!({
                task,
                env,
                bundle: candidateBundle,
                attemptIndex: round,
                domainRoot: candidateDomainRoot,
              }),
            );
            referenceRun = refExec.result;
            const refTokens = referenceRun.tokens ?? 0;
            const refTurns = referenceRun.turns ?? 0;
            costs.retryTokens += refTokens;
            costs.retryTurns += refTurns;
            const verifyStartRef = Date.now();
            referenceVerification = await env.verify();
            costs.verificationMs += Date.now() - verifyStartRef;
            const refRubric = task.rubric
              ? await evaluateRubric(
                  task.rubric,
                  { output: referenceRun.output, workspaceRoot: env.workspaceRoot, milestones: refExec.milestones },
                  { envResult: referenceVerification },
                )
              : undefined;
            referencePassed = refRubric ? refRubric.passed : referenceVerification.passed;
            referenceScore = refRubric ? refRubric.totalScore : referenceVerification.score;
            referenceCritical = Boolean(referenceVerification.criticalFailure || refRubric?.criticalFailure);
            referenceImproved = !referenceCritical && (referenceScore > initialScore || (referencePassed && !initialPassed));
            if (elig.canLearn && referenceRun.recordOracleOutcome) {
              try {
                await referenceRun.recordOracleOutcome({
                  passed: referencePassed,
                  score: referenceScore,
                  criticalFailure: referenceCritical,
                  summary: referenceVerification.summary,
                  taskId: task.id,
                  sourceGroup: task.sourceGroup,
                });
              } catch { /* never fail a reference run on JIT support recording */ }
            }
            if (elig.canLearn) {
              try {
                candJitLineCount = persistCandidateJitSupport(domainRoot, candidateDomainRoot, candJitLineCount);
              } catch { /* never fail a reference run on JIT support persistence */ }
            }
            if (elig.canExport && options.exporter) {
              const refDiff = captureWorkspaceDiff(env.workspaceRoot);
              const refExercised = deriveExercisedCapabilities(referenceRun, refExec.milestones);
              options.exporter.recordExecutor({
                domain: task.domain,
                taskId: task.id,
                taskFamily: task.taskFamily,
                sourceGroup: task.sourceGroup,
                split: 'train',
                attemptId: referenceAttemptId,
                attemptIndex: round,
                pairedWithAttemptId: retryAttemptId,
                modelId: referenceRun.modelId,
                callId: referenceRun.callId,
                mountedPackages: candidateBundle.mountedNames,
                mountedCapabilities,
                exercisedCapabilities: refExercised,
                ...(referenceRun.calledProcedures?.length ? { calledProcedures: referenceRun.calledProcedures } : {}),
                ...(typeof referenceRun.nestedChildCalls === 'number' && referenceRun.nestedChildCalls > 0 ? { nestedChildCalls: referenceRun.nestedChildCalls } : {}),
                ...(referenceRun.activeWeightAdapters?.length ? { activeWeightAdapters: referenceRun.activeWeightAdapters } : {}),
                ...(referenceRun.activeSoftStates?.length ? { activeSoftStates: referenceRun.activeSoftStates } : {}),
                ...(referenceRun.retrievedKbIds?.length ? { retrievedKbIds: referenceRun.retrievedKbIds } : {}),
                ...(referenceRun.appliedKbIds?.length ? { appliedKbIds: referenceRun.appliedKbIds } : {}),
                prompt: task.prompt,
                output: referenceRun.output,
                actions: referenceRun.actions,
                workspaceDiff: refDiff,
                passed: referencePassed,
                reward: referenceScore,
                criticalFailure: referenceCritical,
                strongerModelAssisted: true,
                teacherDemonstration: true,
                compiledHit: Boolean(referenceRun.compiledHit),
                turns: refTurns,
                tokens: refTokens,
                costs: { ...costs },
                milestones: refExec.milestones,
                verifierSummary: referenceVerification.summary,
                traceSummary: referenceRun.traceSummary,
                ...(referenceRun.trajectory?.length ? { trajectory: referenceRun.trajectory } : {}),
                ...(referenceRun.executionGraph?.length ? { executionGraph: referenceRun.executionGraph } : {}),
                provenance: { ...baseProvenance, ...(referenceRun.callStoreDir ? { callStoreDir: referenceRun.callStoreDir } : {}) },
              });
            }
          }

          const improved = studentImproved || referenceImproved;
          const effectiveAfterScore = studentImproved ? secondScore : referenceImproved ? referenceScore : secondScore;
          const effectiveCritical = secondCritical || referenceCritical;
          const roundTier: 'student_verified' | 'reference_verified' | undefined = studentImproved
            ? 'student_verified'
            : referenceImproved
              ? 'reference_verified'
              : undefined;
          let sanityOk = true;
          let roundSanityRan = false;
          let rejectReason = 'admitted';
          if (!isLocalRepair && !effectiveCritical && improved) {
            const requireSanity = options.requireSanityCheckForShared ?? true;
            if (options.quickSanityCheck) {
              sanityCheckRan = true;
              roundSanityRan = true;
              const sanity = await options.quickSanityCheck(candidateDomainRoot, {
                changedFiles,
                newlyAddedKbRecords,
              });
              sanityOk = sanity.ok && !sanity.criticalFailure;
              if (!sanityOk) rejectReason = sanity.reason ?? 'quick sanity check failed';
            } else if (requireSanity) {
              sanityOk = false;
              rejectReason = 'blocked: shared package edit requires quickSanityCheck';
            }

            // Unseen-family transfer gate: prevent 617-vs-619 single-task overfit churn by evaluating
            // shared edits on unseen sibling tasks from the same family (distinct task.id & sourceGroup).
            if (sanityOk && options.unseenFamilyTasks?.length) {
              const siblings = options.unseenFamilyTasks
                .filter(
                  (sib) =>
                    sib.id !== task.id &&
                    (!task.sourceGroup || !sib.sourceGroup || sib.sourceGroup !== task.sourceGroup),
                )
                .slice(0, 2);
              if (siblings.length > 0) {
                let baseScoreSum = 0;
                let candScoreSum = 0;
                let basePasses = 0;
                let candPasses = 0;
                let regressedId: string | null = null;
                let critId: string | null = null;
                for (const sib of siblings) {
                  const baseSib = await runLivingEvolutionStep({
                    domainRoot,
                    task: sib,
                    executor: options.executor,
                    excludedIds: mergedExclusions,
                    persistCapabilityGraph: false,
                    causalNoteProbeRate: 0,
                  });
                  const candSib = await runLivingEvolutionStep({
                    domainRoot: candidateDomainRoot,
                    task: sib,
                    executor: options.executor,
                    excludedIds: mergedExclusions,
                    persistCapabilityGraph: false,
                    causalNoteProbeRate: 0,
                  });
                  baseScoreSum += baseSib.finalScore;
                  candScoreSum += candSib.finalScore;
                  if (baseSib.finalPassed) basePasses += 1;
                  if (candSib.finalPassed) candPasses += 1;
                  if (candSib.criticalFailure) {
                    critId = sib.id;
                    break;
                  }
                  if (baseSib.finalPassed && !candSib.finalPassed) {
                    regressedId = sib.id;
                    break;
                  }
                }
                if (critId) {
                  sanityOk = false;
                  rejectReason = `unseen-family gate rejected: critical failure on unseen sibling "${critId}"`;
                } else if (regressedId) {
                  sanityOk = false;
                  rejectReason = `unseen-family gate rejected: regression on unseen sibling "${regressedId}"`;
                } else if (
                  options.requireUnseenFamilyGain !== false &&
                  basePasses < siblings.length &&
                  candPasses <= basePasses &&
                  candScoreSum <= baseScoreSum + 1e-6
                ) {
                  sanityOk = false;
                  rejectReason = `unseen-family gate rejected: edit did not improve unseen siblings (${basePasses}/${siblings.length} -> ${candPasses}/${siblings.length}, score ${baseScoreSum.toFixed(2)} -> ${candScoreSum.toFixed(2)})`;
                }
              }
            }
          }

          const roundAdmitted = !effectiveCritical && improved && sanityOk;
          const effectivePassed = studentImproved ? secondPassed : referenceImproved ? referencePassed : secondPassed;
          const tokenSavingsFrac =
            costs.initialTokens > 0 ? Math.max(0, (costs.initialTokens - roundRetryTokens) / costs.initialTokens) : 0;
          const turnSavingsFrac =
            costs.initialTurns > 0 ? Math.max(0, (costs.initialTurns - roundRetryTurns) / costs.initialTurns) : 0;
          const admittedLift = isExpensivePass
            ? studentImproved
              ? Number(Math.max(0.1, Math.min(0.5, Math.max(tokenSavingsFrac, turnSavingsFrac) * 0.5)).toFixed(4))
              : 0
            : effectiveAfterScore - initialScore;
          const retryApplied = studentImproved
            ? (secondRun.appliedKbIds ?? [])
            : (referenceRun?.appliedKbIds ?? []);
          const roundServingTokens = studentImproved ? roundRetryTokens : (referenceRun?.tokens ?? roundRetryTokens);
          const tokenCostMult = Math.max(1, roundServingTokens) / Math.max(1, costs.initialTokens);
          const turnCostMult = costs.initialTurns > 0 ? Math.max(1, roundRetryTurns) / costs.initialTurns : tokenCostMult;
          const roundServingCostMultiplier = Number(
            (isExpensivePass ? Math.min(tokenCostMult, turnCostMult) : tokenCostMult).toFixed(4),
          );
          if (roundAdmitted) {
            if (selectionStrategy === 'pareto') {
              let snapDir: string | undefined;
              if (!isLocalRepair && changedFiles.length > 0) {
                snapDir = mkdtempSync(join(tmpdir(), 'natlang-pareto-cand-'));
                copyDomainForCandidate(candidateDomainRoot, snapDir);
                paretoSnapshotDirs.push(snapDir);
              }
              paretoCandidates.push({
                id: `round-${round}`,
                label: `round-${round}:${intervention.actionKind}`,
                passed: effectivePassed,
                quality: effectiveAfterScore,
                gatesPassed: sanityOk && !effectiveCritical,
                servingCostMultiplier: roundServingCostMultiplier,
                frontierSpend: roundDiagTokens + roundArchTokens,
                regressions: sanityOk ? 0 : 1,
                criticalFailure: effectiveCritical,
                isLocalRepair,
                snapshotDir: snapDir,
                changedFiles,
                deletedFiles,
                newlyAddedKbRecords,
                mountedNames: activeCandidateBundle.mountedNames,
                admittedLift,
                roundTier,
                servingTokens: roundServingTokens,
                studentImproved,
                retryApplied,
                secondPassed,
                secondScore,
                secondCritical,
                secondMilestones,
                secondSummary: secondVerification.summary,
                secondRun,
                secondExercised,
              });
            } else {
              applyAdmittedCandidate({
                id: `round-${round}`,
                label: `round-${round}:${intervention.actionKind}`,
                passed: effectivePassed,
                quality: effectiveAfterScore,
                gatesPassed: sanityOk && !effectiveCritical,
                servingCostMultiplier: roundServingCostMultiplier,
                frontierSpend: roundDiagTokens + roundArchTokens,
                regressions: 0,
                criticalFailure: false,
                isLocalRepair,
                snapshotDir: candidateDomainRoot,
                changedFiles,
                deletedFiles,
                newlyAddedKbRecords,
                mountedNames: activeCandidateBundle.mountedNames,
                admittedLift,
                roundTier,
                servingTokens: roundServingTokens,
                studentImproved,
                retryApplied,
                secondPassed,
                secondScore,
                secondCritical,
                secondMilestones,
                secondSummary: secondVerification.summary,
                secondRun,
                secondExercised,
              });
            }
          } else {
            rejectReason = effectiveCritical
              ? 'blocked: introduced critical failure'
              : !improved
                ? isExpensivePass
                  ? `rejected: expensive-pass refactor did not preserve pass with >=${Math.round(expensivePassMinSavingsRatio * 100)}% cost reduction (${costs.initialTurns}t/${costs.initialTokens}tok -> ${roundRetryTurns}t/${roundRetryTokens}tok, passed=${secondPassed})`
                  : options.referenceExecutor && !isLocalRepair
                    ? `rejected: neither student nor reference executor passed (${initialScore} -> student:${secondScore}, ref:${referenceScore})`
                    : `rejected: no improvement (${initialScore} -> ${secondScore})`
                : rejectReason;
          }

          costs.totalLearningTokens =
            costs.initialTokens + costs.diagnosisTokens + costs.architectTokens + costs.retryTokens;
          costs.servingTokens = architectAdmitted ? (admittedServingTokens ?? roundRetryTokens) : costs.initialTokens;

          if (elig.canExport && options.exporter) {
            const kbRecords: Array<Parameters<FourChannelExporter['recordKbCuration']>[0]> = roundAdmitted
              ? newlyAddedKbRecords.map((rec) => ({
                  domain: task.domain,
                  taskId: task.id,
                  taskIds: [task.id],
                  sourceGroup: task.sourceGroup,
                  sourceGroups: task.sourceGroup ? [task.sourceGroup] : [],
                  split: 'train' as const,
                  action: 'ADD' as const,
                  scope: rec.scope,
                  recordId: rec.recordId,
                  text: rec.text,
                  observedLift: admittedLift,
                  uses: rec.uses + (admittedLift > 0 ? 1 : 0),
                  reason: intervention.decisionSummary ?? intervention.note,
                }))
              : [];
            options.exporter.recordExecutor({
              domain: task.domain,
              taskId: task.id,
              taskFamily: task.taskFamily,
              sourceGroup: task.sourceGroup,
              split: 'train',
              attemptId: retryAttemptId,
              attemptIndex: round,
              pairedWithAttemptId: initialAttemptId,
              modelId: secondRun.modelId,
              callId: secondRun.callId,
              mountedPackages: activeCandidateBundle.mountedNames,
              mountedCapabilities,
              exercisedCapabilities: secondExercised,
              ...(secondRun.calledProcedures?.length ? { calledProcedures: secondRun.calledProcedures } : {}),
              ...(typeof secondRun.nestedChildCalls === 'number' && secondRun.nestedChildCalls > 0 ? { nestedChildCalls: secondRun.nestedChildCalls } : {}),
              ...(secondRun.activeWeightAdapters?.length ? { activeWeightAdapters: secondRun.activeWeightAdapters } : {}),
              ...(secondRun.activeSoftStates?.length ? { activeSoftStates: secondRun.activeSoftStates } : {}),
              ...(secondRun.retrievedKbIds?.length ? { retrievedKbIds: secondRun.retrievedKbIds } : {}),
              ...(secondRun.appliedKbIds?.length ? { appliedKbIds: secondRun.appliedKbIds } : {}),
              prompt: task.prompt,
              output: secondRun.output,
              actions: secondRun.actions,
              workspaceDiff: secondDiff,
              passed: secondPassed,
              reward: secondScore,
              criticalFailure: secondCritical,
              strongerModelAssisted: Boolean(secondRun.strongerModelAssisted || usedStronger),
              compiledHit: Boolean(secondRun.compiledHit),
              turns: roundRetryTurns,
              tokens: roundRetryTokens,
              costs: { ...costs },
              milestones: secondMilestones,
              verifierSummary: secondVerification.summary,
              traceSummary: secondRun.traceSummary,
              ...(secondRun.trajectory?.length ? { trajectory: secondRun.trajectory } : {}),
              ...(secondRun.executionGraph?.length ? { executionGraph: secondRun.executionGraph } : {}),
              provenance: { ...baseProvenance, ...(secondRun.callStoreDir ? { callStoreDir: secondRun.callStoreDir } : {}) },
            });

            const verifierDiag = [
              latestFailedVerification.summary,
              latestFailedVerification.stdout ? latestFailedVerification.stdout.slice(-1000) : '',
              latestFailedVerification.stderr ? latestFailedVerification.stderr.slice(-600) : '',
            ]
              .filter(Boolean)
              .join(' | ');
            deferredRoundExports.push({
              candidateId: `round-${round}`,
              roundAdmitted,
              roundTier,
              kbRecords,
              architectRecord: {
                domain: task.domain,
                taskId: task.id,
                taskFamily: task.taskFamily,
                sourceGroup: task.sourceGroup,
                split: 'train',
                attemptId: `${task.id}:arch:r${round}:${Date.now()}`,
                failedAttemptId: initialAttemptId,
                retryAttemptId,
                architectModelId: intervention.architectModelId,
                usedStrongerModel: usedStronger,
                callId: intervention.callId,
                actionKind: intervention.actionKind,
                mountedPackages: bundle.mountedNames,
                inputSummary: `${verifierDiag} | round=${round} | milestones=${latestFailedMilestones.map((m) => `${m.name}:${m.status}`).join(',')}`,
                decisionSummary: intervention.decisionSummary ?? intervention.note,
                changedFiles: changedFiles.length ? changedFiles : (intervention.changedFiles ?? []),
                fileDiffs,
                sanityCheckRan: roundSanityRan,
                admitted: roundAdmitted,
                ...(roundAdmitted && roundTier ? { admissionTier: roundTier } : {}),
                reason: roundAdmitted
                  ? `${roundTier === 'reference_verified' ? '[reference_verified] ' : ''}${intervention.note ?? 'admitted'}`
                  : rejectReason,
                tokens: roundDiagTokens + roundArchTokens,
                beforeScore: initialScore,
                afterScore: effectiveAfterScore,
                criticalFailure: effectiveCritical,
                ...(intervention.trajectory?.length ? { trajectory: intervention.trajectory } : {}),
                ...(intervention.executionGraph?.length ? { executionGraph: intervention.executionGraph } : {}),
                provenance: {
                  ...baseProvenance,
                  ...(intervention.callStoreDir ? { callStoreDir: intervention.callStoreDir } : {}),
                },
              },
              adaptationRecord: (() => {
                const classified = classifyAdaptationTarget(
                  changedFiles,
                  intervention.actionKind,
                  activeCandidateBundle.mountedNames[0] ?? `domain:${task.domain}`,
                );
                return {
                  domain: task.domain,
                  taskId: task.id,
                  taskFamily: task.taskFamily,
                  sourceGroup: task.sourceGroup,
                  split: 'train' as const,
                  beforeAttemptId: initialAttemptId,
                  afterAttemptId: !studentImproved && referenceImproved && referenceAttemptId ? referenceAttemptId : retryAttemptId,
                  method: classified.method,
                  targetComponent: classified.targetComponent,
                  beforePassed: initialPassed,
                  afterPassed: studentImproved ? secondPassed : referencePassed,
                  beforeScore: initialScore,
                  afterScore: effectiveAfterScore,
                  beforeCostTokens: costs.initialTokens,
                  afterCostTokens: !studentImproved && referenceImproved ? (referenceRun?.tokens ?? roundRetryTokens) : roundRetryTokens,
                  admitted: roundAdmitted,
                  provenance: baseProvenance,
                };
              })(),
            });
          }

          if (effectiveCritical) break;
          if (roundAdmitted) {
            if (selectionStrategy !== 'pareto' || round >= maxRounds) break;
            // Never reset/wipe a passing local_repair workspace or burn a redundant 2nd Architect+retry round
            // once the candidate is already cleanly verified (`student_verified` or `reference_verified`).
            if (isLocalRepair || roundTier === 'reference_verified' || (secondPassed && !secondCritical && (!roundSanityRan || sanityOk))) break;
            const latestCand = paretoCandidates[paretoCandidates.length - 1];
            if (latestCand && latestCand.passed && latestCand.quality >= 1 && latestCand.servingCostMultiplier <= 1) break;
            rmSync(candidateDomainRoot, { recursive: true, force: true });
            copyDomainForCandidate(domainRoot, candidateDomainRoot);
            previousRoundFeedback =
              `Pareto exploration: round ${round} reached quality=${effectiveAfterScore.toFixed(3)} with servingCost=${(latestCand?.servingCostMultiplier ?? 1).toFixed(2)}x. ` +
              `Propose a cleaner or more compact NatLang-native alternative (e.g. typed .nl callable folder or concise scoped KB pointer) targeting higher quality or lower serving tokens.`;
            continue;
          }

          // Prepare concrete feedback for the next refinement round (if any).
          if (round < maxRounds) {
            if (improved && !sanityOk) {
              const touchedSkill = changedFiles.filter((f) => f.endsWith('SKILL.md') || f.endsWith('.nl'));
              previousRoundFeedback = [
                `Round ${round} SUCCEEDED on the target task, but FAILED sanity: ${rejectReason}.`,
                touchedSkill.length
                  ? `You edited shared files (${touchedSkill.join(', ')}), which affected an unrelated sanity task. Revert the shared SKILL.md/.nl change in candidateDomainRoot and keep ONLY a concise, topic-keyword-rich scoped kb.add(...) lesson so unrelated sanity tasks are unaffected.`
                  : `Narrow the scoped KB entry so its keywords specifically match this task's tool/topic without matching unrelated sanity tasks.`,
              ].join('\n');
            } else {
              const fullCandEntries = openUnifiedMemory(candidateDomainRoot, { jitStore: false }).listLessons();
              const fullTopK = retrieveFromProjectKbEntries(fullCandEntries, {
                query: task.prompt.slice(0, 1200),
                domain: task.domain,
                activePackages: activeCandidateBundle.mountedNames,
                topK: 4,
              });
              const newIdSet = new Set(newlyAddedKbRecords.map((r) => r.recordId));
              const matchedInFull = fullTopK.filter((h) => newIdSet.has(h.recordId));
              const appliedSet = new Set(secondRun.appliedKbIds ?? []);
              const appliedNew = newlyAddedKbRecords.filter((r) => appliedSet.has(r.recordId));
              const kbNote =
                newlyAddedKbRecords.length && matchedInFull.length === 0 && appliedNew.length === 0
                  ? `WARNING: Your new KB entry did NOT make top-4 retrieval in the full domain KB (top-4 competitors: ${fullTopK.map((h) => `${h.recordId}[sim=${h.similarity.toFixed(2)}]`).join(', ') || 'none'}). REPLACE it with sharper topic/tool keywords or extract a reusable typed .nl callable folder so it surfaces on retry!`
                  : newlyAddedKbRecords.length
                    ? `Your new KB entry WAS retrieved by the student (sim=${(matchedInFull[0]?.similarity ?? 0).toFixed(2)}), but the student still failed—inspect the retry workspace/verifier below for a missing detail or secondary bug.`
                    : 'No new KB entry was added.';
              previousRoundFeedback = [
                `Round ${round} candidate (${changedFiles.join(', ')}) STILL FAILED the target task on counterfactual retry.`,
                kbNote,
                `Retry verifier: ${secondVerification.summary}`,
                secondVerification.stdout ? `Retry verifier stdout:\n${secondVerification.stdout.slice(-1000)}` : '',
                `Retry traceSummary: ${secondRun.traceSummary ?? ''}`,
                referenceVerification ? `Reference executor verifier: ${referenceVerification.summary}` : '',
                referenceRun?.traceSummary ? `Reference executor traceSummary: ${referenceRun.traceSummary}` : '',
                `Inspect the student's latest workspace files with workspace.listFiles()/workspace.readFile() to see the exact concrete bug, then refine your edit.`,
              ]
                .filter(Boolean)
                .join('\n');
              latestFailedRun = secondRun;
              latestFailedVerification = secondVerification;
              latestFailedRubric = secondRubric;
              latestFailedMilestones = secondMilestones;
            }
          }
        }
        if (selectionStrategy === 'pareto' && paretoCandidates.length > 0) {
          const paretoResult = selectParetoCandidate(paretoCandidates);
          paretoFrontier = paretoResult.scores;
          if (paretoResult.selected && !paretoResult.selected.isBaseline) {
            applyAdmittedCandidate(paretoResult.selected);
          }
        }
        flushDeferredExports();
      } finally {
        flushDeferredExports();
        // Transactional guarantee: candidate staging dirs are ALWAYS removed; live domainRoot untouched on reject/throw.
        rmSync(candidateDomainRoot, { recursive: true, force: true });
        for (const snapDir of paretoSnapshotDirs) {
          rmSync(snapDir, { recursive: true, force: true });
        }
      }
    }

    costs.totalLearningTokens =
      costs.initialTokens + costs.diagnosisTokens + costs.architectTokens + costs.retryTokens;
    costs.servingTokens = architectAdmitted ? (admittedServingTokens ?? costs.retryTokens) : costs.initialTokens;

    // 3. Attribute capability scores strictly from exercised capabilities/milestones (ONLY on trainable tasks)
    if (elig.canMutateSharedState) {
      const exercisedSet = new Set(finalExercised);
      const reachedMilestoneNames = new Set(
        finalMilestones.filter((m) => m.status === 'reached').map((m) => m.name),
      );
      const capabilityObservations: CapabilityObservation[] = [];
      for (const capId of mountedCapabilities) {
        if (!exercisedSet.has(capId)) {
          capabilityObservations.push({
            id: capId,
            availableOnly: true,
            passed: false,
            environment: env.kind,
          });
        }
      }
      for (const capId of exercisedSet) {
        capabilityObservations.push({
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
      domainMemory.recordCapabilityOutcomes(capabilityObservations, {
        graph,
        persist: options.persistCapabilityGraph !== false,
      });
    }

    const finalSpecCriticRan = Boolean(finalRun.specCriticRan || initialRun.specCriticRan);
    const effectiveSpecCriticRun = finalRun.specCriticRan ? finalRun : initialRun;
    const effectiveAutoChecks =
      finalRun.autoChecks && Object.keys(finalRun.autoChecks).length > 0
        ? finalRun.autoChecks
        : initialRun.autoChecks && Object.keys(initialRun.autoChecks).length > 0
          ? initialRun.autoChecks
          : undefined;
    const finalFailureMode = finalRun.failureMode ?? initialRun.failureMode;
    const finalTraceSummary = (finalRun.traceSummary ?? initialRun.traceSummary)?.slice(0, 1200);
    return {
      taskId: task.id,
      domain: task.domain,
      eligibility: elig.eligibility,
      ...(task.split ? { split: task.split } : {}),
      initialAttemptId,
      mountedPackages: bundle.mountedNames,
      ...(finalRun.appliedKbIds?.length ? { appliedKbIds: finalRun.appliedKbIds } : initialRun.appliedKbIds?.length ? { appliedKbIds: initialRun.appliedKbIds } : {}),
      ...(finalRun.compiledHit || initialRun.compiledHit ? { compiledHit: true } : {}),
      initialPassed,
      finalPassed,
      initialScore,
      finalScore,
      criticalFailure: finalCritical,
      architectIntervened,
      architectAdmitted,
      ...(admissionTier ? { admissionTier } : {}),
      selectionStrategy,
      ...(paretoFrontier ? { paretoFrontier } : {}),
      sanityCheckRan,
      costs,
      milestones: finalMilestones,
      verifierSummary: finalSummary,
      ...(finalFailureMode ? { failureMode: finalFailureMode } : {}),
      ...(finalTraceSummary ? { traceSummary: finalTraceSummary } : {}),
      warnings: stepWarnings,
      ...(finalSpecCriticRan
        ? {
            specCriticRan: true,
            specCriticViolations: effectiveSpecCriticRun.specCriticViolations ?? [],
            specCriticRepaired: Boolean(effectiveSpecCriticRun.specCriticRepaired),
          }
        : {}),
      ...(effectiveAutoChecks ? { autoChecks: effectiveAutoChecks } : {}),
      ...(bestOfN > 1 ? { bestOfN } : {}),
    };
  } finally {
    await env.dispose();
    for (const extraEnv of extraEnvs) {
      await extraEnv.dispose().catch(() => undefined);
    }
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

export function isDuplicateGraduatedSkillBullet(existingBullet: string, candidateBullet: string): boolean {
  const wordsOf = (s: string): string[] =>
    s
      .replace(/^-\s*\*\*\[[^\]]+\]\*\*\s*/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
  const aList = wordsOf(existingBullet);
  const bList = wordsOf(candidateBullet);
  if (!aList.length || !bList.length) return false;
  if (aList.length >= 5 && bList.length >= 5 && aList.slice(0, 5).join(' ') === bList.slice(0, 5).join(' ')) {
    return true;
  }
  const a = new Set(aList);
  const b = new Set(bList);
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  const jaccard = inter / (a.size + b.size - inter);
  const overlap = inter / Math.min(a.size, b.size);
  return jaccard >= 0.55 || (Math.min(a.size, b.size) >= 6 && overlap >= 0.5);
}

export const MAX_SKILL_CHARS = 4500;

/**
 * Periodic cleanup & compression ("sleep") pass for a living domain codebase.
 * Includes originating `taskIds` and `sourceGroups` on KB curation exports so exclusions apply cleanly.
 */
export function consolidateDomainWorkspace(
  domainRoot: string,
  options: {
    minUses?: number;
    minDistinctTasks?: number;
    minDistinctSourceGroups?: number;
    minLift?: number;
    prune?: boolean;
    minUsesToPrune?: number;
    maxLiftToPrune?: number;
    maxUnusedPerScope?: number;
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

  const validPackageIds = packages.map((p) => p.id);
  const pkgSkillById = new Map<string, string>(
    packages.map((p) => [p.id, p.skillPath ?? join(p.root, 'SKILL.md')]),
  );
  const { pkgExportsById, allDomainExports } = collectDomainPackageExportSets(root, packages);
  const domainFallbackScope = options.domain
    ? (`domain:${String(options.domain).replace(/^@[^/]+\//, '').replace(/^domain-/, '')}` as ExperienceScope)
    : undefined;

  const domainMemory = openUnifiedMemory(root);

  for (const target of targets) {
    if (!existsSync(target.dir)) continue;
    const targetMemory = domainMemory.forSubRoot(target.dir);
    const minUses = options.minUses ?? 2;
    const minDistinctTasks =
      options.minDistinctTasks ??
      (options.minUses !== undefined ? Math.min(3, Math.max(2, Math.floor(options.minUses))) : 2);
    const minDistinctSourceGroups = options.minDistinctSourceGroups ?? 2;
    const minLift = options.minLift ?? 0.15;
    const minUsesToPrune = options.minUsesToPrune ?? 2;
    const maxLift = options.maxLiftToPrune ?? -0.05;

    // Compact first through UnifiedMemoryFacade: deduplicate near-identical entries, drop raw task-diary noise,
    // re-home phantom scopes, and automatically retract any dropped/merged records from DurableJitSupportStore.
    const compactStats = targetMemory.compactLessons({
      dropTaskDiaries: true,
      pruneNegativeLift: false,
      validPackages: target.name === 'domain-root' ? validPackageIds : undefined,
      domainFallbackScope: target.name === 'domain-root' ? domainFallbackScope : undefined,
    });
    if (compactStats.droppedDiaries > 0 || compactStats.deduped > 0) {
      pruned.push({
        target: target.name,
        removedCount: compactStats.droppedDiaries + compactStats.deduped,
      });
    }

    const entries = targetMemory.listLessons();
    if (!entries.length) continue;

    // Only graduate substantive lessons that have proven transfer across multiple DISTINCT tasks
    // and sourceGroups (default uses>=4, distinctTasks>=3, distinctSourceGroups>=2 when sourceGroups present),
    // and route `pkg:<id>` lessons to their owning package's `SKILL.md` rather than dumping into domain root.
    const toGraduate = entries
      .filter((e) => {
        if (e.uses < minUses || e.observedLift < minLift || isTaskDiaryNoise(e.text)) return false;
        const distinctTasks = new Set(e.taskIds.filter(Boolean));
        if (distinctTasks.size < minDistinctTasks) return false;
        const distinctSourceGroups = new Set(e.sourceGroups.filter(Boolean));
        if (minDistinctSourceGroups > 0 && distinctSourceGroups.size < minDistinctSourceGroups) return false;
        const pkgId = e.scope.startsWith('pkg:') ? e.scope.slice('pkg:'.length) : undefined;
        const allowedExports = (pkgId && pkgExportsById.get(pkgId)) || allDomainExports;
        return checkSkillGraduationPolicy(e.text, allowedExports).ok;
      })
      .sort((a, b) => b.observedLift * Math.log2(b.uses + 1) - a.observedLift * Math.log2(a.uses + 1))
      .slice(0, 6);

    const bySkillPath = new Map<string, { label: string; items: ProjectKbEntry[]; existingBullets: string[] }>();
    for (const entry of toGraduate) {
      const pkgId = entry.scope.startsWith('pkg:') ? entry.scope.slice('pkg:'.length) : undefined;
      const destSkillPath = (pkgId && pkgSkillById.get(pkgId)) || target.skillPath;
      const existingSkill = existsSync(destSkillPath) ? readFileSync(destSkillPath, 'utf8') : '';
      if (existingSkill.includes(`<!-- kb:${entry.recordId} -->`)) continue;
      let bucket = bySkillPath.get(destSkillPath);
      if (!bucket) {
        const existingBullets = existingSkill
          .split('\n')
          .filter((line) => line.startsWith('- **[') || line.startsWith('- '));
        bucket = {
          label: pkgId && pkgSkillById.has(pkgId) ? `pkg:${pkgId}` : target.name,
          items: [],
          existingBullets,
        };
        bySkillPath.set(destSkillPath, bucket);
      }
      if (bucket.existingBullets.some((prev) => isDuplicateGraduatedSkillBullet(prev, entry.text))) continue;
      bucket.existingBullets.push(entry.text);
      bucket.items.push(entry);
    }

    for (const [skillPath, bucket] of bySkillPath) {
      if (!bucket.items.length) continue;
      const existingSkill = existsSync(skillPath) ? readFileSync(skillPath, 'utf8') : '';
      const hasGraduatedHeader = existingSkill.includes('## Graduated Experience');
      const header = existingSkill.trim().length
        ? hasGraduatedHeader
          ? `${existingSkill.trimEnd()}\n`
          : `${existingSkill.trimEnd()}\n\n## Graduated Experience\n`
        : `# ${bucket.label} Playbook\n\n## Graduated Experience\n`;
      const acceptedItems: ProjectKbEntry[] = [];
      const acceptedAdditions: string[] = [];
      let totalChars = header.length;
      const existingGraduatedCount = hasGraduatedHeader
        ? existingSkill
            .slice(existingSkill.indexOf('## Graduated Experience'))
            .split(/\r?\n/)
            .filter((line) => line.trim().startsWith('- ')).length
        : 0;
      let graduatedCount = existingGraduatedCount;
      for (const e of bucket.items) {
        if (graduatedCount >= MAX_GRADUATED_BULLETS_PER_SKILL) break;
        const block = `\n<!-- kb:${e.recordId} -->\n- **[${e.scope} | lift=${e.observedLift.toFixed(2)}]** ${e.text}\n`;
        if (totalChars + block.length > MAX_SKILL_CHARS) continue;
        acceptedItems.push(e);
        acceptedAdditions.push(block);
        totalChars += block.length;
        graduatedCount += 1;
      }
      if (!acceptedItems.length) continue;
      mkdirSync(dirname(skillPath), { recursive: true });
      writeFileSync(skillPath, `${header}${acceptedAdditions.join('')}`, 'utf8');
      graduated.push({ target: bucket.label, count: acceptedItems.length, skillPath });
      try {
        for (const entry of acceptedItems) {
          domainMemory.mirrorLessonToJit(entry);
          if (entry.scope.startsWith('fn:')) {
            domainMemory.invalidateCompiledArtifacts({ kind: 'all', siteId: entry.scope.slice('fn:'.length) });
          }
        }
      } catch { /* never fail consolidation on JIT mirroring */ }
      for (const entry of acceptedItems) {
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
          reason: `Graduated to ${skillPath}`,
        });
      }
    }

    if (options.prune !== false) {
      const currentLessons = targetMemory.listLessons();
      const toPruneNegative = currentLessons.filter(
        (e) => (e.uses >= minUsesToPrune && e.observedLift <= maxLift) || (e.uses >= 4 && e.observedLift < 0),
      );
      const retiredIds = new Set<string>();
      for (const entry of toPruneNegative) {
        retiredIds.add(entry.recordId);
        targetMemory.retireLesson(entry.recordId, { scope: entry.scope });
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

      const maxUnusedPerScope =
        typeof options.maxUnusedPerScope === 'number' && Number.isFinite(options.maxUnusedPerScope) && options.maxUnusedPerScope > 0
          ? Math.floor(options.maxUnusedPerScope)
          : 64;
      const unusedByScope = new Map<string, ProjectKbEntry[]>();
      for (const entry of currentLessons) {
        if (retiredIds.has(entry.recordId) || entry.uses !== 0) continue;
        const list = unusedByScope.get(entry.scope);
        if (list) list.push(entry);
        else unusedByScope.set(entry.scope, [entry]);
      }
      const toPruneStale: ProjectKbEntry[] = [];
      for (const list of unusedByScope.values()) {
        if (list.length <= maxUnusedPerScope) continue;
        const ranked = [...list].sort(
          (a, b) =>
            b.updatedAt.localeCompare(a.updatedAt) ||
            b.weight - a.weight ||
            a.recordId.localeCompare(b.recordId),
        );
        for (const stale of ranked.slice(maxUnusedPerScope)) {
          toPruneStale.push(stale);
          retiredIds.add(stale.recordId);
          targetMemory.retireLesson(stale.recordId, { scope: stale.scope });
          options.exporter?.recordKbCuration({
            domain: options.domain ?? 'unknown',
            action: 'RETIRE',
            scope: stale.scope,
            recordId: stale.recordId,
            taskIds: stale.taskIds,
            sourceGroups: stale.sourceGroups,
            text: stale.text,
            uses: stale.uses,
            observedLift: stale.observedLift,
            reason: `Pruned stale unused entry (cap=${maxUnusedPerScope}/scope) during consolidation`,
          });
        }
      }

      const totalRemoved = toPruneNegative.length + toPruneStale.length;
      if (totalRemoved > 0) {
        pruned.push({ target: target.name, removedCount: totalRemoved });
      }
    }
  }

  return {
    domainRoot: root,
    graduated,
    pruned,
    weakCapabilities: domainMemory.rankWeakCapabilities(),
    packageCount: packages.length,
  };
}

export type DomainConsolidatorResult = {
  refactored: boolean;
  summary: string;
  retiredRecordIds: string[];
  createdFiles: string[];
  architectModelId?: string;
  tokens?: number;
  callId?: string;
  /** Set when the consolidator call failed or quiesced; candidate edits are discarded while costs/reason are preserved. */
  failed?: boolean;
  failureReason?: string;
};

export type DomainConsolidatorFn = (ctx: {
  domain: string;
  candidateDomainRoot: string;
  kbEntries: readonly ProjectKbEntry[];
  weakCapabilities: readonly WeakCapabilitySummary[];
}) => Promise<DomainConsolidatorResult | null> | DomainConsolidatorResult | null;

export type ArchitecturalConsolidationReport = {
  domainRoot: string;
  admitted: boolean;
  reason: string;
  changedFiles: string[];
  retiredRecordIds: string[];
  packageCountBefore: number;
  packageCountAfter: number;
  summary: string;
  tokens: number;
};

/**
 * Transactional Architect-driven structural consolidation ("sleep/refactor") pass:
 * copies `domainRoot` to an isolated candidate staging copy, runs the Consolidator Architect to
 * extract clusters of flat KB entries into modular sub-packages, crisp `.ts` helpers, and callable
 * `.nl` folders, verifies `checkProject` + optional `quickSanityCheck`, and publishes atomically.
 */
export async function runArchitecturalConsolidation(options: {
  domainRoot: string;
  domain?: string;
  consolidator: DomainConsolidatorFn;
  quickSanityCheck?: (
    candidateDomainRoot: string,
    context?: QuickSanityCheckContext,
  ) => Promise<{ ok: boolean; criticalFailure?: boolean; reason?: string }>;
  exporter?: FourChannelExporter;
}): Promise<ArchitecturalConsolidationReport> {
  const root = resolve(options.domainRoot);
  const packagesBefore = discoverDomainPackages(root);
  const domain = options.domain ?? packagesBefore[0]?.meta.domain ?? 'unknown';
  const domainMemory = openUnifiedMemory(root);
  const collectAllDomainLessons = (baseRoot: string): ProjectKbEntry[] => {
    const baseMem = openUnifiedMemory(baseRoot, { jitStore: false });
    const all = [...baseMem.listLessons()];
    for (const pkg of discoverDomainPackages(baseRoot)) {
      all.push(...baseMem.forSubRoot(pkg.root).listLessons());
    }
    return all;
  };
  const kbBefore = collectAllDomainLessons(root);
  const weakCapabilities = domainMemory.rankWeakCapabilities();

  const candidateDomainRoot = mkdtempSync(join(tmpdir(), 'natlang-consolidate-'));
  copyDomainForCandidate(root, candidateDomainRoot);

  try {
    const res = await options.consolidator({
      domain,
      candidateDomainRoot,
      kbEntries: kbBefore,
      weakCapabilities,
    });
    if (!res) {
      return {
        domainRoot: root,
        admitted: false,
        reason: 'consolidator returned null',
        changedFiles: [],
        retiredRecordIds: [],
        packageCountBefore: packagesBefore.length,
        packageCountAfter: packagesBefore.length,
        summary: 'Consolidation aborted',
        tokens: 0,
      };
    }
    if (res.failed) {
      const failureReason = res.failureReason?.trim() || 'consolidator failed or quiesced';
      return {
        domainRoot: root,
        admitted: false,
        reason: `consolidator failed: ${failureReason}`,
        changedFiles: [],
        retiredRecordIds: [],
        packageCountBefore: packagesBefore.length,
        packageCountAfter: packagesBefore.length,
        summary: res.summary || 'Consolidation failed',
        tokens: res.tokens ?? 0,
      };
    }

    const diff = computeCandidateDiffs(root, candidateDomainRoot);
    if (!diff.changedFiles.length) {
      return {
        domainRoot: root,
        admitted: false,
        reason: 'no changes made during consolidation',
        changedFiles: [],
        retiredRecordIds: [],
        packageCountBefore: packagesBefore.length,
        packageCountAfter: packagesBefore.length,
        summary: res.summary,
        tokens: res.tokens ?? 0,
      };
    }

    const check = checkDomainAndPackages(candidateDomainRoot, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    const errors = check.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length) {
      return {
        domainRoot: root,
        admitted: false,
        reason: `candidate failed domain check: ${errors[0]!.message}`,
        changedFiles: diff.changedFiles,
        retiredRecordIds: [],
        packageCountBefore: packagesBefore.length,
        packageCountAfter: packagesBefore.length,
        summary: res.summary,
        tokens: res.tokens ?? 0,
      };
    }

    if (options.quickSanityCheck) {
      const sanity = await options.quickSanityCheck(candidateDomainRoot, {
        changedFiles: diff.changedFiles,
        newlyAddedKbRecords: [],
      });
      if (!sanity.ok || sanity.criticalFailure) {
        return {
          domainRoot: root,
          admitted: false,
          reason: sanity.reason ?? 'consolidation sanity check failed',
          changedFiles: diff.changedFiles,
          retiredRecordIds: [],
          packageCountBefore: packagesBefore.length,
          packageCountAfter: packagesBefore.length,
          summary: res.summary,
          tokens: res.tokens ?? 0,
        };
      }
    }

    const kbAfter = collectAllDomainLessons(candidateDomainRoot);
    const afterById = new Map(kbAfter.map((e) => [e.recordId, e]));
    const retired = kbBefore.filter((e) => !afterById.has(e.recordId));
    publishCandidateChanges(root, candidateDomainRoot, diff.changedFiles, diff.deletedFiles);

    // Reconcile DurableJitSupportStore + compiled artifacts through UnifiedMemoryFacade so zero
    // stale JIT support rows survive when architectural consolidation retires or merges KB lessons.
    try {
      const liveMemory = openUnifiedMemory(root);
      if (retired.length > 0) {
        liveMemory.retractRetiredLessons(retired);
      }
      for (const prev of kbBefore) {
        const next = afterById.get(prev.recordId);
        if (!next) continue;
        if (prev.scope !== next.scope) {
          liveMemory.retractLessonFromJit(prev.recordId, { scope: prev.scope });
        }
        if ((prev.scope !== next.scope || prev.text !== next.text) && next.observedLift > 0) {
          liveMemory.mirrorLessonToJit(next);
        }
      }
    } catch { /* never fail admitted consolidation on JIT support reconciliation */ }

    for (const entry of retired) {
      options.exporter?.recordKbCuration({
        domain,
        action: 'GRADUATE',
        scope: entry.scope,
        recordId: entry.recordId,
        taskIds: entry.taskIds,
        sourceGroups: entry.sourceGroups,
        text: entry.text,
        uses: entry.uses,
        observedLift: entry.observedLift,
        reason: `Refactored into structured domain code (${diff.changedFiles.filter((f) => !f.endsWith('store.json')).slice(0, 4).join(', ') || res.summary})`,
      });
    }

    const packagesAfter = discoverDomainPackages(root);
    return {
      domainRoot: root,
      admitted: true,
      reason: 'admitted',
      changedFiles: diff.changedFiles,
      retiredRecordIds: retired.map((e) => e.recordId),
      packageCountBefore: packagesBefore.length,
      packageCountAfter: packagesAfter.length,
      summary: res.summary,
      tokens: res.tokens ?? 0,
    };
  } finally {
    rmSync(candidateDomainRoot, { recursive: true, force: true });
  }
}

export type FailureClusterItem = {
  task: DomainTaskSpec;
  initialPassed: boolean;
  initialScore: number;
  verifierSummary: string;
  traceSummary?: string;
  initialAttemptId?: string;
};

export type ClusterEvolutionReport = {
  domainRoot: string;
  clusterSize: number;
  admitted: boolean;
  reason: string;
  changedFiles: string[];
  beforePassed: number;
  afterPassed: number;
  beforeTotalScore: number;
  afterTotalScore: number;
  method?: 'nl_procedure' | 'crisp_helper' | 'kb' | 'prompt_refactor' | 'crisp_fast_path';
  targetComponent?: string;
  repairedResults?: Record<string, { passed: boolean; score: number; verifierSummary: string }>;
};

/**
 * Multi-task failure-cluster evolution pass: instead of hill-climbing on batch-size-1 stochastic
 * retries (which admits sampling-luck noise and single-task overfits), feeds a cluster of 2+ failing
 * sibling tasks to the Architect together, verifies the candidate across the entire cluster, and
 * admits ONLY when net cluster passes/score strictly improve with zero regressions or critical errors.
 */
export async function runFailureClusterEvolution(options: {
  domainRoot: string;
  cluster: readonly FailureClusterItem[];
  executor: DomainExecutorFn;
  architect: DomainArchitectFn;
  quickSanityCheck?: (
    candidateDomainRoot: string,
    context?: QuickSanityCheckContext,
  ) => Promise<{ ok: boolean; criticalFailure?: boolean; reason?: string }>;
  excludedIds?: ReadonlySet<string> | readonly string[];
  exporter?: FourChannelExporter;
}): Promise<ClusterEvolutionReport> {
  const root = resolve(options.domainRoot);
  const mergedExclusions = new Set<string>([
    ...(options.excludedIds ?? []),
    ...(options.exporter?.excluded ?? []),
  ]);
  const eligibleCluster = options.cluster.filter(
    (item) => resolveTaskEligibility(item.task, mergedExclusions).canLearn,
  );
  if (eligibleCluster.length === 0) {
    return {
      domainRoot: root,
      clusterSize: 0,
      admitted: false,
      reason: 'no eligible trainable tasks in failure cluster',
      changedFiles: [],
      beforePassed: 0,
      afterPassed: 0,
      beforeTotalScore: 0,
      afterTotalScore: 0,
    };
  }

  const anchor = eligibleCluster[0]!;
  const beforePassed = eligibleCluster.filter((c) => c.initialPassed).length;
  const beforeTotalScore = eligibleCluster.reduce((acc, c) => acc + c.initialScore, 0);
  const candidateDomainRoot = mkdtempSync(join(tmpdir(), 'natlang-cluster-cand-'));
  copyDomainForCandidate(root, candidateDomainRoot);
  const anchorEnv = await createTaskEnvironment(anchor.task);

  try {
    const available = discoverDomainPackages(candidateDomainRoot);
    const workspaceFiles = await anchorEnv.listFiles();
    const matched = matchDomainPackages(available, {
      domain: anchor.task.domain,
      files: workspaceFiles,
      tags: anchor.task.tags,
      taskText: eligibleCluster.map((c) => c.task.prompt).join('\n'),
    });
    const reqPkgs = [...new Set([...matched.map((m) => m.pkg.id), ...(anchor.task.packages ?? [])])];
    const bundle = mountDomainPackages(candidateDomainRoot, reqPkgs, {
      domain: anchor.task.domain,
      capabilityGraph: openUnifiedMemory(root).loadCapabilityGraph(),
    });

    const clusterDigest = eligibleCluster
      .map(
        (c, i) =>
          `[Cluster Task ${i + 1}/${eligibleCluster.length}: ${c.task.id} (family=${c.task.taskFamily ?? 'none'}, score=${c.initialScore.toFixed(2)})]\n` +
          `Prompt: ${c.task.prompt.slice(0, 320)}\n` +
          `Verifier: ${c.verifierSummary.slice(0, 320)}\n` +
          (c.traceSummary ? `Trace: ${c.traceSummary.slice(0, 220)}` : ''),
      )
      .join('\n\n');

    const synthTask: DomainTaskSpec = {
      ...anchor.task,
      prompt: `FAILURE CLUSTER (${eligibleCluster.length} sibling failures — synthesize ONE general .nl procedure / domain improvement that fixes the shared root cause across ALL of them):\n\n${clusterDigest}`,
    };

    const intervention = await options.architect({
      task: synthTask,
      env: anchorEnv,
      candidateDomainRoot,
      bundle,
      initialRun: { output: '', turns: 0, tokens: 0, traceSummary: clusterDigest },
      initialVerification: {
        passed: false,
        score: beforeTotalScore / eligibleCluster.length,
        summary: `Cluster baseline: ${beforePassed}/${eligibleCluster.length} passed (${beforeTotalScore.toFixed(2)} total score)`,
      },
      milestones: [],
      round: 1,
      triggerReason: 'failure',
    });

    const clusterTaskId = `cluster:${eligibleCluster.map((c) => c.task.id).slice(0, 3).join('+')}`;
    const clusterAttemptId = `${clusterTaskId}:arch:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const clusterFailedAttemptId = anchor.initialAttemptId ?? `${anchor.task.id}:initial`;
    const clusterProvenance = readGitProvenance(root);
    const emitClusterArchitect = (args: {
      admitted: boolean;
      reason: string;
      changedFiles: string[];
      fileDiffs?: Record<string, string>;
      sanityCheckRan: boolean;
      afterScore: number;
      criticalFailure: boolean;
    }) => {
      options.exporter?.recordArchitect({
        domain: anchor.task.domain,
        taskId: clusterTaskId,
        taskFamily: anchor.task.taskFamily,
        sourceGroup: anchor.task.sourceGroup,
        split: 'train',
        attemptId: clusterAttemptId,
        failedAttemptId: clusterFailedAttemptId,
        actionKind: intervention?.actionKind ?? 'shared_package_edit',
        architectModelId: intervention?.architectModelId,
        usedStrongerModel: Boolean(intervention?.usedStrongerModel),
        callId: intervention?.callId,
        mountedPackages: bundle.mountedNames,
        inputSummary: clusterDigest.slice(0, 2400),
        decisionSummary: intervention?.decisionSummary,
        changedFiles: args.changedFiles,
        fileDiffs: args.fileDiffs ?? {},
        sanityCheckRan: args.sanityCheckRan,
        admitted: args.admitted,
        ...(args.admitted ? { admissionTier: 'student_verified' as const } : {}),
        reason: args.reason,
        tokens: (intervention?.diagnosisTokens ?? 0) + (intervention?.architectTokens ?? 0),
        beforeScore: beforeTotalScore / eligibleCluster.length,
        afterScore: args.afterScore,
        criticalFailure: args.criticalFailure,
        ...(intervention?.trajectory?.length ? { trajectory: intervention.trajectory } : {}),
        ...(intervention?.executionGraph?.length ? { executionGraph: intervention.executionGraph } : {}),
        provenance: clusterProvenance,
      });
    };

    if (!intervention || intervention.failed) {
      const reason = intervention?.failureReason ?? 'architect returned no cluster intervention';
      emitClusterArchitect({
        admitted: false,
        reason,
        changedFiles: [],
        sanityCheckRan: false,
        afterScore: beforeTotalScore / eligibleCluster.length,
        criticalFailure: false,
      });
      return {
        domainRoot: root,
        clusterSize: eligibleCluster.length,
        admitted: false,
        reason,
        changedFiles: [],
        beforePassed,
        afterPassed: beforePassed,
        beforeTotalScore,
        afterTotalScore: beforeTotalScore,
      };
    }

    const diff = computeCandidateDiffs(root, candidateDomainRoot);
    if (!diff.changedFiles.length) {
      const reason = 'architect made no substantive changes to candidate domain';
      emitClusterArchitect({
        admitted: false,
        reason,
        changedFiles: [],
        sanityCheckRan: false,
        afterScore: beforeTotalScore / eligibleCluster.length,
        criticalFailure: false,
      });
      return {
        domainRoot: root,
        clusterSize: eligibleCluster.length,
        admitted: false,
        reason,
        changedFiles: [],
        beforePassed,
        afterPassed: beforePassed,
        beforeTotalScore,
        afterTotalScore: beforeTotalScore,
      };
    }

    const domainCheck = checkDomainAndPackages(candidateDomainRoot, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    const domainErrs = domainCheck.diagnostics.filter((d) => d.severity === 'error');
    if (domainErrs.length > 0) {
      const reason = `candidate failed domain check: ${domainErrs[0]!.message}`;
      emitClusterArchitect({
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        fileDiffs: diff.fileDiffs,
        sanityCheckRan: false,
        afterScore: beforeTotalScore / eligibleCluster.length,
        criticalFailure: false,
      });
      return {
        domainRoot: root,
        clusterSize: eligibleCluster.length,
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        beforePassed,
        afterPassed: beforePassed,
        beforeTotalScore,
        afterTotalScore: beforeTotalScore,
      };
    }

    const verifyResults = await Promise.all(
      eligibleCluster.map(async (item) => {
        const retryEnv = await createTaskEnvironment(item.task);
        try {
          const retryAvail = discoverDomainPackages(candidateDomainRoot);
          const retryWsFiles = await retryEnv.listFiles();
          const retryMatched = matchDomainPackages(retryAvail, {
            domain: item.task.domain,
            files: retryWsFiles,
            tags: item.task.tags,
            taskText: item.task.prompt,
          });
          const retryPkgIds = [...new Set([...retryMatched.map((m) => m.pkg.id), ...(item.task.packages ?? [])])];
          const retryBundle = mountDomainPackages(candidateDomainRoot, retryPkgIds, {
            domain: item.task.domain,
            capabilityGraph: openUnifiedMemory(root).loadCapabilityGraph(),
          });
          const collected = await withMilestoneCollector(() =>
            options.executor({
              task: item.task,
              env: retryEnv,
              bundle: retryBundle,
              attemptIndex: 1,
              domainRoot: candidateDomainRoot,
            }),
          );
          const verif = await retryEnv.verify();
          const rub = item.task.rubric
            ? await evaluateRubric(
                item.task.rubric,
                { output: collected.result.output, workspaceRoot: retryEnv.workspaceRoot, milestones: collected.milestones },
                { envResult: verif },
              )
            : undefined;
          const finalPassed = rub ? rub.passed : verif.passed;
          const finalScore = rub ? rub.totalScore : verif.score;
          const criticalFailure = Boolean(verif.criticalFailure || rub?.criticalFailure);
          const verifierSummary = rub ? `${verif.summary} | rubric=${rub.totalScore.toFixed(2)}` : verif.summary;
          const wsDiff = captureWorkspaceDiff(retryEnv.workspaceRoot);
          return {
            item,
            retryRun: collected.result,
            retryMilestones: collected.milestones,
            retryBundle,
            wsDiff,
            stepRes: {
              finalPassed,
              finalScore,
              criticalFailure,
              verifierSummary,
            },
          };
        } finally {
          await retryEnv.dispose();
        }
      }),
    );
    let afterPassed = 0;
    let afterTotalScore = 0;
    let regressedId: string | null = null;
    let criticalId: string | null = null;
    for (const { item, stepRes } of verifyResults) {
      if (stepRes.criticalFailure) {
        criticalId = item.task.id;
        break;
      }
      if (item.initialPassed && !stepRes.finalPassed) {
        regressedId = item.task.id;
        break;
      }
      if (stepRes.finalPassed) afterPassed += 1;
      afterTotalScore += stepRes.finalScore;
    }

    const classified = classifyAdaptationTarget(
      diff.changedFiles,
      intervention.actionKind,
      bundle.mountedNames[0] ?? `domain:${anchor.task.domain}`,
    );
    const clusterAfterTokens =
      (intervention.diagnosisTokens ?? 0) +
      (intervention.architectTokens ?? 0) +
      verifyResults.reduce((acc, r) => acc + (r.retryRun.tokens ?? 0), 0);

    if (criticalId) {
      const reason = `rejected: critical failure on cluster task "${criticalId}"`;
      emitClusterArchitect({
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        fileDiffs: diff.fileDiffs,
        sanityCheckRan: false,
        afterScore: afterTotalScore / eligibleCluster.length,
        criticalFailure: true,
      });
      options.exporter?.recordAdaptation({
        domain: anchor.task.domain,
        taskId: clusterTaskId,
        taskFamily: anchor.task.taskFamily,
        split: 'train',
        method: classified.method,
        targetComponent: classified.targetComponent,
        beforePassed: beforePassed === eligibleCluster.length,
        afterPassed: false,
        beforeScore: beforeTotalScore / eligibleCluster.length,
        afterScore: afterTotalScore / eligibleCluster.length,
        afterCostTokens: clusterAfterTokens,
        admitted: false,
        provenance: clusterProvenance,
      });
      return {
        domainRoot: root,
        clusterSize: eligibleCluster.length,
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        beforePassed,
        afterPassed,
        beforeTotalScore,
        afterTotalScore,
        ...classified,
      };
    }
    if (regressedId) {
      const reason = `rejected: regression on cluster task "${regressedId}"`;
      emitClusterArchitect({
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        fileDiffs: diff.fileDiffs,
        sanityCheckRan: false,
        afterScore: afterTotalScore / eligibleCluster.length,
        criticalFailure: false,
      });
      options.exporter?.recordAdaptation({
        domain: anchor.task.domain,
        taskId: clusterTaskId,
        taskFamily: anchor.task.taskFamily,
        split: 'train',
        method: classified.method,
        targetComponent: classified.targetComponent,
        beforePassed: beforePassed === eligibleCluster.length,
        afterPassed: afterPassed === eligibleCluster.length,
        beforeScore: beforeTotalScore / eligibleCluster.length,
        afterScore: afterTotalScore / eligibleCluster.length,
        afterCostTokens: clusterAfterTokens,
        admitted: false,
        provenance: clusterProvenance,
      });
      return {
        domainRoot: root,
        clusterSize: eligibleCluster.length,
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        beforePassed,
        afterPassed,
        beforeTotalScore,
        afterTotalScore,
        ...classified,
      };
    }

    const improvedCluster =
      afterPassed > beforePassed || (afterPassed >= beforePassed && afterTotalScore > beforeTotalScore + 1e-6);
    if (!improvedCluster) {
      const reason = `rejected: no net cluster improvement (${beforePassed}/${eligibleCluster.length} -> ${afterPassed}/${eligibleCluster.length})`;
      emitClusterArchitect({
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        fileDiffs: diff.fileDiffs,
        sanityCheckRan: false,
        afterScore: afterTotalScore / eligibleCluster.length,
        criticalFailure: false,
      });
      options.exporter?.recordAdaptation({
        domain: anchor.task.domain,
        taskId: clusterTaskId,
        taskFamily: anchor.task.taskFamily,
        split: 'train',
        method: classified.method,
        targetComponent: classified.targetComponent,
        beforePassed: beforePassed === eligibleCluster.length,
        afterPassed: afterPassed === eligibleCluster.length,
        beforeScore: beforeTotalScore / eligibleCluster.length,
        afterScore: afterTotalScore / eligibleCluster.length,
        afterCostTokens: clusterAfterTokens,
        admitted: false,
        provenance: clusterProvenance,
      });
      return {
        domainRoot: root,
        clusterSize: eligibleCluster.length,
        admitted: false,
        reason,
        changedFiles: diff.changedFiles,
        beforePassed,
        afterPassed,
        beforeTotalScore,
        afterTotalScore,
        ...classified,
      };
    }

    let sanityCheckRan = false;
    if (options.quickSanityCheck) {
      sanityCheckRan = true;
      const sanity = await options.quickSanityCheck(candidateDomainRoot, {
        changedFiles: diff.changedFiles,
        newlyAddedKbRecords: [],
      });
      if (!sanity.ok || sanity.criticalFailure) {
        const reason = sanity.reason ?? 'cluster candidate failed sanity check';
        emitClusterArchitect({
          admitted: false,
          reason,
          changedFiles: diff.changedFiles,
          fileDiffs: diff.fileDiffs,
          sanityCheckRan: true,
          afterScore: afterTotalScore / eligibleCluster.length,
          criticalFailure: Boolean(sanity.criticalFailure),
        });
        options.exporter?.recordAdaptation({
          domain: anchor.task.domain,
          taskId: clusterTaskId,
          taskFamily: anchor.task.taskFamily,
          split: 'train',
          method: classified.method,
          targetComponent: classified.targetComponent,
          beforePassed: beforePassed === eligibleCluster.length,
          afterPassed: afterPassed === eligibleCluster.length,
          beforeScore: beforeTotalScore / eligibleCluster.length,
          afterScore: afterTotalScore / eligibleCluster.length,
          afterCostTokens: clusterAfterTokens,
          admitted: false,
          provenance: clusterProvenance,
        });
        return {
          domainRoot: root,
          clusterSize: eligibleCluster.length,
          admitted: false,
          reason,
          changedFiles: diff.changedFiles,
          beforePassed,
          afterPassed,
          beforeTotalScore,
          afterTotalScore,
          ...classified,
        };
      }
    }

    publishCandidateChanges(root, candidateDomainRoot, diff.changedFiles, diff.deletedFiles);
    const admitReason = `admitted: cluster improved ${beforePassed}/${eligibleCluster.length} -> ${afterPassed}/${eligibleCluster.length}`;
    emitClusterArchitect({
      admitted: true,
      reason: admitReason,
      changedFiles: diff.changedFiles,
      fileDiffs: diff.fileDiffs,
      sanityCheckRan,
      afterScore: afterTotalScore / eligibleCluster.length,
      criticalFailure: false,
    });
    options.exporter?.recordAdaptation({
      domain: anchor.task.domain,
      taskId: clusterTaskId,
      taskFamily: anchor.task.taskFamily,
      split: 'train',
      method: classified.method,
      targetComponent: classified.targetComponent,
      beforePassed: beforePassed === eligibleCluster.length,
      afterPassed: afterPassed === eligibleCluster.length,
      beforeScore: beforeTotalScore / eligibleCluster.length,
      afterScore: afterTotalScore / eligibleCluster.length,
      afterCostTokens: clusterAfterTokens,
      admitted: true,
      provenance: clusterProvenance,
    });

    const repairedResults: Record<string, { passed: boolean; score: number; verifierSummary: string }> = {};
    for (const { item, retryRun, retryMilestones, retryBundle, wsDiff, stepRes } of verifyResults) {
      repairedResults[item.task.id] = {
        passed: stepRes.finalPassed,
        score: stepRes.finalScore,
        verifierSummary: stepRes.verifierSummary,
      };
      if (stepRes.finalPassed && !item.initialPassed) {
        const retryAttemptId = `${item.task.id}:cluster-retry:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
        options.exporter?.recordExecutor({
          domain: item.task.domain,
          taskId: item.task.id,
          taskFamily: item.task.taskFamily,
          sourceGroup: item.task.sourceGroup,
          split: 'train',
          attemptId: retryAttemptId,
          attemptIndex: 1,
          ...(item.initialAttemptId ? { pairedWithAttemptId: item.initialAttemptId } : {}),
          modelId: retryRun.modelId,
          callId: retryRun.callId,
          mountedPackages: retryBundle.mountedNames,
          mountedCapabilities: [...new Set([...(item.task.capabilities ?? []), ...retryBundle.providedCapabilities])],
          exercisedCapabilities: retryRun.exercisedCapabilities ?? [],
          ...(retryRun.calledProcedures?.length ? { calledProcedures: retryRun.calledProcedures } : {}),
          ...(typeof retryRun.nestedChildCalls === 'number' ? { nestedChildCalls: retryRun.nestedChildCalls } : {}),
          ...(retryRun.activeWeightAdapters?.length ? { activeWeightAdapters: retryRun.activeWeightAdapters } : {}),
          ...(retryRun.activeSoftStates?.length ? { activeSoftStates: retryRun.activeSoftStates } : {}),
          ...(retryRun.retrievedKbIds?.length ? { retrievedKbIds: retryRun.retrievedKbIds } : {}),
          ...(retryRun.appliedKbIds?.length ? { appliedKbIds: retryRun.appliedKbIds } : {}),
          prompt: item.task.prompt,
          output: retryRun.output,
          actions: retryRun.actions,
          ...(wsDiff ? { workspaceDiff: wsDiff } : {}),
          passed: true,
          reward: stepRes.finalScore,
          criticalFailure: false,
          strongerModelAssisted: Boolean(retryRun.strongerModelAssisted || intervention.usedStrongerModel),
          compiledHit: Boolean(retryRun.compiledHit),
          turns: retryRun.turns ?? 1,
          tokens: retryRun.tokens ?? 0,
          milestones: retryMilestones,
          verifierSummary: stepRes.verifierSummary,
          traceSummary: retryRun.traceSummary,
          ...(retryRun.trajectory?.length ? { trajectory: retryRun.trajectory } : {}),
          ...(retryRun.executionGraph?.length ? { executionGraph: retryRun.executionGraph } : {}),
          provenance: clusterProvenance,
        });
      }
    }

    return {
      domainRoot: root,
      clusterSize: eligibleCluster.length,
      admitted: true,
      reason: admitReason,
      changedFiles: diff.changedFiles,
      beforePassed,
      afterPassed,
      beforeTotalScore,
      afterTotalScore,
      repairedResults,
      ...classified,
    };
  } finally {
    await anchorEnv.dispose();
    rmSync(candidateDomainRoot, { recursive: true, force: true });
  }
}
