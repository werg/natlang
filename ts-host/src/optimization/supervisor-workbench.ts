/**
 * Compact 5-verb In-NatLang Supervisor Workbench (`SUPERVISOR_DECOMPOSITION.md`).
 *
 * Exposes one lean, transactional surface over existing `ts-host` verification, execution,
 * trace/causal inspection, knowledge-base curation, and compilation modules:
 *   1. `checkProject`   — structured compiler/type/skill/signature diagnostics + recovery advice
 *   2. `runDevSuite`    — visible `dev_fit`/`dev_canary` execution, content-addressed cache, two-tier screening
 *   3. `inspectTrace`   — structured failing call trees, per-function cost, retrieved KB hits, causal swaps
 *   4. `kb`             — transactional KB overlay (`ScopedExperienceKB` HTTP bridge or Layer-1 local fallback)
 *   5. `compile`        — artifact-persisting `decision-compile`, 0-FP `crisp-promote` (`dev_fit`+`dev_canary`), Pareto diff
 */
import { fingerprint } from '../adaptation/identity.js';
import type { EvaluationBatch, EvaluationCase, EvaluationResult } from '../evaluation/types.js';
import type { ExperienceScope, RetrievedExperience } from '../memory/experience-kb.js';
import type { Folder, FolderSnapshot } from '../native/scoped-fs.js';
import type { PackageAdapterEntry, SoftPromptConfig } from '../calls/moe-routing.js';
import type { CrispFastPathFn, CrispTraceCase } from '../tune/crisp-promote.js';
import type { DecisionCalibrationSample } from '../tune/decision-compile.js';
import {
  compileAndPersistDecisionArtifact,
  verifyAndPersistCrispFastPath,
  type PersistedCrispPromoteResult,
  type PersistedDecisionCompileResult,
  type WritableFolderTarget,
} from './hot-rebuild.js';
import { ParetoLedger, type InterventionKind } from './pareto.js';

export type SupervisorDevCase<I = unknown, E = unknown> = {
  id: string;
  group: string;
  input: I;
  expected?: E;
  split?: 'dev' | 'dev_pool';
};

export type DevCaseExecutionTrace = {
  functionName: string;
  siteId?: string;
  callKind?: 'turn' | 'decision' | 'entry';
  inputs?: unknown;
  output?: unknown;
  modelCalls?: number;
  tokens?: number;
  promptTokens?: number | null;
  completionTokens?: number | null;
  retrievedKbIds?: readonly string[];
  appliedKbIds?: readonly string[];
  decision?: {
    options: readonly string[];
    logProbs: readonly number[];
    probabilities: readonly number[];
    chosen: number;
    chosenOption?: string;
  };
  error?: string;
};

export type DevCaseRunOutcome = {
  caseId: string;
  group: string;
  partition: 'dev_fit' | 'dev_canary';
  passed: boolean;
  silentFailure: boolean;
  criticalViolation?: boolean;
  verifierRejected?: boolean;
  timedOut?: boolean;
  modelCalls: number;
  tokens: number;
  latencyMs: number;
  failureCategory?: 'schema_type_rejection' | 'decision_miscalibration' | 'semantic_error' | 'verifier_rejection' | 'timeout_crash';
  diagnostic?: string;
  traces?: readonly DevCaseExecutionTrace[];
};

export type SupervisorWeightFitRequest = {
  /** Package ID receiving fitted weights (defaults to `'default'`). */
  packageId?: string;
  /** Optional site IDs bound to this package's fitted adapter. */
  sites?: readonly string[];
  /** Optional runId whose `dev_fit` traces seed weight fitting (strictly excluding `dev_canary`). */
  runId?: string;
  /** Optional LoRA rank hint. */
  loraRank?: number;
  /** Optional soft-prompt config override or additions. */
  softPrompts?: SoftPromptConfig;
  /** Reason recorded in the weight routing manifest. */
  reason?: string;
};

export type SupervisorWeightFitResult = {
  fitted: boolean;
  packageId: string;
  adapters: readonly PackageAdapterEntry[];
  softPrompts?: SoftPromptConfig;
  releaseDigest: string;
  artifactPath?: string;
  reason?: string;
};

export type SupervisorWeightFitter = (args: {
  request: SupervisorWeightFitRequest;
  devFitCases: readonly { caseId: string; group: string; traces: readonly DevCaseExecutionTrace[] }[];
  folder: WritableFolderTarget;
}) => Promise<Omit<SupervisorWeightFitResult, 'artifactPath'>>;

export type ProjectDiagnostic = {
  file: string;
  line: number;
  code: string;
  message: string;
  recovery: string;
};

export type ProjectCheckSummary = {
  ok: boolean;
  sourceDigest: string;
  diagnostics: readonly ProjectDiagnostic[];
};

export type DevSuiteRunSummary = {
  runId: string;
  tier: 'screen' | 'full' | 'canary';
  splitProvenance: 'visible_dev';
  sourceDigest: string;
  kbDigest: string;
  compilationDigest: string;
  casesRun: number;
  passRate: number;
  devFitPassRate: number | null;
  devCanaryPassRate: number | null;
  silentFailureRate: number;
  criticalViolations: number;
  baselineTokensPerCase: number | null;
  servingCostMultiplier: number;
  meanModelCalls: number;
  meanTokens: number;
  cacheHits: number;
  cacheMisses: number;
  failureTaxonomy: Readonly<Record<string, number>>;
  perCase: readonly DevCaseRunOutcome[];
};

export type TraceInspectionReport = {
  runId: string;
  failingCaseIds: readonly string[];
  cases: readonly {
    caseId: string;
    group: string;
    partition: 'dev_fit' | 'dev_canary';
    passed: boolean;
    silentFailure: boolean;
    failureCategory?: string;
    diagnostic?: string;
    traces: readonly DevCaseExecutionTrace[];
  }[];
  perFunctionCost: readonly {
    functionName: string;
    calls: number;
    tokens: number;
    failures: number;
  }[];
  causalHint?: unknown;
};

export type LibrarianAction = 'SKIP' | 'ADD_NEW' | 'MERGE' | 'REPLACE';

export type KBCurateRequest = {
  action: LibrarianAction;
  scope: ExperienceScope;
  text: string;
  taskIds: readonly string[];
  kind?: 'success' | 'repair' | 'doc' | 'guidance';
  recordId?: string;
  targetRecordId?: string;
  siteId?: string;
  sourceGroup?: string;
};

export type KBCurateResult = {
  action: LibrarianAction;
  applied: boolean;
  recordId?: string;
  scope?: string;
  digest: string;
};

export interface SupervisorKBClient {
  readonly digest: string;
  retrieve(args: {
    query: string;
    scopes: readonly ExperienceScope[];
    excludeTasks?: readonly string[];
    excludeSourceGroups?: readonly string[];
    topK?: number;
  }): Promise<readonly (RetrievedExperience & { uses?: number; observedLift?: number | null })[]>;
  curate(req: KBCurateRequest): Promise<KBCurateResult>;
  recordOutcome(args: {
    entries: readonly [ExperienceScope, string][];
    reward: number;
    baselineReward?: number;
  }): Promise<{ updated: number; digest: string }>;
  commit(options?: { promoteToParent?: boolean }): Promise<{ committed: boolean; applied: number }>;
  rollback(): Promise<{ rolledBack: boolean; discarded: number }>;
  savepoint?(name?: string): Promise<{ savepoint: string; digest: string }>;
  rollbackToSavepoint?(savepoint: string): Promise<{ rolledBack: boolean; discarded: number; digest: string }>;
  snapshotEntries?(): Promise<readonly RetrievedExperience[]>;
}

/**
 * Deterministic source-group partition of visible dev cases into `dev_fit` and `dev_canary`.
 * Keeps whole source groups intact so KB edits and crisp fast-paths are checked on unseen dev groups.
 */
export function splitDevFitAndCanary<T extends SupervisorDevCase>(
  cases: readonly T[],
  canaryFraction = 0.3,
): { devFit: T[]; devCanary: T[] } {
  if (!(canaryFraction > 0 && canaryFraction < 1)) {
    throw new Error('Choose a canary fraction strictly between zero and one.');
  }
  const ids = new Set<string>();
  for (const row of cases) {
    if (row.split !== undefined && row.split !== 'dev' && row.split !== 'dev_pool') {
      throw new Error(`Supervisor workbench refuses non-dev split "${row.split}" on case "${row.id}".`);
    }
    if (!row.id?.trim() || ids.has(row.id) || !row.group?.trim() || row.group !== row.group.trim()) {
      throw new Error('Supply unique development case IDs and nonempty, trimmed source groups.');
    }
    ids.add(row.id);
  }
  const groups = [...new Set(cases.map(row => row.group))].sort();
  if (groups.length < 2) {
    throw new Error('Supply at least two independent source groups for development and canary checks.');
  }
  const targetCanaryGroups = Math.max(1, Math.min(groups.length - 1, Math.round(groups.length * canaryFraction)));
  const canaryGroups = new Set(groups.slice(groups.length - targetCanaryGroups));
  const devFit: T[] = [];
  const devCanary: T[] = [];
  for (const row of cases) {
    if (canaryGroups.has(row.group)) devCanary.push(row);
    else devFit.push(row);
  }
  return { devFit, devCanary };
}

/** Built-in Layer-1 in-memory transactional KB (zero Neuralese dependency; enforces identical scope/exclude_tasks rules). */
export function createLocalTransactionalKB(options: {
  allowSharedScopeWrites?: boolean;
  requireTaskIds?: boolean;
  seedEntries?: readonly RetrievedExperience[];
} = {}): SupervisorKBClient {
  type Stored = RetrievedExperience & { uses: number; liftSum: number; sourceGroups?: readonly string[] };
  const allowShared = options.allowSharedScopeWrites ?? false;
  const requireTasks = options.requireTaskIds ?? true;
  const cloneStored = (v: Stored): Stored => ({
    ...v,
    taskIds: [...v.taskIds],
    ...(v.sourceGroups ? { sourceGroups: [...v.sourceGroups] } : {}),
  });
  const cloneMap = (src: Map<string, Stored>): Map<string, Stored> =>
    new Map<string, Stored>([...src.entries()].map(([k, v]) => [k, cloneStored(v)]));

  const initial = new Map<string, Stored>();
  for (const item of options.seedEntries ?? []) {
    initial.set(`${item.scope}::${item.recordId}`, { ...item, taskIds: [...item.taskIds], uses: 0, liftSum: 0 });
  }
  let working = cloneMap(initial);
  let edits = 0;
  let savepointSeq = 0;
  const savepoints = new Map<string, { order: number; entries: Map<string, Stored>; edits: number }>();

  const computeDigest = () =>
    fingerprint(
      [...working.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, v.text, v.kind, v.taskIds, v.sourceGroups ?? [], v.uses, v.liftSum]),
    );

  const tokensOf = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9_]+/).filter((t) => t.length >= 2));
  const sim = (a: string, b: string) => {
    const sa = tokensOf(a);
    const sb = tokensOf(b);
    if (!sa.size || !sb.size) return 0;
    let inter = 0;
    for (const t of sa) if (sb.has(t)) inter++;
    return inter / Math.sqrt(sa.size * sb.size);
  };

  return {
    get digest() {
      return computeDigest();
    },
    async retrieve({ query, scopes, excludeTasks = [], excludeSourceGroups = [], topK = 8 }) {
      const scopeSet = new Set<string>(scopes);
      const excluded = new Set(excludeTasks);
      const excludedGroups = new Set(excludeSourceGroups.filter(Boolean));
      const scored: Array<RetrievedExperience & { uses: number; observedLift: number | null }> = [];
      for (const item of working.values()) {
        if (!scopeSet.has(item.scope)) continue;
        if (item.taskIds.some((id) => excluded.has(id))) continue;
        if (excludedGroups.size && item.sourceGroups?.some((g) => excludedGroups.has(g))) continue;
        const similarity = sim(query, item.text);
        scored.push({
          recordId: item.recordId,
          scope: item.scope,
          kind: item.kind,
          text: item.text,
          taskIds: [...item.taskIds],
          ...(item.compactedStateId !== undefined ? { compactedStateId: item.compactedStateId } : {}),
          similarity,
          weight: Math.max(0.1, similarity),
          uses: item.uses,
          observedLift: item.uses > 0 ? item.liftSum / item.uses : null,
        });
      }
      scored.sort((a, b) => b.similarity - a.similarity || a.recordId.localeCompare(b.recordId));
      return scored.slice(0, topK);
    },
    async curate(req) {
      if (req.action === 'SKIP') return { action: 'SKIP', applied: false, digest: computeDigest() };
      if (!allowShared && (req.scope === 'natlang:global' || req.scope.startsWith('group:'))) {
        throw new Error(
          `Refusing unconfirmed write to shared scope "${req.scope}" in ephemeral KB; write to repo:<sha> or fn:<siteId> first.`,
        );
      }
      const cleanTasks = [...new Set(req.taskIds.map((t) => t.trim()).filter(Boolean))].sort();
      if (requireTasks && !cleanTasks.length) {
        throw new Error('Supervisor KB entries must carry non-empty taskIds for pre-retrieval exclude_tasks hygiene.');
      }
      const cleanText = req.text.trim();
      if (!cleanText) throw new Error('KB lesson text must be non-empty.');
      const cleanGroup = req.sourceGroup?.trim() ? [req.sourceGroup.trim()] : [];
      const rid =
        req.action === 'ADD_NEW'
          ? (req.recordId ?? `kb-${fingerprint({ scope: req.scope, text: cleanText }).slice(0, 12)}`)
          : (req.targetRecordId ?? req.recordId ?? '');
      if (!rid) throw new Error(`${req.action} requires targetRecordId.`);
      const key = `${req.scope}::${rid}`;
      const existing = working.get(key);
      if (req.action === 'ADD_NEW' && existing) throw new Error('Record already exists. Use MERGE or REPLACE.');
      if (req.action !== 'ADD_NEW' && !existing) throw new Error('Select an existing record in this scope.');
      if (existing) {
        const mergedGroups = [...new Set([...(existing.sourceGroups ?? []), ...cleanGroup])].sort();
        working.set(key, {
          ...existing,
          text: req.action === 'MERGE' ? `${existing.text}\n${cleanText}` : cleanText,
          taskIds: [...new Set([...existing.taskIds, ...cleanTasks])].sort(),
          ...(mergedGroups.length ? { sourceGroups: mergedGroups } : {}),
        });
      } else {
        working.set(key, {
          recordId: rid,
          scope: req.scope,
          kind: req.kind ?? 'repair',
          text: cleanText,
          taskIds: cleanTasks,
          ...(cleanGroup.length ? { sourceGroups: cleanGroup } : {}),
          similarity: 1,
          weight: 1,
          uses: 0,
          liftSum: 0,
        });
      }
      edits++;
      return { action: req.action, applied: true, recordId: rid, scope: req.scope, digest: computeDigest() };
    },
    async recordOutcome({ entries, reward, baselineReward = 0 }) {
      const lift = reward - baselineReward;
      let updated = 0;
      for (const [scope, rid] of entries) {
        const item = working.get(`${scope}::${rid}`);
        if (!item) continue;
        item.uses += 1;
        item.liftSum += lift;
        updated++;
      }
      return { updated, digest: computeDigest() };
    },
    async savepoint(name?: string) {
      const order = ++savepointSeq;
      const savepoint = name?.trim() || `sp-${order}`;
      savepoints.set(savepoint, { order, entries: cloneMap(working), edits });
      return { savepoint, digest: computeDigest() };
    },
    async rollbackToSavepoint(savepoint: string) {
      const target = savepoints.get(savepoint);
      if (!target) {
        throw new Error(`Unknown KB savepoint "${savepoint}".`);
      }
      const discarded = Math.max(0, edits - target.edits);
      working = cloneMap(target.entries);
      edits = target.edits;
      for (const [name, sp] of savepoints.entries()) {
        if (sp.order >= target.order) savepoints.delete(name);
      }
      return { rolledBack: true, discarded, digest: computeDigest() };
    },
    async snapshotEntries() {
      return [...working.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, item]) => ({
          recordId: item.recordId,
          scope: item.scope,
          kind: item.kind,
          text: item.text,
          taskIds: [...item.taskIds],
          ...(item.compactedStateId !== undefined ? { compactedStateId: item.compactedStateId } : {}),
          similarity: item.similarity,
          weight: item.weight,
        }));
    },
    async commit() {
      initial.clear();
      for (const [k, v] of working.entries()) initial.set(k, cloneStored(v));
      savepoints.clear();
      const applied = edits;
      edits = 0;
      return { committed: true, applied };
    },
    async rollback() {
      working = cloneMap(initial);
      savepoints.clear();
      const discarded = edits;
      edits = 0;
      return { rolledBack: true, discarded };
    },
  };
}

/** HTTP client bridging `ts-host` supervisor workbench to `KBOverlayHTTPServer` (`kb_overlay.py`). */
export function createHttpKBOverlayClient(baseUrl: string): SupervisorKBClient {
  const root = baseUrl.replace(/\/$/, '');
  let lastDigest = 'remote-init';
  async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const resp = await fetch(`${root}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const parsed = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok) throw new Error(String(parsed.error ?? `KB bridge HTTP ${resp.status}`));
    if (typeof parsed.digest === 'string') lastDigest = parsed.digest;
    return parsed as T;
  }
  return {
    get digest() {
      return lastDigest;
    },
    async retrieve({ query, scopes, excludeTasks = [], excludeSourceGroups = [], topK = 8 }) {
      const res = await post<{ entries: (RetrievedExperience & { uses?: number; observedLift?: number | null })[] }>(
        '/v1/kb/retrieve',
        { query, scopes, excludeTasks, ...(excludeSourceGroups.length ? { excludeSourceGroups } : {}), topK },
      );
      return res.entries;
    },
    curate(req) {
      return post<KBCurateResult>('/v1/kb/curate', req);
    },
    recordOutcome({ entries, reward, baselineReward = 0 }) {
      return post<{ updated: number; digest: string }>('/v1/kb/outcome', { entries, reward, baselineReward });
    },
    savepoint(name?: string) {
      return post<{ savepoint: string; digest: string }>('/v1/kb/savepoint', name ? { name } : {});
    },
    rollbackToSavepoint(savepoint: string) {
      return post<{ rolledBack: boolean; discarded: number; digest: string }>('/v1/kb/rollback-savepoint', { savepoint });
    },
    async snapshotEntries() {
      const res = await post<{ entries: RetrievedExperience[] }>('/v1/kb/entries', {});
      return res.entries;
    },
    commit(options) {
      return post<{ committed: boolean; applied: number }>('/v1/kb/commit', {
        promoteToParent: options?.promoteToParent ?? true,
      });
    },
    rollback() {
      return post<{ rolledBack: boolean; discarded: number }>('/v1/kb/rollback', {});
    },
  };
}

function diagnosticRecoveryHint(code: string, message: string): string {
  if (/TS2835|TS2834/i.test(code) || /need explicit file extensions/i.test(message)) {
    return 'Add explicit .js extensions to relative TypeScript imports (NodeNext ESM requires e.g. "./helper.js").';
  }
  if (code === 'missing-export' || code === 'non-callable-export') {
    return 'Export the required entry function from the configured entry module and re-run checkProject.';
  }
  if (/while|do\b/i.test(message)) return 'Replace unbounded while/do loops with iterateOn(...) or a bounded array method.';
  if (/import|module|checked core/i.test(message)) return 'Import only relative project files (with .js extensions for .ts files) or declared @natlang/* modules.';
  if (/signature|external entry/i.test(message)) return 'Restore the pinned exported entry function signature required by the host contract.';
  if (/skill/i.test(code) || /SKILL\.md/i.test(message)) return 'Fix the SKILL.md frontmatter (name, description, valid natlang.scope types) and re-check.';
  if (/type|assignable/i.test(message)) return 'Align the TypeScript and .nl frontmatter argument/return types and re-run checkProject.';
  return 'Inspect the referenced file and line, fix the reported error, and re-run checkProject.';
}

export type SupervisorWorkbenchOptions<I = unknown, E = unknown> = {
  devCases: readonly SupervisorDevCase<I, E>[];
  executorId: string;
  baselineTokensPerCase?: number;
  canaryFraction?: number;
  /** Runs compiler/type/skill/signature checks on a proposed `FolderSnapshot` (wraps `SourceEvaluator.check`). */
  checkFolder: (folder: FolderSnapshot) => Promise<{ ok: boolean; diagnostics: readonly { file?: string; line?: number; code?: string; message: string }[] }>;
  /** Executes one visible dev case against the candidate codebase snapshot and returns structured outcome + traces. */
  executeDevCase: (args: {
    folder: FolderSnapshot;
    testCase: SupervisorDevCase<I, E>;
    partition: 'dev_fit' | 'dev_canary';
    kb: SupervisorKBClient;
  }) => Promise<Omit<DevCaseRunOutcome, 'caseId' | 'group' | 'partition'>>;
  /** Optional causal diagnosis hook (wraps `diagnoseCausal`). */
  diagnoseCausal?: (failingCaseIds: readonly string[]) => Promise<unknown>;
  /** Optional KB client (defaults to Layer-1 local transactional KB; pass `createHttpKBOverlayClient(url)` for Layer-2 `ScopedExperienceKB`). */
  kb?: SupervisorKBClient;
  /** Optional weight-fitting callback registered as `compile.fitWeights` (receives strictly `dev_fit` traces). */
  fitWeights?: SupervisorWeightFitter;
};

export function createSupervisorWorkbench<I = unknown, E = unknown>(options: SupervisorWorkbenchOptions<I, E>) {
  const { devFit, devCanary } = splitDevFitAndCanary(options.devCases, options.canaryFraction ?? 0.3);
  const allPartitioned = [
    ...devFit.map((c) => ({ testCase: c, partition: 'dev_fit' as const })),
    ...devCanary.map((c) => ({ testCase: c, partition: 'dev_canary' as const })),
  ];
  const kb = options.kb ?? createLocalTransactionalKB();
  const ledger = new ParetoLedger();
  const cache = new Map<string, DevCaseRunOutcome>();
  const runs = new Map<string, DevSuiteRunSummary>();
  let compilationArtifacts: Record<string, string> = {};
  const lastFailedIds = new Set<string>();
  let runSeq = 0;
  let pinnedBaselineTokens: number | null =
    options.baselineTokensPerCase !== undefined && Number.isFinite(options.baselineTokensPerCase) && options.baselineTokensPerCase > 0
      ? options.baselineTokensPerCase
      : null;

  const compilationDigest = () => fingerprint(compilationArtifacts);

  async function checkProject(folder: FolderSnapshot): Promise<ProjectCheckSummary> {
    const raw = await options.checkFolder(folder);
    const diagnostics: ProjectDiagnostic[] = raw.diagnostics.map((d) => ({
      file: d.file ?? '',
      line: d.line ?? 0,
      code: d.code ?? 'check-error',
      message: d.message,
      recovery: diagnosticRecoveryHint(d.code ?? '', d.message),
    }));
    return { ok: raw.ok && diagnostics.length === 0, sourceDigest: folder.digest, diagnostics };
  }

  async function runDevSuite(
    folder: FolderSnapshot,
    opts: {
      tier?: 'screen' | 'full' | 'canary';
      caseIds?: readonly string[];
      label?: string;
      interventionKind?: InterventionKind;
      frontierCallsSpent?: number;
    } = {},
  ): Promise<DevSuiteRunSummary> {
    const tier = opts.tier ?? 'full';
    if (tier !== 'screen' && tier !== 'full' && tier !== 'canary') {
      throw new Error(`Invalid dev suite tier "${String(tier)}". Choose one of: "screen", "full", "canary".`);
    }
    const curKbDigest = kb.digest;
    const curCompDigest = compilationDigest();
    let selected = allPartitioned;
    if (opts.caseIds !== undefined) {
      const wanted = new Set(opts.caseIds);
      selected = allPartitioned.filter((item) => wanted.has(item.testCase.id));
      if (!wanted.size || selected.length !== wanted.size || wanted.size !== opts.caseIds.length) {
        throw new Error('Select distinct, known development case IDs.');
      }
      if (tier === 'canary' && selected.some(item => item.partition !== 'dev_canary')) {
        throw new Error('Select only canary cases for a canary run.');
      }
    } else if (tier === 'canary') {
      selected = allPartitioned.filter((item) => item.partition === 'dev_canary');
    } else if (tier === 'screen') {
      if (lastFailedIds.size > 0) {
        // Two-tier screening: previously failing cases + dev_canary slice.
        selected = allPartitioned.filter(
          (item) => lastFailedIds.has(item.testCase.id) || item.partition === 'dev_canary',
        );
      } else if (devFit.length > 1) {
        // Initial / all-passing screen: compact slice (1 representative dev_fit case + dev_canary).
        const sampleFitId = devFit[0]!.id;
        selected = allPartitioned.filter(
          (item) => item.testCase.id === sampleFitId || item.partition === 'dev_canary',
        );
      }
    }

    let cacheHits = 0;
    let cacheMisses = 0;
    const perCase: DevCaseRunOutcome[] = [];
    for (const { testCase, partition } of selected) {
      const cacheKey = fingerprint({
        program: folder.digest,
        kb: curKbDigest,
        comp: curCompDigest,
        testCase,
        partition,
        executor: options.executorId,
      });
      const cached = cache.get(cacheKey);
      if (cached) {
        cacheHits++;
        perCase.push(cached);
        continue;
      }
      cacheMisses++;
      const res = await options.executeDevCase({ folder, testCase, partition, kb });
      const row: DevCaseRunOutcome = {
        ...res,
        caseId: testCase.id,
        group: testCase.group,
        partition,
      };
      if (!row.timedOut) cache.set(cacheKey, row);
      perCase.push(row);
    }

    for (const row of perCase) {
      if (row.passed) lastFailedIds.delete(row.caseId);
      else lastFailedIds.add(row.caseId);
    }
    const n = Math.max(1, perCase.length);
    const passRate = perCase.filter((r) => r.passed).length / n;
    const fitRows = perCase.filter((r) => r.partition === 'dev_fit');
    const canaryRows = perCase.filter((r) => r.partition === 'dev_canary');
    const devFitPassRate = fitRows.length ? fitRows.filter((r) => r.passed).length / fitRows.length : null;
    const devCanaryPassRate = canaryRows.length ? canaryRows.filter((r) => r.passed).length / canaryRows.length : null;
    const silentFailureRate = perCase.filter((r) => r.silentFailure).length / n;
    const criticalViolations = perCase.filter((r) => r.criticalViolation).length;
    const meanModelCalls = perCase.reduce((s, r) => s + r.modelCalls, 0) / n;
    const meanTokens = perCase.reduce((s, r) => s + r.tokens, 0) / n;
    if (pinnedBaselineTokens === null && tier === 'full' && selected.length === allPartitioned.length && meanTokens > 0) {
      pinnedBaselineTokens = meanTokens;
    }
    const servingCostMultiplier =
      pinnedBaselineTokens !== null
        ? meanTokens / Math.max(1, pinnedBaselineTokens)
        : meanTokens > 0
          ? 1
          : 0;
    const failureTaxonomy: Record<string, number> = {};
    for (const r of perCase) {
      if (!r.passed && r.failureCategory) {
        failureTaxonomy[r.failureCategory] = (failureTaxonomy[r.failureCategory] ?? 0) + 1;
      }
    }

    const runId = `dev-run-${++runSeq}`;
    const summary: DevSuiteRunSummary = {
      runId,
      tier,
      splitProvenance: 'visible_dev',
      sourceDigest: folder.digest,
      kbDigest: curKbDigest,
      compilationDigest: curCompDigest,
      casesRun: perCase.length,
      passRate,
      devFitPassRate,
      devCanaryPassRate,
      silentFailureRate,
      criticalViolations,
      baselineTokensPerCase: pinnedBaselineTokens,
      servingCostMultiplier,
      meanModelCalls,
      meanTokens,
      cacheHits,
      cacheMisses,
      failureTaxonomy,
      perCase,
    };
    runs.set(runId, summary);

    if (tier === 'full' && selected.length === allPartitioned.length) {
      const evalCases: EvaluationCase[] = perCase.map((r) => ({
        id: r.caseId,
        group: r.group,
        split: 'validation',
        input: null,
      }));
      const evalResults: EvaluationResult[] = perCase.map((r) => ({
        id: `${runId}:${r.caseId}`,
        caseId: r.caseId,
        split: 'validation',
        status: 'scored',
        quality: r.passed ? 1 : 0,
        gates: { noCriticalViolation: !r.criticalViolation, noSilentFailure: !r.silentFailure },
        metrics: { tokens: r.tokens },
        feedback: r.diagnostic ?? '',
        outcome: r.timedOut
          ? { kind: 'threw', error: { name: 'TimeoutError', message: r.diagnostic ?? 'timed out' } }
          : { kind: 'returned', value: null },
        coverage: [],
        usage: { modelCalls: r.modelCalls, inputTokens: r.tokens, outputTokens: 0, cost: null },
        latencyMs: r.latencyMs,
        traces: [],
      }));
      const batch: EvaluationBatch = {
        results: evalResults,
        quality: passRate,
        gatesPassed: criticalViolations === 0,
        digest: fingerprint({ runId, sourceDigest: folder.digest, kb: curKbDigest, comp: curCompDigest }),
      };
      ledger.record({
        id: `${runId}:${folder.digest.slice(0, 8)}`,
        label: opts.label ?? runId,
        interventionKind: opts.interventionKind ?? (ledger.snapshot().length === 0 ? 'baseline' : 'structural'),
        batch,
        cases: evalCases,
        examplesCount: perCase.length,
        frontierCallsSpent: opts.frontierCallsSpent ?? 0,
        meta: {
          splitProvenance: 'visible_dev',
          devFitCount: devFit.length,
          devCanaryCount: devCanary.length,
          baselineTokensPerCase: pinnedBaselineTokens,
          silentFailureRate,
          criticalViolations,
          servingCostMultiplier,
        },
      });
    }
    return summary;
  }

  async function inspectTrace(
    runId: string,
    opts: { onlyFailures?: boolean; caseIds?: readonly string[]; runCausal?: boolean } = {},
  ): Promise<TraceInspectionReport> {
    const run = runs.get(runId);
    if (!run) throw new Error(`Unknown dev runId "${runId}"; call runDevSuite first.`);
    const wanted = opts.caseIds?.length ? new Set(opts.caseIds) : null;
    const rows = run.perCase.filter((r) => {
      if (wanted) return wanted.has(r.caseId);
      return opts.onlyFailures === false ? true : !r.passed;
    });
    const fnStats = new Map<string, { calls: number; tokens: number; failures: number }>();
    for (const row of rows) {
      for (const tr of row.traces ?? []) {
        const cur = fnStats.get(tr.functionName) ?? { calls: 0, tokens: 0, failures: 0 };
        cur.calls += tr.modelCalls ?? 1;
        cur.tokens += tr.tokens ?? 0;
        if (!row.passed || tr.error) cur.failures += 1;
        fnStats.set(tr.functionName, cur);
      }
    }
    const failingCaseIds = rows.filter((r) => !r.passed).map((r) => r.caseId);
    const causalHint =
      opts.runCausal && options.diagnoseCausal && failingCaseIds.length
        ? await options.diagnoseCausal(failingCaseIds)
        : undefined;
    return {
      runId,
      failingCaseIds,
      cases: rows.map((r) => ({
        caseId: r.caseId,
        group: r.group,
        partition: r.partition,
        passed: r.passed,
        silentFailure: r.silentFailure,
        failureCategory: r.failureCategory,
        diagnostic: r.diagnostic,
        traces: r.traces ?? [],
      })),
      perFunctionCost: [...fnStats.entries()]
        .map(([functionName, s]) => ({ functionName, ...s }))
        .sort((a, b) => b.tokens - a.tokens || b.calls - a.calls),
      ...(causalHint !== undefined ? { causalHint } : {}),
    };
  }

  const compile = {
    compileDecision(
      folder: WritableFolderTarget,
      opts: {
        siteId: string;
        labels: readonly string[];
        calibrationSamples: readonly DecisionCalibrationSample[];
        fastThreshold?: number;
        riskThresholds?: Readonly<Record<string, number>>;
      },
    ): PersistedDecisionCompileResult {
      const res = compileAndPersistDecisionArtifact(folder, opts);
      compilationArtifacts = { ...compilationArtifacts, [res.artifactPath]: res.digest };
      return res;
    },
    async promoteCrisp<A extends unknown[], R>(
      folder: WritableFolderTarget,
      opts: {
        siteId: string;
        sourceCode: string;
        crispFn?: CrispFastPathFn<A, R>;
        devFit: readonly CrispTraceCase<A, R>[];
        devCanary: readonly CrispTraceCase<A, R>[];
        minCoverage?: number;
        ensures?: (value: R, args: A) => boolean | Promise<boolean>;
      },
    ): Promise<PersistedCrispPromoteResult> {
      for (const [cases, traces] of [[devFit, opts.devFit], [devCanary, opts.devCanary]] as const) {
        const ids = new Set(cases.map(c => c.id));
        if (!traces.length || traces.some(trace => !ids.has(trace.id))) {
          throw new Error('Use traces from the assigned development and canary partitions.');
        }
      }
      const res = await verifyAndPersistCrispFastPath(folder, opts);
      if (res.promoted && res.manifestPath) {
        compilationArtifacts = {
          ...compilationArtifacts,
          [res.manifestPath]: res.digest,
          ...(res.modulePath ? { [res.modulePath]: res.sourceDigest ?? res.digest } : {}),
        };
      }
      return res;
    },
    async fitWeights(
      folder: WritableFolderTarget,
      opts: SupervisorWeightFitRequest = {},
    ): Promise<SupervisorWeightFitResult> {
      if (!options.fitWeights) {
        throw new Error(
          'Weight fitting is not configured for this supervisor run; pass `fitWeights` or `tuneOptions` to supervise.',
        );
      }
      const sourceRun = opts.runId ? runs.get(opts.runId) : [...runs.values()].at(-1);
      if (opts.runId && !sourceRun) {
        throw new Error(`Unknown dev runId "${opts.runId}"; call runDevSuite first.`);
      }
      // Strictly isolate dev_fit traces from dev_canary so canary stays unseen for regression checking.
      const devFitCases = (sourceRun?.perCase ?? [])
        .filter((r) => r.partition === 'dev_fit')
        .map((r) => ({ caseId: r.caseId, group: r.group, traces: r.traces ?? [] }));
      const raw = await options.fitWeights({ request: opts, devFitCases, folder });
      const packageId = raw.packageId?.trim() || opts.packageId?.trim() || 'default';
      if (!raw.fitted) {
        return { ...raw, packageId };
      }
      const artifactPath = `.natlang/weights/${packageId.replace(/[^A-Za-z0-9_.-]/g, '_')}.routing.json`;
      const routingPayload = {
        schema: 'natlang.package-moe-routing/1',
        packageId,
        adapters: raw.adapters,
        ...(raw.softPrompts ? { softPrompts: raw.softPrompts } : {}),
        ...(opts.sites?.length ? { sites: [...opts.sites] } : {}),
        releaseDigest: raw.releaseDigest,
        ...(opts.reason ? { reason: opts.reason } : {}),
      };
      const serialized = `${JSON.stringify(routingPayload, null, 2)}\n`;
      if (typeof (folder as { writeText?: (p: string, t: string) => void }).writeText === 'function') {
        (folder as { writeText: (p: string, t: string) => void }).writeText(artifactPath, serialized);
      } else if ((folder as { folder?: Folder }).folder) {
        (folder as { folder: Folder }).folder.writeText(artifactPath, serialized);
      }
      const digest = fingerprint(routingPayload);
      compilationArtifacts = { ...compilationArtifacts, [artifactPath]: digest };
      return {
        ...raw,
        packageId,
        artifactPath,
      };
    },
    artifacts(): Readonly<Record<string, string>> {
      return { ...compilationArtifacts };
    },
    paretoDiff() {
      return {
        entries: ledger.snapshot(),
        frontier: ledger.frontier(),
        table: ledger.formatTable(),
      };
    },
  };

  return {
    partitions: { devFitCount: devFit.length, devCanaryCount: devCanary.length },
    checkProject,
    runDevSuite,
    inspectTrace,
    kb,
    compile,
  };
}

/** Canonical NatLang-native supervisor directory-reducer instructions over the 5-verb workbench. */
export const SUPERVISOR_REDUCER_NL = `---
kind: directory-reducer
args:
  brief: string
returns: { summary: string; devPassRate: number; devCanaryPassRate: number }
---
Author and adapt a clean multi-file NatLang codebase in this folder that solves the recurring job in \`brief\` accurately and cheaply on the local executor.

1. Read relevant authoring and adaptation skills on demand via \`read_code("skills.natlang-authoring")\`, \`read_code("skills.natlang-integration")\`, and \`read_code("skills.natlang-adaptation")\`, and call \`inspectProject(folder)\` for a one-call map of \`.nl\` functions, TypeScript modules, idiom warnings, compiled artifacts, and KB lessons.
2. Build a typed NatLang decomposition proportional to the job's real complexity (use \`scaffoldFunction({ path, description, args, returns, readout?, instructions }, folder)\` for clean \`.nl\` front matter): put exact arithmetic, joins, state/DB/file services, and hard policy invariants in TypeScript modules; put semantic judgments in narrow \`.nl\` functions with explicit types, \`Untrusted<T>\` boundaries, and \`readout: decision\` where finite. For multi-stage, stateful, or lazy-data workflows, decompose cleanly across multiple \`.nl\` functions (multi-turn \`budget:\` / \`uses:\` functions bound to typed runtime services for lazy inspection, companion callable folders for delegation, \`Folder\` / \`SKILL.md\` for durable state or domain procedures, and \`ensures:\` or crisp-verifier-gated repair loops to prevent critical violations) rather than collapsing into a single monolithic prompt wrapper.
3. Verify every edit with \`checkProject(folder)\` before running examples (use explicit \`.js\` extensions on relative TypeScript imports for NodeNext ESM). Use \`delete_file\` to remove obsolete files during structural refactors.
4. Run \`runDevSuite({ tier: 'screen' | 'full' | 'canary', caseIds?, label? }, folder)\` (starting with \`tier: 'screen'\` after edits, then \`tier: 'full'\`) and inspect failures with \`inspectTrace(runId, { onlyFailures?, caseIds?, runCausal? })\` to pinpoint causal functions, silent failures, and high-cost calls.
5. Follow Solve -> Absorb -> Compress:
   - Use \`kb.retrieve(...)\` and \`kb.curateWithCanaryGuard({ action, scope, text, taskIds, recordId?, targetRecordId?, siteId?, sourceGroup? }, folder)\` (ADD_NEW / MERGE / REPLACE / SKIP) only for generalizable contrastive lessons tagged to \`repo:\` / \`fn:<siteId>\` scopes. Each edit takes a savepoint and rolls back only that edit if \`dev_canary\` regresses; use \`kb.graduate({ recordId, functionFile, skillName }, folder)\` to promote a proven lesson into a readable \`SKILL.md\`.
   - Use \`compile.compileDecisionFromRun(runId, { siteId }, folder)\` (or \`compile.compileDecision\`) to calibrate finite decisions, \`compile.promoteCrispFromRun(runId, { siteId, sourceCode }, folder)\` (or \`compile.promoteCrisp\`) to promote verified 0-FP guarded crisp fast paths over disjoint \`dev_fit\` + \`dev_canary\` traces, and \`compile.fitWeights({ packageId?, sites?, runId?, loraRank? }, folder)\` to fit per-package LoRA / soft-prompt weights when configured.
6. Return the final summary with measured \`devPassRate\` and \`devCanaryPassRate\` once \`checkProject(folder)\` passes and the Pareto tradeoff is strong.
`;
