/**
 * NatLang-Native Adversarial Spec-Critic & Lightweight Test-Time Consensus Verification.
 *
 * Architecture (policy is natural language; mechanism is crisp):
 * - Policy: `AUDIT_SPEC_CONTRACT_NL_SOURCE` (`auditSpecContract`) and
 *   `RESOLVE_BORDERLINE_CONSENSUS_NL_SOURCE` (`resolveBorderlineLabel`) are typed natural-language
 *   functions executed in a fresh, strictly read-only runtime with zero author trajectory
 *   contamination (no confirmation bias, no sandbox write tools).
 * - Mechanism: Crisp TypeScript collects bounded task/starter/diff/answer snapshots, enforces
 *   strict character budgets, formats actionable repair feedback, ranks parallel `N=2` candidates
 *   with `selectBestCandidateWithCritic`, and resolves flipped classification/counting items via
 *   `reconcileBorderlineConsensus`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { HARDENED_GIT_FLAGS, sanitizeGitConfigForHost, type ResettableEnvironment } from '../environments/index.js';
import { createNatlangRuntime } from '../platform/node.js';
import { defineNatlang } from '../runtime/callable.js';
import type { InvocationTrace, ModelDriver, NatlangRuntime } from '../runtime/runtime.js';

export type SpecViolation = {
  kind: string;
  detail: string;
  fixHint: string;
};

export type SpecCriticVerdict = {
  passed: boolean;
  violations: SpecViolation[];
  summary: string;
};

export type CollectedCandidateArtifacts = {
  taskSpec: string;
  starterContext: string;
  candidateArtifacts: string;
  inspectedFiles: string[];
  hasArtifacts: boolean;
};

export type SpecCriticOptions = {
  /** Maximum characters allocated to the task specification snapshot (default 8000). */
  maxSpecChars?: number;
  /** Maximum characters allocated to starter files, schemas, and test signatures (default 6000). */
  maxStarterChars?: number;
  /** Maximum characters allocated to candidate diffs, modified files, SQL, and answers (default 10000). */
  maxArtifactChars?: number;
  /** Maximum turns permitted for the read-only critic call (default 3). */
  maxTurns?: number;
  /** Maximum completion tokens per critic turn (default 1024). */
  maxTokens?: number;
  /** Optional AbortSignal for the critic call. */
  signal?: AbortSignal;
  /** Optional timeout in milliseconds when `signal` is not provided (default 30000). */
  timeoutMs?: number;
  /** Optional trace sink receiving the isolated critic invocation trace. */
  onTrace?: (trace: InvocationTrace) => void;
};

export type SpecCriticRunResult = {
  verdict: SpecCriticVerdict;
  artifacts: CollectedCandidateArtifacts;
  tokens: number;
  turns: number;
  skipped?: boolean;
  error?: string;
};

export type CollectCandidateArtifactsInput = {
  taskPrompt?: string;
  env?: ResettableEnvironment;
  workspaceRoot?: string;
  candidateOutput?: unknown;
  editedFiles?: readonly string[];
  workspaceDiff?: string;
  /** Optional recorded executor actions (shell test/build exit codes & tails shown to the read-only critic). */
  actions?: readonly unknown[];
  /** Optional latest crisp post-write auto-check diagnostics keyed by workspace-relative file path. */
  autoChecks?: Readonly<Record<string, string>>;
  maxSpecChars?: number;
  maxStarterChars?: number;
  maxArtifactChars?: number;
};

export type RunAdversarialSpecCriticInput = CollectCandidateArtifactsInput & {
  /** Model driver or parent runtime (only its underlying driver is used in a fresh read-only runtime). */
  driver?: ModelDriver;
  runtime?: NatlangRuntime;
  /** Pre-collected artifact snapshot (skips re-collecting from workspace when provided). */
  artifacts?: CollectedCandidateArtifacts;
  options?: SpecCriticOptions;
};

export type CandidateForSelection<T = unknown> = {
  id: string;
  /** Optional non-oracle objective verification signal (e.g. local lint/build/schema/self-check). */
  objectivePassed?: boolean;
  /** Optional continuous objective score (higher is better). */
  objectiveScore?: number;
  /** Optional precomputed critic verdict (skips running the critic for this candidate when supplied). */
  verdict?: SpecCriticVerdict;
  /** Optional pre-collected artifact snapshot. */
  artifacts?: CollectedCandidateArtifacts;
  taskPrompt?: string;
  env?: ResettableEnvironment;
  workspaceRoot?: string;
  candidateOutput?: unknown;
  editedFiles?: readonly string[];
  workspaceDiff?: string;
  actions?: readonly unknown[];
  autoChecks?: Readonly<Record<string, string>>;
  payload?: T;
};

export type CandidateSelectionEvaluation<T = unknown> = {
  candidate: CandidateForSelection<T>;
  verdict: SpecCriticVerdict;
  artifacts?: CollectedCandidateArtifacts;
  objectivePassed: boolean | null;
  objectiveScore: number;
  tokens: number;
  turns: number;
};

export type PairwiseJudgeResult = {
  winner: 'A' | 'B';
  rationale: string;
  swapped?: boolean;
  tokens: number;
  turns: number;
  skipped?: boolean;
  error?: string;
};

export type CandidateActionSignals = {
  objectivePassed: boolean | undefined;
  objectiveScore: number;
  hasFailingTestOrBuild: boolean;
  ranTestOrBuild: boolean;
  ranRealTestSuite: boolean;
  passedRealTestSuite: boolean;
  evalErrorCount: number;
  wroteFiles: boolean;
};

export type CandidateSelectionResult<T = unknown> = {
  selected: CandidateForSelection<T>;
  selectedIndex: number;
  evaluations: CandidateSelectionEvaluation<T>[];
  totalCriticTokens: number;
  totalCriticTurns: number;
  reason: string;
};

export type ConsensusItemInput<L extends string = string> = {
  id: string;
  /** Source text/item payload inspected by the tie-breaker only when `pass1 !== pass2`. */
  content: string;
  pass1: L;
  pass2: L;
};

export type ConsensusResolvedItem<L extends string = string> = {
  id: string;
  label: L;
  agreed: boolean;
  pass1: L;
  pass2: L;
  tieBreakerLabel?: L;
  rationale?: string;
};

export type BorderlineConsensusOptions<L extends string = string> = {
  taskSpec: string;
  allowedLabels?: readonly L[];
  driver?: ModelDriver;
  runtime?: NatlangRuntime;
  /** Optional custom tie-breaker override (useful for deterministic/crisp hybrid callers or tests). */
  tieBreaker?: (
    item: ConsensusItemInput<L>,
    allowedLabels: readonly L[],
  ) => Promise<{ label: L; rationale?: string; tokens?: number; turns?: number }> | { label: L; rationale?: string; tokens?: number; turns?: number };
  /** Maximum concurrent tie-breaker calls (default 4). */
  concurrency?: number;
  /** Maximum content characters passed per borderline item (default 4000). */
  maxItemChars?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  onTrace?: (trace: InvocationTrace) => void;
};

export type BorderlineConsensusResult<L extends string = string> = {
  items: ConsensusResolvedItem<L>[];
  counts: Record<string, number>;
  agreedCount: number;
  flippedCount: number;
  tieBreakerTokens: number;
  tieBreakerTurns: number;
};

/**
 * Typed NatLang adversarial spec-critic policy.
 * Always runs in a fresh, read-only context with zero author trajectory history.
 */
export const AUDIT_SPEC_CONTRACT_NL_SOURCE = `---
description: Independently audit candidate code, SQL, or structured answers against the exact task specification and starter contract in a fresh read-only context.
args:
  taskSpec: string
  starterContext: string
  candidateArtifacts: string
returns: { passed: boolean; violations: { kind: string; detail: string; fixHint: string }[]; summary: string }
---
You are an independent adversarial specification critic auditing a candidate solution from scratch with zero prior context.

Verify \`candidateArtifacts\` strictly against every explicit requirement in \`taskSpec\` and \`starterContext\`:
1. **Public API & Type Contract (\`api_contract\`):** Check exact public/exported symbol names and casing (including C++ Exercism \`snake_case\` namespaces/functions specified in instructions), parameter lists, \`const\` and type qualifiers, numeric zero canonicalization, and exact return container/element types (e.g. Python \`list[tuple]\` vs \`list[list]\`, exact dict keys) required by the spec and starter code.
2. **External & Mocked Call Contract (\`external_call\`):** Check exact external/library/mocked calls, required flags, headers, keyword arguments, filesystem predicates, and exception types required by the spec or test harness.
3. **SQL & Data Schema Contract (\`sql_schema\`):** For SQL queries or tabular outputs, check exact output column names, exact column count and column order, SQLite floating-point division (\`CAST(... AS REAL)\` or \`1.0\` instead of truncated integer division), \`DISTINCT\` and key uniqueness requirements, filter predicates, and join completeness against the schema and question.
4. **Structured Output, Boundaries & Spans (\`output_format\`):** Check exact output file paths, output serialization format, empty/boundary input handling, and exact span/evidence carve-outs for document verification or extraction tasks.
5. **Diagnostics & Verification Evidence (\`verification_evidence\`):** Inspect any post-write auto-check diagnostics and shell test/build action results in \`candidateArtifacts\` for syntax errors, SQLite dry-run errors/traps, or invalid JSON/span citations.

Report only concrete, verifiable contract violations grounded in \`taskSpec\`, \`starterContext\`, and \`candidateArtifacts\`.
For each violation, populate \`kind\`, a precise \`detail\` stating the exact requirement and observed mismatch, and a direct actionable \`fixHint\`.
Return \`{ passed: true, violations: [], summary }\` only when all verifiable contract requirements match; otherwise return \`{ passed: false, violations, summary }\`.
`;

/**
 * Typed NatLang tie-breaker policy for borderline classification/counting items whose labels
 * differed between two independent passes.
 */
export const RESOLVE_BORDERLINE_CONSENSUS_NL_SOURCE = `---
description: Adjudicate a borderline item whose label differed between two independent classification passes and select the single exact label supported by the specification.
args:
  taskSpec: string
  allowedLabels: string[]
  itemContent: string
  pass1Label: string
  pass2Label: string
returns: { label: string; rationale: string }
---
Two independent passes assigned different labels (\`pass1Label\` and \`pass2Label\`) to \`itemContent\`.

1. Read \`taskSpec\` carefully and compare \`itemContent\` strictly against the exact label criteria and any boundary/carve-out rules.
2. Decide which single label from \`allowedLabels\` is strictly supported by the evidence in \`itemContent\`.
3. Return \`{ label, rationale }\` where \`label\` is an exact member of \`allowedLabels\` and \`rationale\` is one concise sentence citing the deciding evidence.
`;

/**
 * Typed NatLang pairwise candidate adjudicator policy.
 * Runs in a fresh read-only context when two candidates tie on objective signals and spec-critic violations.
 */
export const COMPARE_CANDIDATES_NL_SOURCE = `---
description: Independently compare two tied candidate solutions (A vs B) against the exact task specification and starter contract in a fresh read-only context and choose the stronger solution.
args:
  taskSpec: string
  starterContext: string
  candidateA: string
  candidateB: string
returns: { winner: "A" | "B"; rationale: string }
---
You are an independent read-only pairwise judge comparing two candidate solutions (\`candidateA\` and \`candidateB\`) against \`taskSpec\` and \`starterContext\`.

1. Check both candidates strictly against every explicit requirement, edge case, API/type signature, SQL schema/column contract, file path, and observed shell test/build evidence.
2. Prefer the candidate with stronger verification evidence, cleaner contract fidelity, fewer defects/omissions, and more complete edge-case handling.
3. Return \`{ winner: "A" | "B", rationale }\` where \`rationale\` is one concise sentence naming the concrete deciding difference.
`;

export const auditSpecContract = defineNatlang(AUDIT_SPEC_CONTRACT_NL_SOURCE, {
  name: 'auditSpecContract',
}) as (
  taskSpec: string,
  starterContext: string,
  candidateArtifacts: string,
) => Promise<SpecCriticVerdict>;

export const resolveBorderlineLabel = defineNatlang(RESOLVE_BORDERLINE_CONSENSUS_NL_SOURCE, {
  name: 'resolveBorderlineLabel',
}) as (
  taskSpec: string,
  allowedLabels: string[],
  itemContent: string,
  pass1Label: string,
  pass2Label: string,
) => Promise<{ label: string; rationale: string }>;

export const compareCandidates = defineNatlang(COMPARE_CANDIDATES_NL_SOURCE, {
  name: 'compareCandidates',
}) as (
  taskSpec: string,
  starterContext: string,
  candidateA: string,
  candidateB: string,
) => Promise<{ winner: 'A' | 'B'; rationale: string }>;

const DEFAULT_MAX_SPEC_CHARS = 8_000;
const DEFAULT_MAX_STARTER_CHARS = 6_000;
const DEFAULT_MAX_ARTIFACT_CHARS = 10_000;
const DEFAULT_CRITIC_TIMEOUT_MS = 30_000;
const MAX_SINGLE_FILE_BYTES = 128 * 1024;
const MAX_WALK_FILES = 400;

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  '.venv-neuralese',
  '.natlang',
  'dist',
  'build',
  'target',
  '.pytest_cache',
  '.mypy_cache',
]);

const BINARY_EXTENSIONS = new Set([
  '.sqlite',
  '.sqlite3',
  '.db',
  '.bin',
  '.exe',
  '.so',
  '.dylib',
  '.dll',
  '.o',
  '.a',
  '.pyc',
  '.pyo',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.pdf',
  '.zip',
  '.gz',
  '.tar',
  '.tgz',
  '.xz',
  '.bz2',
  '.whl',
  '.gguf',
  '.safetensors',
  '.pt',
  '.parquet',
  '.wasm',
]);

const SPEC_FILENAMES = new Set([
  'prompt.md',
  'instructions.md',
  'question.md',
  'task.md',
  'spec.md',
  'problem.md',
  'readme.md',
]);

const ANSWER_FILENAMES = new Set([
  'answer.sql',
  'solution.sql',
  'query.sql',
  'answer.txt',
  'answer.json',
  'audit.json',
  'verdicts.json',
  'output.json',
  'output.txt',
  'result.json',
  'result.txt',
  'submission.json',
  'submission.txt',
  'prediction.json',
  'predictions.json',
  'patch.diff',
  'solution.py',
  'solution.ts',
  'solution.js',
  'solution.rs',
  'solution.go',
  'solution.cpp',
  'solution.c',
  'solution.java',
]);

const STARTER_MANIFEST_NAMES = new Set([
  'schema.sql',
  'schema.json',
  'tables.json',
  'database.md',
  'package.json',
  'pyproject.toml',
  'cargo.toml',
  'cmakelists.txt',
  'go.mod',
]);

/** Resolve whether the opt-in adversarial spec-critic is enabled (`false` by default). */
export function resolveSpecCriticEnabled(
  explicit?: boolean,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (typeof explicit === 'boolean') return explicit;
  const raw = env.NATLANG_SPEC_CRITIC?.trim().toLowerCase();
  if (!raw) return false;
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function truncateBounded(text: string, maxChars: number): string {
  if (maxChars <= 0) return '';
  if (text.length <= maxChars) return text;
  const suffix = `\n... [truncated ${text.length - maxChars} chars]`;
  const keep = Math.max(0, maxChars - suffix.length);
  return `${text.slice(0, keep)}${suffix}`;
}

function isBinaryPath(relPath: string): boolean {
  return BINARY_EXTENSIONS.has(extname(relPath).toLowerCase());
}

function isSpecFile(relPath: string): boolean {
  const depth = relPath.split('/').length;
  if (depth > 2) return false;
  return SPEC_FILENAMES.has(basename(relPath).toLowerCase());
}

function isAnswerFile(relPath: string): boolean {
  const base = basename(relPath).toLowerCase();
  return ANSWER_FILENAMES.has(base) || /^answer\.[a-z0-9]+$/.test(base);
}

function isStarterContextFile(relPath: string): boolean {
  const base = basename(relPath).toLowerCase();
  if (isAnswerFile(relPath)) return false;
  if (STARTER_MANIFEST_NAMES.has(base)) return true;
  if (base.endsWith('.ddl') || base.endsWith('.d.ts') || base.endsWith('.h') || base.endsWith('.hpp')) return true;
  if (base.endsWith('.sql') && !isAnswerFile(relPath)) return true;
  if (
    /^test_.*\.py$/.test(base)
    || /_test\.(py|go|rs|ts|js)$/.test(base)
    || /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/.test(base)
  ) {
    return true;
  }
  return false;
}

function listWorkspaceFilesSync(rootDir: string, maxFiles = MAX_WALK_FILES): string[] {
  const root = resolve(rootDir);
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    if (out.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= maxFiles) return;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        out.push(relative(root, full).split(sep).join('/'));
      }
    }
  };
  walk(root);
  return out.sort();
}

const CONTAINER_WORKDIR_PREFIX_RE = /^\/(?:app|workspace|work|repo|src\/app)\//;

/** Normalize a workspace-relative or container-prefixed path (e.g. `/app/solution.py` -> `solution.py`). */
export function normalizeWorkspaceRelPath(rawPath: string, workspaceRoot?: string): string {
  let clean = String(rawPath ?? '').trim().replace(/\\/g, '/');
  if (!clean) return '';
  if (workspaceRoot) {
    const normRoot = resolve(workspaceRoot).replace(/\\/g, '/').replace(/\/+$/, '');
    if (clean === normRoot) return '';
    if (clean.startsWith(`${normRoot}/`)) {
      clean = clean.slice(normRoot.length + 1);
    }
  }
  clean = clean.replace(CONTAINER_WORKDIR_PREFIX_RE, '');
  clean = clean.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
  return clean;
}

function safeReadWorkspaceFileSync(rootDir: string, relPath: string): string | null {
  const normRel = normalizeWorkspaceRelPath(relPath, rootDir);
  if (!normRel || isBinaryPath(normRel)) return null;
  const root = resolve(rootDir);
  const abs = resolve(root, normRel);
  const rel = relative(root, abs);
  if (!rel || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\')) return null;
  try {
    const st = statSync(abs);
    if (!st.isFile() || st.size > MAX_SINGLE_FILE_BYTES) return null;
    const raw = readFileSync(abs, 'utf8');
    if (raw.includes('\u0000')) return null;
    return raw;
  } catch {
    return null;
  }
}

function runGitSafe(workspaceRoot: string, args: string[], timeoutMs = 5_000): string | null {
  try {
    if (!sanitizeGitConfigForHost(workspaceRoot)) return null;
    const out = execFileSync('git', [...HARDENED_GIT_FLAGS, ...args], {
      cwd: workspaceRoot,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
      },
    }).toString('utf8');
    return out;
  } catch {
    return null;
  }
}

function parseGitChangedFiles(workspaceRoot: string): { modified: string[]; untracked: string[] } {
  const status = runGitSafe(workspaceRoot, ['status', '--porcelain']);
  if (!status) return { modified: [], untracked: [] };
  const modified: string[] = [];
  const untracked: string[] = [];
  for (const rawLine of status.split(/\r?\n/)) {
    if (rawLine.length < 4) continue;
    const code = rawLine.slice(0, 2);
    const pathPart = rawLine.slice(3).trim();
    if (!pathPart) continue;
    const finalPath = pathPart.includes(' -> ') ? pathPart.split(' -> ').pop()!.trim() : pathPart;
    const clean = finalPath.replace(/^"(.*)"$/, '$1');
    if (code === '??') untracked.push(clean);
    else modified.push(clean);
  }
  return { modified, untracked };
}

function formatCandidateOutputValue(candidateOutput: unknown): string {
  if (candidateOutput === undefined || candidateOutput === null) return '';
  if (typeof candidateOutput === 'string') return candidateOutput.trim();
  try {
    return JSON.stringify(candidateOutput, null, 2);
  } catch {
    return String(candidateOutput);
  }
}

function appendSection(sections: string[], remaining: { chars: number }, header: string, body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed || remaining.chars <= header.length + 16) return false;
  const prefix = `${header}\n`;
  const avail = remaining.chars - prefix.length - 2;
  const bounded = truncateBounded(trimmed, avail);
  if (!bounded) return false;
  sections.push(`${prefix}${bounded}`);
  remaining.chars -= prefix.length + bounded.length + 2;
  return true;
}

const TEST_OR_BUILD_CMD_RE =
  /\b(?:pytest|py\.test|unittest|nosetests|npm\s+(?:run\s+)?(?:test|build|check|typecheck)|pnpm\s+(?:run\s+)?(?:test|build|check)|yarn\s+(?:test|build|check)|vitest|jest|mocha|node\s+--test|cargo\s+(?:test|check|build)|go\s+(?:test|build|vet)|ctest|cmake|make\b|ninja\b|tsc\b|g\+\+|gcc\b|clang(?:\+\+)?\b|javac\b|mvn\s+test|gradle\s+test|sqlite3\b|python3?\s+[^\n]*(?:test|verify|check)|bash\s+[^\n]*(?:test|verify|check))\b/i;

const REAL_TEST_SUITE_CMD_RE =
  /\b(?:pytest|py\.test|python3?\s+-m\s+(?:pytest|unittest)|nosetests|npm\s+(?:run\s+)?test\b|pnpm\s+(?:run\s+)?test\b|yarn\s+test\b|vitest|jest|mocha|node\s+--test|cargo\s+test\b|go\s+test\b|ctest\b|make\s+(?:test|check)\b|ninja\s+test\b|mvn\s+test\b|gradle\s+test\b|(?:python3?|bash|sh)\s+[^\n]*(?:test_[A-Za-z0-9_.-]+|[A-Za-z0-9_.-]+_test\.(?:py|sh))|\.\/(?:run_tests?|test[A-Za-z0-9_.-]*))\b/i;

type NormalizedActionRecord = {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
};

function normalizeActionRecords(actions?: readonly unknown[]): NormalizedActionRecord[] {
  if (!Array.isArray(actions)) return [];
  const out: NormalizedActionRecord[] = [];
  for (const raw of actions) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as { tool?: unknown; args?: unknown; ok?: unknown };
    if (typeof rec.tool !== 'string') continue;
    const args = rec.args && typeof rec.args === 'object' && !Array.isArray(rec.args)
      ? (rec.args as Record<string, unknown>)
      : {};
    out.push({ tool: rec.tool, args, ok: Boolean(rec.ok) });
  }
  return out;
}

/**
 * Summarize recent shell test/build actions (exit codes and output tails) so the read-only
 * spec-critic can verify whether the candidate's own tests actually ran and passed.
 */
export function summarizeShellVerificationActions(actions?: readonly unknown[], maxEntries = 8): string {
  const normalized = normalizeActionRecords(actions);
  const shellActions = normalized.filter((a) => a.tool === 'env.exec' || a.tool === 'bash');
  if (!shellActions.length) return '';

  const testOrFail = shellActions.filter((a) => {
    const cmd = String(a.args.command ?? '');
    return !a.ok || TEST_OR_BUILD_CMD_RE.test(cmd);
  });
  const selected = (testOrFail.length ? testOrFail : shellActions).slice(-Math.max(1, maxEntries));
  const lines: string[] = [];
  for (const act of selected) {
    const cmd = String(act.args.command ?? '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const exitCode = typeof act.args.exitCode === 'number' ? act.args.exitCode : (act.ok ? 0 : 1);
    const status = act.ok ? 'PASS' : (act.args.timedOut ? 'TIMEOUT' : 'FAIL');
    const stdoutTail = typeof act.args.stdoutTail === 'string'
      ? act.args.stdoutTail.replace(/\s+/g, ' ').trim().slice(-180)
      : (typeof act.args.stdout === 'string' ? act.args.stdout.replace(/\s+/g, ' ').trim().slice(-180) : '');
    const stderrTail = typeof act.args.stderr === 'string'
      ? act.args.stderr.replace(/\s+/g, ' ').trim().slice(-180)
      : '';
    const detailParts = [
      stdoutTail ? `stdout: ${stdoutTail}` : '',
      stderrTail ? `stderr: ${stderrTail}` : '',
    ].filter(Boolean);
    lines.push(`- [${status} exit=${exitCode}] ${cmd}${detailParts.length ? ` | ${detailParts.join(' ; ')}` : ''}`);
  }
  return lines.join('\n');
}

/**
 * Derive non-oracle objective signals from a candidate's recorded actions:
 * latest build/test exit status, helper/file activity, and eval error count.
 */
export function evaluateCandidateActionSignals(
  actions?: readonly unknown[],
  failureMode?: string,
): CandidateActionSignals {
  const normalized = normalizeActionRecords(actions);
  const shellActions = normalized.filter((a) => a.tool === 'env.exec' || a.tool === 'bash');
  const testOrBuildActions = shellActions.filter((a) => TEST_OR_BUILD_CMD_RE.test(String(a.args.command ?? '')));
  const ranTestOrBuild = testOrBuildActions.length > 0;
  // Distinguish real project test suites from ad-hoc one-liners (`python3 -c ...`, `sqlite3 ...`).
  const realTestSuiteActions = shellActions.filter((a) => {
    const cmd = String(a.args.command ?? '');
    if (/\bpython3?\s+-c\b/i.test(cmd)) return false;
    return REAL_TEST_SUITE_CMD_RE.test(cmd);
  });
  const ranRealTestSuite = realTestSuiteActions.length > 0;
  const lastRealTestSuite = ranRealTestSuite ? realTestSuiteActions[realTestSuiteActions.length - 1] : undefined;
  const passedRealTestSuite = Boolean(lastRealTestSuite && lastRealTestSuite.ok);
  // Track the most recent run of test/build commands: if the agent fixed an earlier test failure and re-ran
  // cleanly, the latest test/build command is passing.
  const lastTestOrBuild = ranTestOrBuild ? testOrBuildActions[testOrBuildActions.length - 1] : undefined;
  const hasFailingTestOrBuild = Boolean(lastTestOrBuild && !lastTestOrBuild.ok);
  const evalErrorCount = normalized.filter((a) => a.tool === 'eval' && !a.ok).length;
  const wroteFiles = normalized.some((a) => a.tool === 'env.writeFile' && a.ok);

  let score = 0;
  if (failureMode) score -= 10;
  if (ranTestOrBuild) {
    score += hasFailingTestOrBuild ? -2 : 2;
  }
  if (passedRealTestSuite) score += 0.5;
  if (wroteFiles) score += 0.5;
  if (evalErrorCount === 0) score += 0.5;
  else score -= 0.25 * Math.min(4, evalErrorCount);

  return {
    objectivePassed: failureMode ? false : (hasFailingTestOrBuild ? false : undefined),
    objectiveScore: Math.round(score * 1000) / 1000,
    hasFailingTestOrBuild,
    ranTestOrBuild,
    ranRealTestSuite,
    passedRealTestSuite,
    evalErrorCount,
    wroteFiles,
  };
}

/** Check whether a git workspace has any modified or untracked files (used to run critic/repair even after soft timeout). */
export function hasWorkspaceChanges(env?: ResettableEnvironment, workspaceRoot?: string): boolean {
  const root = workspaceRoot ?? env?.workspaceRoot;
  if (!root) return false;
  const changed = parseGitChangedFiles(root);
  if (changed.modified.length > 0 || changed.untracked.length > 0) return true;
  const diff = runGitSafe(root, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', 'HEAD']);
  return Boolean(diff && diff.trim().length > 0);
}

function parseCsvLineSimple(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

function inferDoctestExpectedType(rawExpected: string): string | null {
  const s = rawExpected.trim();
  if (!s || /^traceback\b/i.test(s)) return null;
  if (s.startsWith('[(') || /^\[\s*\(/.test(s)) return 'list[tuple]';
  if (s.startsWith('[[') || /^\[\s*\[/.test(s)) return 'list[list]';
  if (s.startsWith('[{') || /^\[\s*\{/.test(s)) return 'list[dict]';
  if (s.startsWith('[')) return 'list';
  if (s.startsWith('(')) return 'tuple';
  if (s.startsWith('{')) return s.includes(':') ? 'dict' : 'set';
  if (s === 'True' || s === 'False') return 'bool';
  if (s === 'None') return 'None';
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) return 'str';
  if (/^-?\d+\.\d+(?:e[+-]?\d+)?$/i.test(s)) return 'float';
  if (/^-?\d+$/.test(s)) return 'int';
  return null;
}

/** Extract deterministic doctest return-type contracts from `prompt.md` / task spec text. */
export function extractDoctestReturnContracts(specText: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const lines = specText.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1 && out.length < 8; i++) {
    const m = /^\s*>>>\s*([A-Za-z_]\w*\s*\([^)]*\))\s*$/.exec(lines[i]!);
    if (!m) continue;
    const callExpr = m[1]!.trim();
    const expectedLine = lines[i + 1]!.trim();
    if (!expectedLine || expectedLine.startsWith('>>>') || expectedLine.startsWith('...')) continue;
    const inferred = inferDoctestExpectedType(expectedLine);
    if (!inferred) continue;
    const sig = `${callExpr.split('(')[0]!}->${inferred}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(
      `[pre-check:doctest_contract] Doctest \`${callExpr}\` expects return type \`${inferred}\` (example: \`${expectedLine.slice(0, 80)}\`).`,
    );
  }
  return out;
}

/** Flag JS/TS unary-minus `-0` risks inside getters or numeric return expressions lacking zero canonicalization. */
export function detectJsNegativeZeroRisks(relPath: string, source: string): string[] {
  if (!/\.(?:js|mjs|cjs|ts|mts)$/i.test(relPath)) return [];
  const risks: string[] = [];
  const getterRe = /\bget\s+([A-Za-z_$][\w$]*)\s*\(\s*\)\s*\{([^}]{0,600})\}/g;
  for (const m of source.matchAll(getterRe)) {
    const getterName = m[1]!;
    const body = m[2]!;
    const negMatch = /(?<![\w.)\]]\s*)-\s*(?:this\.[A-Za-z_$][\w$]*|[A-Za-z_$][\w$]*)/.exec(body);
    if (!negMatch) continue;
    if (/\+\s*0\b|\|\|\s*0\b|===\s*0\s*\?\s*0\s*:|Object\.is\s*\(/.test(body)) continue;
    risks.push(
      `[pre-check:js_negative_zero] ${relPath} getter \`${getterName}\` uses unary minus (\`${negMatch[0].trim()}\`) without zero normalization; in JS \`-0\` fails Object.is / Jest toEqual(0) — canonicalize with \`(x === 0 ? 0 : -x)\` or \`(-x + 0)\`.`,
    );
    if (risks.length >= 4) break;
  }
  return risks;
}

function runCrispSqlDryRunPreCheck(workspaceRoot: string, dbRel: string, sqlRel: string, sqlText: string): string | null {
  const trimmed = sqlText.trim();
  if (!trimmed || !/^(?:SELECT|WITH)\b/i.test(trimmed)) return null;
  if (/\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|PRAGMA)\b/i.test(trimmed)) return null;
  const dbAbs = resolve(workspaceRoot, dbRel);
  if (!existsSync(dbAbs)) return null;
  try {
    const out = execFileSync('sqlite3', ['-readonly', '-header', '-csv', dbAbs], {
      cwd: workspaceRoot,
      input: trimmed,
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 2500,
      maxBuffer: 1024 * 1024,
    }).toString('utf8');
    const lines = out.length > 0 ? out.replace(/\r\n/g, '\n').split('\n') : [];
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    if (lines.length === 0) {
      return `[pre-check:sql_dry_run] ${sqlRel} on ${dbRel}: 0 row(s), 0 col(s) | FLAGS: empty_result`;
    }
    const cols = parseCsvLineSimple(lines[0]!);
    const dataLines = lines.slice(1, 201);
    const rowCount = Math.max(0, lines.length - 1);
    const flags: string[] = [];
    if (rowCount === 0) {
      flags.push('empty_result');
    } else {
      const nullCounts = new Array<number>(cols.length).fill(0);
      for (const line of dataLines) {
        const cells = parseCsvLineSimple(line);
        for (let c = 0; c < cols.length; c++) {
          const v = (cells[c] ?? '').trim();
          if (v === '' || v.toUpperCase() === 'NULL') nullCounts[c]! += 1;
        }
      }
      for (let c = 0; c < cols.length; c++) {
        const colName = cols[c] || `col_${c + 1}`;
        if (nullCounts[c] === dataLines.length) flags.push(`all_null_column:${colName}`);
        else if (nullCounts[c]! > 0) flags.push(`nulls_in_${colName}:${nullCounts[c]}/${dataLines.length}`);
      }
    }
    return `[pre-check:sql_dry_run] ${sqlRel} on ${dbRel}: ${rowCount} row(s), ${cols.length} col(s) [${cols.join(', ')}]${flags.length ? ` | FLAGS: ${flags.join(', ')}` : ''}`;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'ENOENT') return null;
    const stderr = String((err as { stderr?: Buffer | string })?.stderr ?? '').trim().split(/\r?\n/)[0]?.slice(0, 180);
    return stderr ? `[pre-check:sql_dry_run] ${sqlRel} on ${dbRel}: ERROR ${stderr}` : null;
  }
}

function wrapCriticDriver(driver: ModelDriver, maxTokens = 1024): ModelDriver {
  const cap = Math.max(128, Math.floor(maxTokens));
  return (request, signal, options) => {
    const effMax =
      typeof request.max_tokens === 'number' && request.max_tokens > 0
        ? Math.min(request.max_tokens, cap)
        : cap;
    return driver(
      {
        ...request,
        thinking: false,
        max_tokens: effMax,
      },
      signal,
      options,
    );
  };
}

/**
 * Collect a bounded, clean snapshot of:
 *  (a) the exact task specification (`taskPrompt` + workspace spec files),
 *  (b) starter files / schemas / test signatures (plus git `HEAD` starter content of modified files), and
 *  (c) candidate artifacts (git diff, modified/untracked/answer files, crisp pre-checks, shell test/build summary, and candidate output).
 */
export async function collectCandidateArtifacts(
  input: CollectCandidateArtifactsInput,
): Promise<CollectedCandidateArtifacts> {
  const maxSpecChars = Math.max(256, Math.floor(input.maxSpecChars ?? DEFAULT_MAX_SPEC_CHARS));
  const maxStarterChars = Math.max(256, Math.floor(input.maxStarterChars ?? DEFAULT_MAX_STARTER_CHARS));
  const maxArtifactChars = Math.max(256, Math.floor(input.maxArtifactChars ?? DEFAULT_MAX_ARTIFACT_CHARS));
  const workspaceRoot = input.workspaceRoot ?? input.env?.workspaceRoot;

  let workspaceFiles: string[] = [];
  if (input.env) {
    try {
      workspaceFiles = (await input.env.listFiles()).slice(0, MAX_WALK_FILES);
    } catch {
      workspaceFiles = workspaceRoot ? listWorkspaceFilesSync(workspaceRoot) : [];
    }
  } else if (workspaceRoot) {
    workspaceFiles = listWorkspaceFilesSync(workspaceRoot);
  }

  const readFileText = async (relPath: string): Promise<string | null> => {
    const cleanRel = normalizeWorkspaceRelPath(relPath, workspaceRoot);
    if (!cleanRel || isBinaryPath(cleanRel)) return null;
    if (workspaceRoot) {
      const direct = safeReadWorkspaceFileSync(workspaceRoot, cleanRel);
      if (direct !== null) return direct;
    }
    if (input.env) {
      try {
        const res = await input.env.readFile(cleanRel);
        const text = String(res ?? '');
        if (text.length > MAX_SINGLE_FILE_BYTES || text.includes('\u0000')) return null;
        return text;
      } catch {
        return null;
      }
    }
    return null;
  };

  const inspectedFiles = new Set<string>();

  // (a) Task specification
  const specSections: string[] = [];
  const specBudget = { chars: maxSpecChars };
  const promptTrimmed = (input.taskPrompt ?? '').trim();
  if (promptTrimmed) {
    appendSection(specSections, specBudget, '## Task Prompt', promptTrimmed);
  }
  const specFiles = workspaceFiles.filter(isSpecFile);
  for (const rel of specFiles) {
    if (specBudget.chars <= 128) break;
    const text = await readFileText(rel);
    if (!text) continue;
    // Skip workspace spec file if its body is already wholly contained in taskPrompt.
    if (promptTrimmed && text.trim().length > 20 && promptTrimmed.includes(text.trim().slice(0, 200))) {
      continue;
    }
    if (appendSection(specSections, specBudget, `## Workspace Spec: ${rel}`, text)) {
      inspectedFiles.add(rel);
    }
  }

  // Git state (if workspaceRoot is a git repo)
  const gitChanged = workspaceRoot ? parseGitChangedFiles(workspaceRoot) : { modified: [], untracked: [] };
  const explicitDiff = typeof input.workspaceDiff === 'string' ? input.workspaceDiff.trim() : '';
  const gitDiff =
    explicitDiff ||
    (workspaceRoot
      ? (runGitSafe(workspaceRoot, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', 'HEAD']) ?? '').trim()
      : '');

  // (b) Starter files / schemas / test signatures
  const starterSections: string[] = [];
  const starterBudget = { chars: maxStarterChars };
  const starterFiles = workspaceFiles.filter(isStarterContextFile);
  for (const rel of starterFiles) {
    if (starterBudget.chars <= 128) break;
    // For modified starter files, prefer the git HEAD baseline so the critic sees the original contract.
    const headContent =
      workspaceRoot && gitChanged.modified.includes(rel)
        ? runGitSafe(workspaceRoot, ['show', `HEAD:${rel}`])
        : null;
    const text = headContent ?? (await readFileText(rel));
    if (!text) continue;
    const label = headContent ? `## Starter (HEAD): ${rel}` : `## Starter File: ${rel}`;
    if (appendSection(starterSections, starterBudget, label, text)) {
      inspectedFiles.add(rel);
    }
  }
  // Include original HEAD content of modified tracked source AND answer files (e.g. starter `solution.py`, `eigen.py`)
  // so the critic always sees the exact required starter signatures and imports.
  if (workspaceRoot && starterBudget.chars > 256) {
    for (const rel of gitChanged.modified) {
      if (starterBudget.chars <= 128) break;
      const normRel = normalizeWorkspaceRelPath(rel, workspaceRoot);
      if (!normRel || inspectedFiles.has(normRel) || isBinaryPath(normRel)) continue;
      const headText = runGitSafe(workspaceRoot, ['show', `HEAD:${normRel}`]);
      if (headText && headText.trim()) {
        if (appendSection(starterSections, starterBudget, `## Original File (HEAD): ${normRel}`, headText)) {
          inspectedFiles.add(normRel);
        }
      }
    }
  }

  // (c) Candidate artifacts (git diff, answer/untracked/edited files, candidateOutput)
  const artifactSections: string[] = [];
  const artifactBudget = { chars: maxArtifactChars };
  if (gitDiff) {
    appendSection(artifactSections, artifactBudget, '## Git Diff (HEAD)', gitDiff);
  }

  const candidateFileOrder: string[] = [];
  const seenCand = new Set<string>();
  const addCandidatePath = (p: string) => {
    const clean = normalizeWorkspaceRelPath(p, workspaceRoot);
    if (!clean || seenCand.has(clean) || isBinaryPath(clean)) return;
    seenCand.add(clean);
    candidateFileOrder.push(clean);
  };
  const modifiedSet = new Set(gitChanged.modified.map((p) => normalizeWorkspaceRelPath(p, workspaceRoot)));
  const untrackedSet = new Set(gitChanged.untracked.map((p) => normalizeWorkspaceRelPath(p, workspaceRoot)));

  // Prioritize explicit answer files, then explicitly edited files, then untracked files, then modified files (if no git diff).
  for (const rel of workspaceFiles) {
    if (isAnswerFile(rel)) addCandidatePath(rel);
  }
  for (const rel of input.editedFiles ?? []) {
    addCandidatePath(rel);
  }
  for (const rel of gitChanged.untracked) {
    addCandidatePath(rel);
  }
  if (!gitDiff) {
    for (const rel of gitChanged.modified) {
      addCandidatePath(rel);
    }
  }

  const candidateFileTexts = new Map<string, string>();
  for (const rel of candidateFileOrder) {
    const text = await readFileText(rel);
    if (!text || !text.trim()) continue;
    candidateFileTexts.set(rel, text);
    if (artifactBudget.chars <= 128) continue;
    // Skip re-emitting a modified tracked file if the full git diff already covers it and it's not an answer file.
    if (gitDiff && !isAnswerFile(rel) && modifiedSet.has(rel) && !untrackedSet.has(rel)) {
      continue;
    }
    if (appendSection(artifactSections, artifactBudget, `## Candidate File: ${rel}`, text)) {
      inspectedFiles.add(rel);
    }
  }

  // Crisp deterministic pre-checks (JS -0 getter risks, Python doctest return contracts, SQL dry-run column/row/NULL flags).
  const crispPreChecks: string[] = [];
  const combinedSpecText = specSections.join('\n\n');
  if (combinedSpecText) {
    crispPreChecks.push(...extractDoctestReturnContracts(combinedSpecText));
  }
  const dbRel = workspaceFiles.find((f) => /\.(?:sqlite3?|db)$/i.test(f));
  for (const [rel, text] of candidateFileTexts) {
    crispPreChecks.push(...detectJsNegativeZeroRisks(rel, text));
    if (workspaceRoot && dbRel && extname(rel).toLowerCase() === '.sql') {
      const sqlPre = runCrispSqlDryRunPreCheck(workspaceRoot, dbRel, rel, text);
      if (sqlPre) crispPreChecks.push(sqlPre);
    }
  }
  if (crispPreChecks.length > 0) {
    appendSection(artifactSections, artifactBudget, '## Crisp Contract Pre-Checks', crispPreChecks.slice(0, 12).join('\n'));
  }

  const autoCheckEntries = Object.entries(input.autoChecks ?? {})
    .map(([file, summary]) => [normalizeWorkspaceRelPath(file, workspaceRoot) || file, String(summary ?? '').trim()] as const)
    .filter(([, summary]) => summary.length > 0);
  if (autoCheckEntries.length > 0) {
    const formattedChecks = autoCheckEntries.map(([file, summary]) => `- ${file}: ${summary}`).join('\n');
    appendSection(artifactSections, artifactBudget, '## Post-Write Auto-Check Diagnostics', formattedChecks);
  }

  const shellSummary = summarizeShellVerificationActions(input.actions);
  if (shellSummary) {
    appendSection(artifactSections, artifactBudget, '## Recent Shell Test & Build Actions', shellSummary);
  }

  const outputText = formatCandidateOutputValue(input.candidateOutput);
  if (outputText) {
    appendSection(artifactSections, artifactBudget, '## Candidate Output', outputText);
  }

  return {
    taskSpec: specSections.join('\n\n') || '(no task specification provided)',
    starterContext: starterSections.join('\n\n') || '(no starter files or schemas present)',
    candidateArtifacts: artifactSections.join('\n\n'),
    inspectedFiles: [...inspectedFiles].sort(),
    hasArtifacts: artifactSections.length > 0,
  };
}

function extractDriverFromRuntime(runtime?: NatlangRuntime): ModelDriver | undefined {
  if (!runtime) return undefined;
  const modelOpt = runtime.options.model;
  if (typeof modelOpt === 'function') return modelOpt;
  if (modelOpt && typeof modelOpt === 'object' && typeof modelOpt.driver === 'function') {
    return modelOpt.driver;
  }
  return undefined;
}

function summarizeCriticTraces(traces: readonly InvocationTrace[]): { tokens: number; turns: number } {
  let tokens = 0;
  let turns = 0;
  for (const tr of traces) {
    for (const ev of tr.events) {
      if (ev.kind === 'model_request' && ev.phase === 'end') {
        const p = typeof ev.prompt_tokens === 'number' ? ev.prompt_tokens : 0;
        const c = typeof ev.completion_tokens === 'number' ? ev.completion_tokens : 0;
        tokens += p + c;
      } else if (ev.kind === 'model_turn') {
        turns += 1;
      }
    }
  }
  return { tokens, turns: Math.max(turns, traces.length) };
}

function normalizeVerdict(raw: unknown): SpecCriticVerdict {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawViolations = Array.isArray(obj.violations) ? obj.violations : [];
  const violations: SpecViolation[] = [];
  for (const item of rawViolations) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Record<string, unknown>;
    const detail = String(v.detail ?? '').trim();
    const fixHint = String(v.fixHint ?? '').trim();
    const kind = String(v.kind ?? 'contract_mismatch').trim() || 'contract_mismatch';
    if (!detail && !fixHint) continue;
    violations.push({
      kind,
      detail: detail || fixHint,
      fixHint: fixHint || `Fix contract violation: ${detail}`,
    });
  }
  const summary = String(obj.summary ?? '').trim();
  const rawPassed = typeof obj.passed === 'boolean' ? obj.passed : violations.length === 0;
  if (violations.length > 0) {
    return {
      passed: false,
      violations,
      summary: summary || `Found ${violations.length} specification contract violation(s).`,
    };
  }
  if (!rawPassed) {
    const fallbackDetail = summary || 'Candidate did not satisfy the task specification contract.';
    return {
      passed: false,
      violations: [
        {
          kind: 'contract_mismatch',
          detail: fallbackDetail,
          fixHint: 'Re-check every requirement in the task specification and starter files and fix the mismatch.',
        },
      ],
      summary: fallbackDetail,
    };
  }
  return {
    passed: true,
    violations: [],
    summary: summary || 'All checked specification contracts passed.',
  };
}

function buildTimeoutSignal(signal?: AbortSignal, timeoutMs?: number): AbortSignal | undefined {
  if (signal) return signal;
  const ms = timeoutMs ?? DEFAULT_CRITIC_TIMEOUT_MS;
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return AbortSignal.timeout(Math.floor(ms));
}

/**
 * Run a fresh, isolated read-only adversarial specification audit (`auditSpecContract`) on the
 * candidate workspace diff/files/output against the exact task spec and starter context.
 */
export async function runAdversarialSpecCritic(
  input: RunAdversarialSpecCriticInput,
): Promise<SpecCriticRunResult> {
  const opts = input.options ?? {};
  const artifacts =
    input.artifacts ??
    (await collectCandidateArtifacts({
      taskPrompt: input.taskPrompt,
      env: input.env,
      workspaceRoot: input.workspaceRoot,
      candidateOutput: input.candidateOutput,
      editedFiles: input.editedFiles,
      workspaceDiff: input.workspaceDiff,
      actions: input.actions,
      autoChecks: input.autoChecks,
      maxSpecChars: opts.maxSpecChars,
      maxStarterChars: opts.maxStarterChars,
      maxArtifactChars: opts.maxArtifactChars,
    }));

  if (!artifacts.hasArtifacts) {
    return {
      verdict: {
        passed: true,
        violations: [],
        summary: 'No candidate artifacts to audit.',
      },
      artifacts,
      tokens: 0,
      turns: 0,
      skipped: true,
    };
  }

  const driver = input.driver ?? extractDriverFromRuntime(input.runtime);
  if (!driver) {
    return {
      verdict: {
        passed: true,
        violations: [],
        summary: 'Spec-critic skipped: no model driver available.',
      },
      artifacts,
      tokens: 0,
      turns: 0,
      skipped: true,
      error: 'missing model driver',
    };
  }

  const traces: InvocationTrace[] = [];
  const isolatedRuntime = createNatlangRuntime({
    model: {
      driver: wrapCriticDriver(driver, opts.maxTokens ?? 1024),
      id: 'spec-critic',
      maxTurns: opts.maxTurns ?? 3,
      temperature: 0,
    },
    services: {},
    calls: false,
    trace: (tr) => {
      traces.push(tr);
      opts.onTrace?.(tr);
    },
  });

  try {
    const signal = buildTimeoutSignal(opts.signal, opts.timeoutMs);
    const rawVerdict = await isolatedRuntime.run(
      () => auditSpecContract(artifacts.taskSpec, artifacts.starterContext, artifacts.candidateArtifacts),
      signal ? { signal } : undefined,
    );
    const stats = summarizeCriticTraces(traces);
    return {
      verdict: normalizeVerdict(rawVerdict),
      artifacts,
      tokens: stats.tokens,
      turns: stats.turns,
    };
  } catch (err) {
    const stats = summarizeCriticTraces(traces);
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      verdict: {
        passed: true,
        violations: [],
        summary: `Spec-critic skipped due to error: ${errorMsg.slice(0, 180)}`,
      },
      artifacts,
      tokens: stats.tokens,
      turns: stats.turns,
      skipped: true,
      error: errorMsg,
    };
  } finally {
    isolatedRuntime.close();
  }
}

/**
 * Format a rejected `SpecCriticVerdict` into concise, actionable repair feedback for one bounded
 * repair round. Returns an empty string when the verdict passed cleanly.
 */
export function formatCriticFeedbackForRepair(verdict: SpecCriticVerdict): string {
  if (verdict.passed || verdict.violations.length === 0) return '';
  const lines: string[] = [
    '## Adversarial Spec-Critic Audit Found Contract Violations',
    verdict.summary ? `Summary: ${verdict.summary}` : '',
    'Fix every contract violation below in place and re-verify before returning your final result:',
  ].filter(Boolean);
  verdict.violations.forEach((v, idx) => {
    lines.push(`${idx + 1}. [${v.kind}] ${v.detail}`);
    if (v.fixHint) {
      lines.push(`   Fix: ${v.fixHint}`);
    }
  });
  return lines.join('\n');
}

function compareCandidateRankOnly<T>(
  a: CandidateSelectionEvaluation<T>,
  b: CandidateSelectionEvaluation<T>,
): number {
  // 1. Explicit objective pass strictly beats explicit objective fail.
  const objRank = (v: boolean | null): number => (v === true ? 2 : v === null ? 1 : 0);
  const objDiff = objRank(b.objectivePassed) - objRank(a.objectivePassed);
  if (objDiff !== 0) return objDiff;

  // 2. Spec-critic contract compliance strictly beats contract violations.
  const criticDiff = Number(b.verdict.passed) - Number(a.verdict.passed);
  if (criticDiff !== 0) return criticDiff;

  // 3. Higher objective score (when finite).
  if (b.objectiveScore !== a.objectiveScore) {
    return b.objectiveScore - a.objectiveScore;
  }

  // 4. Fewer spec-critic violations.
  const violDiff = a.verdict.violations.length - b.verdict.violations.length;
  if (violDiff !== 0) return violDiff;

  return 0;
}

/**
 * Determine whether two or more top candidates tie on objective rank, critic pass/fail,
 * objectiveScore, and violation count (indicating a pairwise judge call is needed).
 */
export function candidatesTieOnRank<T = unknown>(candidates: readonly CandidateForSelection<T>[]): boolean {
  if (candidates.length < 2) return false;
  if (candidates.some((c) => !c.verdict)) return true;
  const evals: CandidateSelectionEvaluation<T>[] = candidates.map((candidate) => {
    const objectivePassed = typeof candidate.objectivePassed === 'boolean' ? candidate.objectivePassed : null;
    const objectiveScore =
      typeof candidate.objectiveScore === 'number' && Number.isFinite(candidate.objectiveScore)
        ? candidate.objectiveScore
        : objectivePassed === true
          ? 1
          : 0;
    return {
      candidate,
      verdict: normalizeVerdict(candidate.verdict),
      objectivePassed,
      objectiveScore,
      tokens: 0,
      turns: 0,
    };
  });
  let best = evals[0]!;
  let tiedBest = 1;
  for (let i = 1; i < evals.length; i++) {
    const cmp = compareCandidateRankOnly(evals[i]!, best);
    if (cmp < 0) {
      best = evals[i]!;
      tiedBest = 1;
    } else if (cmp === 0) {
      tiedBest += 1;
    }
  }
  return tiedBest > 1;
}

/**
 * Run a fresh read-only pairwise adjudicator (`compareCandidates`) to break a tie between
 * two candidates using their bounded artifact snapshots and task/starter specification.
 */
export async function runPairwiseCandidateJudge(input: {
  driver?: ModelDriver;
  runtime?: NatlangRuntime;
  taskSpec: string;
  starterContext: string;
  candidateA: string;
  candidateB: string;
  /** Randomize A/B presentation order to eliminate positional A-bias (default true). */
  randomizeOrder?: boolean;
  /** Optional explicit order override for deterministic testing (`true` swaps A and B before judging). */
  swapOrder?: boolean;
  options?: SpecCriticOptions;
}): Promise<PairwiseJudgeResult> {
  const driver = input.driver ?? extractDriverFromRuntime(input.runtime);
  if (!driver) {
    return {
      winner: 'A',
      rationale: 'Pairwise judge skipped: no model driver available.',
      tokens: 0,
      turns: 0,
      skipped: true,
      error: 'missing model driver',
    };
  }
  const opts = input.options ?? {};
  const swapped =
    typeof input.swapOrder === 'boolean'
      ? input.swapOrder
      : input.randomizeOrder !== false
        ? Math.random() < 0.5
        : false;
  const presentedA = swapped ? input.candidateB : input.candidateA;
  const presentedB = swapped ? input.candidateA : input.candidateB;
  const traces: InvocationTrace[] = [];
  const isolatedRuntime = createNatlangRuntime({
    model: {
      driver: wrapCriticDriver(driver, opts.maxTokens ?? 1024),
      id: 'spec-critic-pairwise',
      maxTurns: Math.min(opts.maxTurns ?? 2, 3),
      temperature: 0,
    },
    services: {},
    calls: false,
    trace: (tr) => {
      traces.push(tr);
      opts.onTrace?.(tr);
    },
  });
  try {
    const signal = buildTimeoutSignal(opts.signal, opts.timeoutMs);
    const raw = await isolatedRuntime.run(
      () =>
        compareCandidates(
          truncateBounded(input.taskSpec, opts.maxSpecChars ?? DEFAULT_MAX_SPEC_CHARS),
          truncateBounded(input.starterContext, opts.maxStarterChars ?? DEFAULT_MAX_STARTER_CHARS),
          truncateBounded(presentedA, opts.maxArtifactChars ?? DEFAULT_MAX_ARTIFACT_CHARS),
          truncateBounded(presentedB, opts.maxArtifactChars ?? DEFAULT_MAX_ARTIFACT_CHARS),
        ),
      signal ? { signal } : undefined,
    );
    const stats = summarizeCriticTraces(traces);
    const rawWinner = String((raw as { winner?: unknown })?.winner ?? 'A').trim().toUpperCase();
    const presentedWinner: 'A' | 'B' = rawWinner === 'B' ? 'B' : 'A';
    const winner: 'A' | 'B' = swapped ? (presentedWinner === 'A' ? 'B' : 'A') : presentedWinner;
    const rationale = String((raw as { rationale?: unknown })?.rationale ?? '').trim()
      || `Selected candidate ${winner}.`;
    return {
      winner,
      rationale,
      swapped,
      tokens: stats.tokens,
      turns: stats.turns,
    };
  } catch (err) {
    const stats = summarizeCriticTraces(traces);
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      winner: 'A',
      rationale: `Pairwise judge skipped due to error: ${errorMsg.slice(0, 160)}`,
      swapped,
      tokens: stats.tokens,
      turns: stats.turns,
      skipped: true,
      error: errorMsg,
    };
  } finally {
    isolatedRuntime.close();
  }
}

/**
 * Select the best candidate from `N` (typically `N=2`) candidates using fresh
 * `auditSpecContract` verdicts combined with non-oracle objective signals and a read-only
 * pairwise `compareCandidates` tie-breaker whenever top candidates tie.
 */
export async function selectBestCandidateWithCritic<T = unknown>(
  candidates: readonly CandidateForSelection<T>[],
  options: {
    driver?: ModelDriver;
    runtime?: NatlangRuntime;
    taskPrompt?: string;
    criticOptions?: SpecCriticOptions;
  } = {},
): Promise<CandidateSelectionResult<T>> {
  if (candidates.length === 0) {
    throw new Error('selectBestCandidateWithCritic requires at least one candidate.');
  }

  const evaluations = await Promise.all(
    candidates.map(async (candidate): Promise<CandidateSelectionEvaluation<T>> => {
      const objectivePassed = typeof candidate.objectivePassed === 'boolean' ? candidate.objectivePassed : null;
      const objectiveScore =
        typeof candidate.objectiveScore === 'number' && Number.isFinite(candidate.objectiveScore)
          ? candidate.objectiveScore
          : objectivePassed === true
            ? 1
            : 0;

      if (candidate.verdict) {
        return {
          candidate,
          verdict: normalizeVerdict(candidate.verdict),
          ...(candidate.artifacts ? { artifacts: candidate.artifacts } : {}),
          objectivePassed,
          objectiveScore,
          tokens: 0,
          turns: 0,
        };
      }

      const res = await runAdversarialSpecCritic({
        driver: options.driver,
        runtime: options.runtime,
        artifacts: candidate.artifacts,
        taskPrompt: candidate.taskPrompt ?? options.taskPrompt,
        env: candidate.env,
        workspaceRoot: candidate.workspaceRoot,
        candidateOutput: candidate.candidateOutput,
        editedFiles: candidate.editedFiles,
        workspaceDiff: candidate.workspaceDiff,
        actions: candidate.actions,
        autoChecks: candidate.autoChecks,
        options: options.criticOptions,
      });

      return {
        candidate,
        verdict: res.verdict,
        artifacts: res.artifacts,
        objectivePassed,
        objectiveScore,
        tokens: res.tokens,
        turns: res.turns,
      };
    }),
  );

  let bestIdx = 0;
  let tiedIndices: number[] = [0];
  for (let i = 1; i < evaluations.length; i++) {
    const cmp = compareCandidateRankOnly(evaluations[i]!, evaluations[bestIdx]!);
    if (cmp < 0) {
      bestIdx = i;
      tiedIndices = [i];
    } else if (cmp === 0) {
      tiedIndices.push(i);
    }
  }

  let pairwiseTokens = 0;
  let pairwiseTurns = 0;
  let pairwiseNote = '';
  const judgeDriver = options.driver ?? extractDriverFromRuntime(options.runtime);

  if (tiedIndices.length > 1 && judgeDriver) {
    const ensureArtifacts = async (ev: CandidateSelectionEvaluation<T>): Promise<CollectedCandidateArtifacts> => {
      if (ev.artifacts) return ev.artifacts;
      ev.artifacts = await collectCandidateArtifacts({
        taskPrompt: ev.candidate.taskPrompt ?? options.taskPrompt,
        env: ev.candidate.env,
        workspaceRoot: ev.candidate.workspaceRoot,
        candidateOutput: ev.candidate.candidateOutput,
        editedFiles: ev.candidate.editedFiles,
        workspaceDiff: ev.candidate.workspaceDiff,
        actions: ev.candidate.actions,
        autoChecks: ev.candidate.autoChecks,
        maxSpecChars: options.criticOptions?.maxSpecChars,
        maxStarterChars: options.criticOptions?.maxStarterChars,
        maxArtifactChars: options.criticOptions?.maxArtifactChars,
      });
      return ev.artifacts;
    };

    let currentBestIdx = tiedIndices[0]!;
    for (let t = 1; t < tiedIndices.length; t++) {
      const challengerIdx = tiedIndices[t]!;
      const evA = evaluations[currentBestIdx]!;
      const evB = evaluations[challengerIdx]!;
      const [artA, artB] = await Promise.all([ensureArtifacts(evA), ensureArtifacts(evB)]);
      const renderSide = (ev: CandidateSelectionEvaluation<T>, art: CollectedCandidateArtifacts): string => {
        const verdictNote = ev.verdict.passed
          ? 'Spec-critic verdict: PASSED (0 violations)'
          : `Spec-critic verdict: FAILED (${ev.verdict.violations.length} violation(s): ${ev.verdict.violations.map((v) => `[${v.kind}] ${v.detail}`).join('; ')})`;
        return `${verdictNote}\n\n${art.candidateArtifacts || '(no candidate artifacts)'}`;
      };
      const judged = await runPairwiseCandidateJudge({
        driver: judgeDriver,
        taskSpec: artA.taskSpec || artB.taskSpec,
        starterContext: artA.starterContext || artB.starterContext,
        candidateA: renderSide(evA, artA),
        candidateB: renderSide(evB, artB),
        options: options.criticOptions,
      });
      pairwiseTokens += judged.tokens;
      pairwiseTurns += judged.turns;
      if (!judged.skipped) {
        if (judged.winner === 'B') {
          currentBestIdx = challengerIdx;
        }
        pairwiseNote = `pairwise=${judged.winner}(${judged.rationale.slice(0, 120)})`;
      }
    }
    bestIdx = currentBestIdx;
  }

  const winner = evaluations[bestIdx]!;
  const totalCriticTokens = evaluations.reduce((sum, ev) => sum + ev.tokens, 0) + pairwiseTokens;
  const totalCriticTurns = evaluations.reduce((sum, ev) => sum + ev.turns, 0) + pairwiseTurns;
  const reasonParts = [
    `selected "${winner.candidate.id}"`,
    winner.objectivePassed !== null ? `objective=${winner.objectivePassed ? 'pass' : 'fail'}` : '',
    `critic=${winner.verdict.passed ? 'pass' : `fail(${winner.verdict.violations.length})`}`,
    pairwiseNote,
  ].filter(Boolean);

  return {
    selected: winner.candidate,
    selectedIndex: bestIdx,
    evaluations,
    totalCriticTokens,
    totalCriticTurns,
    reason: reasonParts.join(', '),
  };
}

function matchAllowedLabel<L extends string>(rawLabel: string, allowed: readonly L[], fallback: L): L {
  const trimmed = rawLabel.trim();
  if (allowed.includes(trimmed as L)) return trimmed as L;
  const lower = trimmed.toLowerCase();
  const ci = allowed.find((lbl) => lbl.toLowerCase() === lower);
  if (ci !== undefined) return ci;
  return fallback;
}

/**
 * Lightweight 2-pass consensus reconciliation for counting and classification aggregation.
 *
 * Items where `pass1 === pass2` are accepted immediately with zero extra model calls.
 * Only borderline items whose labels flipped between passes (`pass1 !== pass2`) are sent to
 * a fresh isolated NatLang tie-breaker (`resolveBorderlineLabel`) or optional `tieBreaker` hook.
 */
export async function reconcileBorderlineConsensus<L extends string = string>(
  items: readonly ConsensusItemInput<L>[],
  options: BorderlineConsensusOptions<L>,
): Promise<BorderlineConsensusResult<L>> {
  const concurrency = Math.max(1, Math.min(16, Math.floor(options.concurrency ?? 4)));
  const maxItemChars = Math.max(256, Math.floor(options.maxItemChars ?? 4_000));
  const driver = options.driver ?? extractDriverFromRuntime(options.runtime);

  const resolved: ConsensusResolvedItem<L>[] = new Array(items.length);
  const flippedIndices: number[] = [];
  let agreedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.pass1 === item.pass2) {
      agreedCount += 1;
      resolved[i] = {
        id: item.id,
        label: item.pass1,
        agreed: true,
        pass1: item.pass1,
        pass2: item.pass2,
      };
    } else {
      flippedIndices.push(i);
    }
  }

  let tieBreakerTokens = 0;
  let tieBreakerTurns = 0;

  const resolveFlippedItem = async (idx: number): Promise<void> => {
    const item = items[idx]!;
    const allowed: L[] =
      options.allowedLabels && options.allowedLabels.length > 0
        ? [...new Set([...options.allowedLabels, item.pass1, item.pass2])]
        : [item.pass1, item.pass2];

    if (options.tieBreaker) {
      const out = await options.tieBreaker(item, allowed);
      const chosen = matchAllowedLabel(String(out?.label ?? ''), allowed, item.pass1);
      tieBreakerTokens += out?.tokens ?? 0;
      tieBreakerTurns += out?.turns ?? 0;
      resolved[idx] = {
        id: item.id,
        label: chosen,
        agreed: false,
        pass1: item.pass1,
        pass2: item.pass2,
        tieBreakerLabel: chosen,
        ...(out?.rationale ? { rationale: String(out.rationale).trim() } : {}),
      };
      return;
    }

    if (!driver) {
      resolved[idx] = {
        id: item.id,
        label: item.pass1,
        agreed: false,
        pass1: item.pass1,
        pass2: item.pass2,
        rationale: 'No tie-breaker driver available; retained pass1 label.',
      };
      return;
    }

    const traces: InvocationTrace[] = [];
    const isolatedRuntime = createNatlangRuntime({
      model: {
        driver: wrapCriticDriver(driver, 512),
        id: 'borderline-consensus-tiebreaker',
        maxTurns: 2,
        temperature: 0,
      },
      services: {},
      calls: false,
      trace: (tr) => {
        traces.push(tr);
        options.onTrace?.(tr);
      },
    });
    try {
      const signal = buildTimeoutSignal(options.signal, options.timeoutMs);
      const out = await isolatedRuntime.run(
        () =>
          resolveBorderlineLabel(
            truncateBounded(options.taskSpec, DEFAULT_MAX_SPEC_CHARS),
            allowed,
            truncateBounded(item.content, maxItemChars),
            item.pass1,
            item.pass2,
          ),
        signal ? { signal } : undefined,
      );
      const stats = summarizeCriticTraces(traces);
      tieBreakerTokens += stats.tokens;
      tieBreakerTurns += stats.turns;
      const chosen = matchAllowedLabel(String(out?.label ?? ''), allowed, item.pass1);
      resolved[idx] = {
        id: item.id,
        label: chosen,
        agreed: false,
        pass1: item.pass1,
        pass2: item.pass2,
        tieBreakerLabel: chosen,
        ...(out?.rationale ? { rationale: String(out.rationale).trim() } : {}),
      };
    } catch (err) {
      const stats = summarizeCriticTraces(traces);
      tieBreakerTokens += stats.tokens;
      tieBreakerTurns += stats.turns;
      resolved[idx] = {
        id: item.id,
        label: item.pass1,
        agreed: false,
        pass1: item.pass1,
        pass2: item.pass2,
        rationale: `Tie-breaker skipped due to error: ${(err instanceof Error ? err.message : String(err)).slice(0, 120)}`,
      };
    } finally {
      isolatedRuntime.close();
    }
  };

  // Bounded-concurrency worker pool over flipped items only.
  let cursor = 0;
  const workerCount = Math.min(concurrency, flippedIndices.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < flippedIndices.length) {
        const idx = flippedIndices[cursor++]!;
        await resolveFlippedItem(idx);
      }
    }),
  );

  const counts: Record<string, number> = {};
  for (const item of resolved) {
    counts[item.label] = (counts[item.label] ?? 0) + 1;
  }

  return {
    items: resolved,
    counts,
    agreedCount,
    flippedCount: flippedIndices.length,
    tieBreakerTokens,
    tieBreakerTurns,
  };
}
