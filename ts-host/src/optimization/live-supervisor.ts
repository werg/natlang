/**
 * Live runner connecting the compact 5-verb In-NatLang Supervisor Workbench directly to a real
 * multi-file NatLang application (`compileVirtualProject`, NodeNext CLI-aligned checks, live
 * executor runtime with turn+decision metering and per-site KB injection, per-edit savepoint
 * canary-guarded KB curation, artifact-persisting compilation, and shipped skill binding).
 */
import ts from 'typescript';
import { fingerprint } from '../adaptation/identity.js';
import { createNatlangCompilerHost } from '../compiler/host.js';
import { INTRINSICS_FILE, STD_MODULE_FILE, SURFACE_MODULE_FILE } from '../compiler/intrinsics.js';
import { checkConstrainedSource } from '../compiler/policy.js';
import { compileProject } from '../compiler/project.js';
import { exportedSignature } from '../improvement/source-policy.js';
import { sourceFiles } from '../improvement/host.js';
import {
  formatStageADemonstrationsWithApplied,
  type ExperienceScope,
  type RetrievedExperience,
} from '../memory/experience-kb.js';
import { decisionDeclined, softmax } from '../native/decision.js';
import type { Folder, FolderHandle, FolderSnapshot } from '../native/scoped-fs.js';
import * as nodeRuntime from '../platform/node.js';
import { compileVirtualProject, createNatlangRuntime } from '../platform/node.js';
import { decisionUsage } from '../protocol/decision-usage.js';
import type { DecisionRequest, DecisionScores, ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import { defineNatlang } from '../runtime/callable.js';
import { Context, rebind } from '../runtime/contexts.js';
import { wrapDecisionScorer, wrapDriver } from '../runtime/driver.js';
import type { ModelDriver } from '../runtime/runtime.js';
import { virtualProjectFiles } from '../runtime/virtual-project.js';
import {
  loadShippedAuthoringSkillFiles,
  SHIPPED_AUTHORING_SKILLS,
  withBoundSkillFiles,
} from '../skills/node.js';
import { loadSkills, memorySkillSource } from '../skills/registry.js';
import { loadCompiledArtifactsFromFiles } from '../runtime/compiled-artifacts.js';
import { scoreCompiledDecision } from '../tune/decision-compile.js';
import type { CrispTraceCase } from '../tune/crisp-promote.js';
import type { DecisionCalibrationSample } from '../tune/decision-compile.js';
import { filterExperiencesForSite, inferSiteIdFromRequest, injectSystemAddendum } from './methods.js';
import {
  PerCallPackageAdapterRouter,
  wrapDriverWithPackageMoERouting,
  type PackageMoERoute,
  type SoftPromptConfig,
} from '../calls/moe-routing.js';
import {
  createHttpKBOverlayClient,
  createLocalTransactionalKB,
  createSupervisorWorkbench,
  SUPERVISOR_REDUCER_NL,
  type DevCaseExecutionTrace,
  type DevCaseRunOutcome,
  type KBCurateRequest,
  type ProjectCheckSummary,
  type SupervisorDevCase,
  type SupervisorKBClient,
  type SupervisorWeightFitRequest,
  type SupervisorWeightFitter,
} from './supervisor-workbench.js';
import { tuneProgram, type TuneOptions, type TuneReport } from '../tune/pipeline.js';

export type LiveCaseScoreInput<I = unknown, E = unknown> = {
  testCase: SupervisorDevCase<I, E>;
  output: unknown;
  error?: Error;
};

export type LiveCaseScoreOutput = {
  passed: boolean;
  silentFailure: boolean;
  criticalViolation?: boolean;
  timedOut?: boolean;
  failureCategory?: DevCaseRunOutcome['failureCategory'];
  diagnostic?: string;
};

export type LiveSupervisorOptions<I = unknown, E = unknown> = {
  /** Target transactional folder holding the real multi-file NatLang application. */
  folder: Folder;
  /** Public task brief shown to the supervisor reducer. */
  brief: string;
  /** Entry TypeScript module inside `folder` (e.g. `index.ts`). */
  entry: string;
  /** Exported function name inside `entry` (e.g. `run` or `triage`). */
  exportName: string;
  /** Optional pinned signature string (e.g. `triage(item: Record<string, unknown>): Promise<unknown>`). */
  pinnedSignature?: string;
  /** Visible development cases ONLY (internally partitioned into `dev_fit` and `dev_canary`). */
  devCases: readonly SupervisorDevCase<I, E>[];
  /** Deterministic oracle scoring one case execution. */
  scoreCase: (args: LiveCaseScoreInput<I, E>) => LiveCaseScoreOutput | Promise<LiveCaseScoreOutput>;
  /** Model driver for the supervisor directory reducer (e.g. GPT Terra or Inkling-2-Mini). */
  supervisorDriver: ModelDriver;
  /** Model driver for the local executor running the authored NatLang app on dev cases. */
  executorDriver: ModelDriver;
  executorId?: string;
  /** Optional pinned baseline token cost per case for `servingCostMultiplier`. */
  baselineTokensPerCase?: number;
  /** Optional causal diagnosis callback invoked by `inspectTrace(..., { runCausal: true })`. */
  diagnoseCausal?: (failingCaseIds: readonly string[]) => Promise<unknown>;
  /** Optional `KBOverlayHTTPServer` URL for Layer-2 `ScopedExperienceKB` (defaults to Layer-1 local KB). */
  kbServerUrl?: string;
  kb?: SupervisorKBClient;
  kbScopes?: readonly ExperienceScope[];
  /** Shipped authoring/adaptation skills bound via progressive disclosure (defaults to all 3). */
  skillNames?: readonly string[];
  skillsRoot?: string;
  /** Override the supervisor reducer `.nl` source (defaults to `SUPERVISOR_REDUCER_NL`). */
  reducerSource?: string;
  /** Whether to check constrained TypeScript subset (default true). */
  constrained?: boolean;
  /** Accept the proposal into `folder` when checks pass, no critical violations remain, and dev passes > 0 (default true). */
  acceptIfValid?: boolean;
  /** Optional native LoRA / soft-prompt tuning options automatically registered as `compile.fitWeights`. */
  tuneOptions?: TuneOptions;
  /** Optional override runner for `tuneOptions` (defaults to `tuneProgram`). */
  runTune?: (opts: TuneOptions) => Promise<TuneReport>;
  /** Optional custom weight-fitting callback registered as `compile.fitWeights`. */
  fitWeights?: SupervisorWeightFitter;
  /** Optional initial per-package MoE adapter routes attached to the local executor per call. */
  packageRoutes?: readonly PackageMoERoute[];
  /** Optional trained soft prompts attached to the local executor via normal API config (no env vars). */
  softPrompts?: SoftPromptConfig;
};

export type LiveSupervisorResult = {
  accepted: boolean;
  verifiedSuccess: boolean;
  value: unknown;
  changedPaths: readonly string[];
  finalCheck: ProjectCheckSummary;
  finalDevRun: Awaited<ReturnType<ReturnType<typeof createSupervisorWorkbench>['runDevSuite']>> | null;
  kbRollbacks: number;
  supervisorModelCalls: number;
  artifactDigests: Readonly<Record<string, string>>;
  pareto: ReturnType<ReturnType<typeof createSupervisorWorkbench>['compile']['paretoDiff']>;
};

function isTimeoutError(err: Error | undefined): boolean {
  if (!err) return false;
  const name = (err.name ?? '').toLowerCase();
  const code = String((err as { code?: unknown }).code ?? '').toLowerCase();
  const msg = (err.message ?? '').toLowerCase();
  return (
    name.includes('timeout') ||
    name === 'aborterror' ||
    code === 'etimedout' ||
    code === 'err_timeout' ||
    /\b(timed?\s*out|timeout|deadline exceeded)\b/i.test(msg)
  );
}

function sanitizeTraceValue(value: unknown, maxChars = 400, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > maxChars ? `${value.slice(0, maxChars)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 3) {
    try {
      const text = JSON.stringify(value);
      return text && text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
    } catch {
      return '[unserializable]';
    }
  }
  if (Array.isArray(value)) {
    const sliced = value.slice(0, 8).map((item) => sanitizeTraceValue(item, Math.max(80, Math.floor(maxChars / 2)), depth + 1));
    return value.length > 8 ? [...sliced, `…(+${value.length - 8} items)`] : sliced;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [k, v] of entries.slice(0, 12)) {
      out[k] = sanitizeTraceValue(v, Math.max(80, Math.floor(maxChars / 2)), depth + 1);
    }
    if (entries.length > 12) out.__truncatedKeys = entries.length - 12;
    return out;
  }
  return String(value).slice(0, maxChars);
}

function summarizeMessageInput(messages: readonly unknown[] | undefined): unknown {
  if (!Array.isArray(messages) || !messages.length) return undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as Record<string, unknown> | undefined;
    if (msg && msg.role !== 'system' && msg.content !== undefined) {
      return sanitizeTraceValue(msg.content, 300);
    }
  }
  const last = messages[messages.length - 1] as Record<string, unknown> | undefined;
  return last ? sanitizeTraceValue(last.content ?? last, 300) : undefined;
}

function messageTextLength(messages: readonly unknown[] | undefined): number {
  if (!Array.isArray(messages)) return 0;
  let chars = 0;
  for (const raw of messages) {
    const msg = raw as Record<string, unknown> | undefined;
    if (!msg) continue;
    if (typeof msg.content === 'string') {
      chars += msg.content.length;
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          chars += ((part as { text: string }).text).length;
        }
      }
    }
  }
  return chars;
}

/** Estimate tokens ONLY from model-facing text (never transport metadata or raw_response). */
function estimateTurnTokens(messages: readonly unknown[], reply: ModelTurn): number {
  let chars = messageTextLength(messages);
  if (typeof reply.text === 'string') chars += reply.text.length;
  if (typeof reply.reasoning === 'string') chars += reply.reasoning.length;
  if (Array.isArray(reply.calls) && reply.calls.length) {
    try {
      chars += JSON.stringify(reply.calls).length;
    } catch { /* ignore */ }
  }
  return Math.max(1, Math.round(chars / 4));
}

function estimateDecisionTokens(messages: readonly unknown[], options: readonly string[]): number {
  let chars = messageTextLength(messages);
  for (const opt of options) chars += opt.length;
  return Math.max(1, Math.round(chars / 4));
}

function isCallableType(type: ts.Type): boolean {
  if (type.getCallSignatures().length > 0) return true;
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return true;
  if (type.isUnion()) return type.types.some(isCallableType);
  if (type.isIntersection()) return type.types.some(isCallableType);
  return false;
}

/** Verify unconditionally that `entry` exports a callable symbol named `exportName` (even without `pinnedSignature`). */
function checkEntryCallableExport(
  files: Record<string, string>,
  declarations: Readonly<Record<string, string>>,
  entry: string,
  exportName: string,
): { file: string; line: number; code: string; message: string } | null {
  const root = '/project';
  const absEntry = entry.startsWith('/') ? entry : `${root}/${entry}`;
  const virtual = new Map<string, string>();
  if (!files['package.json']) {
    virtual.set(`${root}/package.json`, JSON.stringify({ type: 'module' }));
  }
  for (const [relPath, text] of Object.entries(files)) {
    const abs = relPath.startsWith('/') ? relPath : `${root}/${relPath}`;
    virtual.set(abs, text);
  }
  for (const [declPath, text] of Object.entries(declarations)) {
    const abs = declPath.startsWith('/') ? declPath : `${root}/${declPath}`;
    virtual.set(abs, text);
  }
  const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowArbitraryExtensions: true,
    paths: {
      '@natlang/node': [SURFACE_MODULE_FILE],
      '@natlang/browser': [SURFACE_MODULE_FILE],
      '@natlang/node/std': [STD_MODULE_FILE],
      '@natlang/browser/std': [STD_MODULE_FILE],
    },
  };
  const host = createNatlangCompilerHost({ options: compilerOptions, virtual, currentDirectory: root });
  const rootNames = [INTRINSICS_FILE, ...[...virtual.keys()].filter((p) => /\.m?ts$/.test(p) && !p.includes('/.natlang/'))];
  const program = ts.createProgram({ rootNames, options: compilerOptions, host });
  const sf = program.getSourceFile(absEntry);
  if (!sf) {
    return {
      file: entry,
      line: 1,
      code: 'missing-entry',
      message: `external entry ${entry} could not be parsed`,
    };
  }
  const checker = program.getTypeChecker();
  const modSym = checker.getSymbolAtLocation(sf);
  const exports = modSym ? checker.getExportsOfModule(modSym) : [];
  const expSym = exports.find((sym) => sym.getName() === exportName);
  if (!expSym) {
    return {
      file: entry,
      line: 1,
      code: 'missing-export',
      message: `entry ${entry} does not export callable "${exportName}"`,
    };
  }
  const decl = expSym.valueDeclaration ?? expSym.declarations?.[0] ?? sf;
  const type = checker.getTypeOfSymbolAtLocation(expSym, decl);
  if (!isCallableType(type)) {
    const pos = decl.getSourceFile() === sf ? sf.getLineAndCharacterOfPosition(decl.getStart(sf)).line + 1 : 1;
    return {
      file: entry,
      line: pos,
      code: 'non-callable-export',
      message: `export "${exportName}" in ${entry} is not callable`,
    };
  }
  return null;
}

/**
 * Compile and validate a real `FolderSnapshot` using BOTH NodeNext ESM CLI compilation (catching
 * TS2835 extensionless relative imports) and `compileVirtualProject`, plus constrained-source checks,
 * `SKILL.md` validation, unconditional callable entry export checks, and optional pinned signatures.
 */
export async function checkVirtualAppFolder(
  folder: FolderSnapshot,
  options: { entry: string; exportName: string; pinnedSignature?: string; constrained?: boolean },
): Promise<{ ok: boolean; diagnostics: { file?: string; line?: number; code?: string; message: string }[] }> {
  const files = sourceFiles(folder);
  const diagnostics: { file?: string; line?: number; code?: string; message: string }[] = [];
  const seenDiag = new Set<string>();
  const pushDiag = (d: { file?: string; line?: number; code?: string; message: string }) => {
    const key = `${d.file ?? ''}:${d.line ?? 1}:${d.code ?? ''}:${d.message}`;
    if (seenDiag.has(key)) return;
    seenDiag.add(key);
    diagnostics.push(d);
  };

  if (!files[options.entry]) {
    pushDiag({ file: options.entry, line: 1, code: 'missing-entry', message: `external entry ${options.entry} was removed` });
  }

  // Validate any SKILL.md files present inside the project.
  const skillRoots = new Set(
    Object.keys(files)
      .filter((p) => p.endsWith('/SKILL.md'))
      .flatMap((p) => {
        if (p.startsWith('skills/')) return ['skills'];
        const at = p.lastIndexOf('/skills/');
        return at < 0 ? [] : [p.slice(0, at + 7)];
      }),
  );
  for (const root of skillRoots) {
    const set = await loadSkills(memorySkillSource(files), { root });
    for (const d of set.diagnostics) {
      if (d.severity === 'error') {
        pushDiag({ file: d.path, line: 1, code: d.code, message: d.message });
      }
    }
  }

  // Check constrained TypeScript source rules (no unbounded while/do loops, etc.).
  if (options.constrained !== false) {
    for (const [relPath, src] of Object.entries(files)) {
      if (relPath.startsWith('.natlang/') || !/\.m?ts$/.test(relPath) || relPath.endsWith('.d.ts')) continue;
      const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.ES2022, true);
      for (const issue of checkConstrainedSource(sf)) {
        pushDiag({ file: relPath, line: issue.line, code: 'constrained-source', message: issue.message });
      }
    }
  }

  // Verify pinned external signature if specified.
  if (options.pinnedSignature && files[options.entry]) {
    const expected = exportedSignature(`export function ${options.pinnedSignature} {}`, options.exportName);
    const actual = exportedSignature(files[options.entry]!, options.exportName);
    if (expected && actual !== expected) {
      pushDiag({
        file: options.entry,
        line: 1,
        code: 'signature-changed',
        message: `pinned external signature changed for ${options.exportName}`,
      });
    }
  }

  // 1. CLI-aligned NodeNext ESM compile check (catches TS2835 extensionless relative imports & strict NodeNext errors).
  const esmFiles: Record<string, string> = files['package.json']
    ? files
    : { 'package.json': JSON.stringify({ type: 'module' }), ...files };
  const esmBuilt = compileProject({
    project: '/project',
    files: virtualProjectFiles(esmFiles, '/project'),
    target: 'node',
    constrained: options.constrained !== false,
    surfaceSpecifiers: ['@natlang/browser', '@natlang/node'],
    write: false,
    emit: false,
    adaptation: false,
  });
  for (const d of esmBuilt.diagnostics) {
    if (d.severity === 'error') {
      pushDiag({
        file: d.file ?? '',
        line: d.line ?? 1,
        code: d.code ?? 'compile-error',
        message: d.message,
      });
    }
  }

  // 2. Virtual CommonJS project compile check (for in-memory execution parity).
  const built = compileVirtualProject({ files }, nodeRuntime, {
    target: 'node',
    constrained: options.constrained !== false,
    emit: true,
  });
  for (const d of built.diagnostics) {
    if (d.severity === 'error') {
      pushDiag({
        file: d.file ?? '',
        line: d.line ?? 1,
        code: d.code ?? 'compile-error',
        message: d.message,
      });
    }
  }

  // 3. Unconditionally verify that `options.entry` exports a callable `options.exportName`.
  if (files[options.entry]) {
    const exportIssue = checkEntryCallableExport(files, esmBuilt.declarations, options.entry, options.exportName);
    if (exportIssue) pushDiag(exportIssue);
  }

  return { ok: diagnostics.length === 0 && esmBuilt.ok && built.ok, diagnostics };
}

/**
 * Run a live NatLang supervisor directory reducer bound to the 5 workbench verbs and shipped skills
 * against a real multi-file application folder.
 */
export async function runLiveSupervisorOnApp<I = unknown, E = unknown>(
  options: LiveSupervisorOptions<I, E>,
): Promise<LiveSupervisorResult> {
  const kbClient: SupervisorKBClient =
    options.kb ?? (options.kbServerUrl ? createHttpKBOverlayClient(options.kbServerUrl) : createLocalTransactionalKB());
  const kbScopes: readonly ExperienceScope[] = options.kbScopes ?? ['natlang:global', 'repo:live-app'];
  const baseKbScopes: readonly ExperienceScope[] = kbScopes.filter((s) => !s.startsWith('fn:'));
  const skillFiles =
    options.skillNames === undefined || options.skillNames.length > 0
      ? await loadShippedAuthoringSkillFiles(options.skillNames ?? SHIPPED_AUTHORING_SKILLS, options.skillsRoot)
      : {};

  const caseIdsByGroup = new Map<string, string[]>();
  for (const { id, group } of options.devCases) {
    const ids = caseIdsByGroup.get(group) ?? [];
    ids.push(id);
    caseIdsByGroup.set(group, ids);
  }
  let kbRollbacks = 0;
  let supervisorModelCalls = 0;

  // Track latest case traces so default causal hint can pinpoint failing sites when no custom hook is passed.
  const latestOutcomesByCase = new Map<string, DevCaseRunOutcome>();
  const defaultDiagnoseCausal = async (failingCaseIds: readonly string[]) => {
    const byFunction = new Map<string, { failures: number; cases: string[]; categories: Set<string>; tokens: number }>();
    for (const id of failingCaseIds) {
      const outcome = latestOutcomesByCase.get(id);
      if (!outcome) continue;
      const sites = outcome.traces?.length ? outcome.traces : [{ functionName: options.exportName, tokens: outcome.tokens }];
      for (const tr of sites) {
        const entry = byFunction.get(tr.functionName) ?? { failures: 0, cases: [], categories: new Set<string>(), tokens: 0 };
        entry.failures += 1;
        if (!entry.cases.includes(id)) entry.cases.push(id);
        if (outcome.failureCategory) entry.categories.add(outcome.failureCategory);
        entry.tokens += tr.tokens ?? 0;
        byFunction.set(tr.functionName, entry);
      }
    }
    return {
      schema: 'natlang.live-causal-hint/1',
      failingCaseIds: [...failingCaseIds],
      suspects: [...byFunction.entries()]
        .map(([functionName, s]) => ({
          functionName,
          failures: s.failures,
          cases: s.cases,
          categories: [...s.categories].sort(),
          tokens: s.tokens,
        }))
        .sort((a, b) => b.failures - a.failures || b.tokens - a.tokens),
    };
  };

  const moeRouter = new PerCallPackageAdapterRouter({
    ...(options.packageRoutes?.length ? { routes: options.packageRoutes } : {}),
    ...(options.softPrompts ? { softPrompts: options.softPrompts } : {}),
  });
  const routedExecutorDriver =
    options.packageRoutes?.length || options.softPrompts || options.fitWeights || options.tuneOptions
      ? wrapDriverWithPackageMoERouting(options.executorDriver, moeRouter)
      : options.executorDriver;

  const resolvedWeightFitter: SupervisorWeightFitter | undefined =
    options.fitWeights ??
    (options.tuneOptions
      ? async ({ request }) => {
          const report = await (options.runTune ?? tuneProgram)({ ...options.tuneOptions!, activate: false });
          if (!report.release || report.reason || !report.validation) {
            return {
              fitted: false,
              packageId: request.packageId?.trim() || 'default',
              adapters: [],
              releaseDigest: '',
              reason: report.reason ?? 'native tune did not produce a validated release',
            };
          }
          return {
            fitted: true,
            packageId: request.packageId?.trim() || 'default',
            adapters: [{ id: report.release, scale: 1.0 }],
            ...(request.softPrompts ? { softPrompts: request.softPrompts } : {}),
            releaseDigest: report.release,
          };
        }
      : undefined);

  const wb = createSupervisorWorkbench<I, E>({
    devCases: options.devCases,
    executorId: options.executorId ?? 'local-executor',
    baselineTokensPerCase: options.baselineTokensPerCase,
    kb: kbClient,
    diagnoseCausal: options.diagnoseCausal ?? defaultDiagnoseCausal,
    ...(resolvedWeightFitter ? { fitWeights: resolvedWeightFitter } : {}),
    checkFolder: (snap) =>
      checkVirtualAppFolder(snap, {
        entry: options.entry,
        exportName: options.exportName,
        pinnedSignature: options.pinnedSignature,
        constrained: options.constrained,
      }),
    executeDevCase: async ({ folder: snap, testCase, partition, kb }) => {
      const started = Date.now();
      const files = sourceFiles(snap);
      const built = compileVirtualProject({ files }, nodeRuntime, {
        target: 'node',
        constrained: options.constrained !== false,
        emit: true,
      });
      if (!built.ok) {
        const outcome: Omit<DevCaseRunOutcome, 'caseId' | 'group' | 'partition'> = {
          passed: false,
          silentFailure: false,
          modelCalls: 0,
          tokens: 0,
          latencyMs: Date.now() - started,
          failureCategory: 'schema_type_rejection',
          diagnostic: built.diagnostics.map((d) => d.message).join('; '),
          traces: [
            {
              functionName: options.exportName,
              siteId: options.exportName,
              callKind: 'entry',
              inputs: sanitizeTraceValue(testCase.input),
              modelCalls: 0,
              tokens: 0,
              error: built.diagnostics.map((d) => d.message).join('; '),
            },
          ],
        };
        latestOutcomesByCase.set(testCase.id, { ...outcome, caseId: testCase.id, group: testCase.group, partition });
        return outcome;
      }

      const groupTaskIds = caseIdsByGroup.get(testCase.group) ?? [testCase.id];
      const baseQuery = JSON.stringify(testCase.input).slice(0, 500);
      const retrievalMemo = new Map<string, readonly RetrievedExperience[]>();
      const retrieveForSite = async (siteId: string | null): Promise<readonly RetrievedExperience[]> => {
        const memoKey = siteId ?? '__base__';
        const hit = retrievalMemo.get(memoKey);
        if (hit) return hit;
        const scopes: ExperienceScope[] = [...baseKbScopes];
        if (siteId) {
          const fnScope: ExperienceScope = `fn:${siteId}`;
          if (!scopes.includes(fnScope)) scopes.push(fnScope);
        }
        const uniqueScopes: ExperienceScope[] = scopes.length ? [...new Set(scopes)] : ['natlang:global'];
        const entries = await kb.retrieve({
          query: baseQuery,
          scopes: uniqueScopes,
          excludeTasks: groupTaskIds,
          excludeSourceGroups: [testCase.group],
          topK: 6,
        });
        retrievalMemo.set(memoKey, entries);
        return entries;
      };

      // Pre-retrieve for the entry site so group-exclusion hygiene is exercised consistently even on crisp apps.
      await retrieveForSite(options.exportName);

      const loadedCompiled = loadCompiledArtifactsFromFiles(files);
      const compiledDecisions = loadedCompiled.decisionArtifacts;
      const callSiteByInvocationId = new Map<string, { name: string; definitionId: string; siteId: string }>();
      const resolveStableSiteId = (req: { invocation_id?: string; messages?: unknown[] }): string => {
        const inv = req.invocation_id;
        if (inv) {
          const exact = callSiteByInvocationId.get(inv) ?? callSiteByInvocationId.get(inv.split('#')[0]!);
          if (exact?.siteId) return exact.siteId;
        }
        return inferSiteIdFromRequest(req) ?? options.exportName;
      };

      let modelCalls = 0;
      let tokens = 0;
      const traceList: DevCaseExecutionTrace[] = [];

      const prepareKbInjection = async (siteId: string) => {
        const retrieved = await retrieveForSite(siteId);
        const siteLessons = filterExperiencesForSite(retrieved, siteId);
        const formatted = formatStageADemonstrationsWithApplied(siteLessons, 2400);
        return {
          retrievedKbIds: retrieved.map((l) => l.recordId),
          appliedKbIds: formatted.applied.map((l) => l.recordId),
          addendum: formatted.text,
        };
      };

      const recordDecisionScore = (
        siteId: string,
        req: DecisionRequest,
        raw: DecisionScores,
        kbInfo: { retrievedKbIds: string[]; appliedKbIds: string[] },
      ): DecisionScores => {
        modelCalls++;
        const used = decisionUsage(raw);
        const hasReportedUsage = used.prompt_tokens !== undefined || used.completion_tokens !== undefined;
        const decTokens = hasReportedUsage
          ? (used.prompt_tokens ?? 0) + (used.completion_tokens ?? 0)
          : estimateDecisionTokens(req.messages, req.options);
        tokens += decTokens;

        let effectiveScores = raw;
        const compiledArtifact = compiledDecisions.get(siteId);
        if (compiledArtifact && raw.log_probs.length === compiledArtifact.labels.length) {
          const settlement = scoreCompiledDecision(compiledArtifact, raw.log_probs);
          if (settlement.settled) {
            effectiveScores = {
              ...raw,
              log_probs: raw.log_probs.map((lp) => lp / compiledArtifact.temperature),
            };
          }
        }

        const probs = effectiveScores.log_probs.length ? softmax(effectiveScores.log_probs) : [];
        let bestIdx = 0;
        for (let i = 1; i < probs.length; i++) {
          if (probs[i]! > probs[bestIdx]!) bestIdx = i;
        }
        const chosen = effectiveScores.chosen ?? bestIdx;
        traceList.push({
          functionName: siteId,
          siteId,
          callKind: 'decision',
          inputs: summarizeMessageInput(req.messages),
          output: req.options[chosen] ?? null,
          modelCalls: 1,
          tokens: decTokens,
          promptTokens: used.prompt_tokens ?? null,
          completionTokens: used.completion_tokens ?? null,
          ...(kbInfo.retrievedKbIds.length ? { retrievedKbIds: kbInfo.retrievedKbIds } : {}),
          ...(kbInfo.appliedKbIds.length ? { appliedKbIds: kbInfo.appliedKbIds } : {}),
          decision: {
            options: [...req.options],
            logProbs: [...effectiveScores.log_probs],
            probabilities: probs,
            chosen,
            ...(req.options[chosen] !== undefined ? { chosenOption: req.options[chosen] } : {}),
          },
        });
        return effectiveScores;
      };

      const meteredExecutor = wrapDriver(routedExecutorDriver, {
        turn: async (req: ModelTurnRequest, signal?: AbortSignal): Promise<ModelTurn> => {
          modelCalls++;
          const siteId = resolveStableSiteId(req);
          const kbInfo = await prepareKbInjection(siteId);
          const nextReq: ModelTurnRequest = kbInfo.addendum ? injectSystemAddendum(req, kbInfo.addendum) : req;
          const reply = await routedExecutorDriver(nextReq, signal);
          const hasReportedUsage =
            (typeof reply.prompt_tokens === 'number' && Number.isFinite(reply.prompt_tokens)) ||
            (typeof reply.completion_tokens === 'number' && Number.isFinite(reply.completion_tokens));
          const turnTokens = hasReportedUsage
            ? (reply.prompt_tokens ?? 0) + (reply.completion_tokens ?? 0)
            : estimateTurnTokens(nextReq.messages, reply);
          tokens += turnTokens;
          traceList.push({
            functionName: siteId,
            siteId,
            callKind: 'turn',
            inputs: summarizeMessageInput(nextReq.messages),
            output: sanitizeTraceValue(reply.calls?.length ? reply.calls : (reply.text ?? null), 300),
            modelCalls: 1,
            tokens: turnTokens,
            promptTokens: typeof reply.prompt_tokens === 'number' ? reply.prompt_tokens : null,
            completionTokens: typeof reply.completion_tokens === 'number' ? reply.completion_tokens : null,
            ...(kbInfo.retrievedKbIds.length ? { retrievedKbIds: kbInfo.retrievedKbIds } : {}),
            ...(kbInfo.appliedKbIds.length ? { appliedKbIds: kbInfo.appliedKbIds } : {}),
          });
          return reply;
        },
        decide: (inner) =>
          wrapDecisionScorer(inner, {
            score: async (req, next, signal) => {
              const siteId = resolveStableSiteId(req);
              const kbInfo = await prepareKbInjection(siteId);
              const nextReq = kbInfo.addendum ? injectSystemAddendum(req, kbInfo.addendum) : req;
              try {
                const raw = await next(nextReq, signal);
                return recordDecisionScore(siteId, nextReq, raw, kbInfo);
              } catch (err) {
                if (!decisionDeclined(err)) {
                  traceList.push({
                    functionName: siteId,
                    siteId,
                    callKind: 'decision',
                    inputs: summarizeMessageInput(nextReq.messages),
                    modelCalls: 0,
                    tokens: 0,
                    error: err instanceof Error ? err.message : String(err),
                  });
                }
                throw err;
              }
            },
            scoreMany: async (items, next, signal) => {
              const prepared = await Promise.all(
                items.map(async (req) => {
                  const siteId = resolveStableSiteId(req);
                  const kbInfo = await prepareKbInjection(siteId);
                  const nextReq = kbInfo.addendum ? injectSystemAddendum(req, kbInfo.addendum) : req;
                  return { siteId, kbInfo, nextReq };
                }),
              );
              const results = await next(
                prepared.map((p) => p.nextReq),
                signal,
              );
              return results.map((res, idx) => {
                const { siteId, kbInfo, nextReq } = prepared[idx]!;
                if (res.status === 'fulfilled') {
                  return {
                    status: 'fulfilled' as const,
                    value: recordDecisionScore(siteId, nextReq, res.value, kbInfo),
                  };
                }
                if (!decisionDeclined(res.reason)) {
                  traceList.push({
                    functionName: siteId,
                    siteId,
                    callKind: 'decision',
                    inputs: summarizeMessageInput(nextReq.messages),
                    modelCalls: 0,
                    tokens: 0,
                    error: res.reason instanceof Error ? res.reason.message : String(res.reason),
                  });
                }
                return res;
              });
            },
          }),
      });

      const execRuntime = createNatlangRuntime({
        model: meteredExecutor,
        calls: false,
        ...(loadedCompiled.compiledDecisions.size || loadedCompiled.crispFastPaths.size
          ? {
              compiler: {
                ...(loadedCompiled.compiledDecisions.size ? { compiledDecisions: loadedCompiled.compiledDecisions } : {}),
                ...(loadedCompiled.crispFastPaths.size ? { crispFastPaths: loadedCompiled.crispFastPaths } : {}),
              },
            }
          : {}),
        onLive: (event) => {
          if (event.type === 'call_start') {
            const siteId = (event.name && event.name.trim()) || event.definitionId || options.exportName;
            callSiteByInvocationId.set(event.callId, {
              name: event.name,
              definitionId: event.definitionId,
              siteId,
            });
          }
        },
      });
      let output: unknown;
      let runErr: Error | undefined;
      try {
        const mod = built.require(options.entry);
        const fn = mod[options.exportName];
        if (typeof fn !== 'function') {
          throw new Error(`Export "${options.exportName}" is not a function in ${options.entry}`);
        }
        output = await execRuntime.run(() => (fn as (input: I) => unknown)(testCase.input));
      } catch (err) {
        runErr = err instanceof Error ? err : new Error(String(err));
      }

      if (traceList.length === 0) {
        traceList.push({
          functionName: options.exportName,
          siteId: options.exportName,
          callKind: 'entry',
          inputs: sanitizeTraceValue(testCase.input),
          output: runErr ? undefined : sanitizeTraceValue(output),
          modelCalls: 0,
          tokens: 0,
          ...(runErr ? { error: runErr.message } : {}),
        });
      }

      const scored = await options.scoreCase({ testCase, output, error: runErr });
      const timedOut = scored.timedOut ?? isTimeoutError(runErr);
      const failureCategory = scored.failureCategory ?? (runErr ? 'timeout_crash' : undefined);
      const diagnostic = scored.diagnostic ?? runErr?.message;
      const outcome: Omit<DevCaseRunOutcome, 'caseId' | 'group' | 'partition'> = {
        passed: scored.passed,
        silentFailure: scored.silentFailure,
        ...(scored.criticalViolation !== undefined ? { criticalViolation: scored.criticalViolation } : {}),
        timedOut,
        modelCalls,
        tokens,
        latencyMs: Date.now() - started,
        ...(failureCategory !== undefined ? { failureCategory } : {}),
        ...(diagnostic !== undefined ? { diagnostic } : {}),
        traces: traceList,
      };
      latestOutcomesByCase.set(testCase.id, { ...outcome, caseId: testCase.id, group: testCase.group, partition });
      return outcome;
    },
  });

  // Expose the 5 workbench verbs directly to the live supervisor directory reducer.
  // Inside a directory reducer, `folder` is the private copy-on-write Folder handle; snapshot() reads its live state.
  let activeDraftFolder: Folder = options.folder;
  const currentSnap = (f?: unknown): FolderSnapshot => {
    const candidate = f as { snapshot?: () => FolderSnapshot } | undefined;
    if (candidate && typeof candidate.snapshot === 'function') return candidate.snapshot();
    return activeDraftFolder.snapshot();
  };

  /** Curate with per-edit savepoint & automatic `dev_canary` regression guard. */
  async function curateWithCanaryGuard(req: KBCurateRequest, draftFolder?: unknown) {
    const snap = currentSnap(draftFolder);
    const before = await wb.runDevSuite(snap, { tier: 'canary' });
    const sp = wb.kb.savepoint ? await wb.kb.savepoint() : null;
    const curated = await wb.kb.curate(req);
    if (!curated.applied) return { ...curated, rolledBack: false };
    const after = await wb.runDevSuite(snap, { tier: 'canary' });
    if (
      (after.devCanaryPassRate ?? 0) < (before.devCanaryPassRate ?? 0) ||
      after.criticalViolations > before.criticalViolations ||
      after.silentFailureRate > before.silentFailureRate
    ) {
      if (sp && wb.kb.rollbackToSavepoint) {
        await wb.kb.rollbackToSavepoint(sp.savepoint);
      } else {
        await wb.kb.rollback();
      }
      kbRollbacks++;
      return {
        action: req.action,
        applied: false,
        rolledBack: true,
        reason: `dev_canary regressed in pass rate, critical violations or silent failures`,
        digest: wb.kb.digest,
      };
    }
    return { ...curated, rolledBack: false, canaryPassRate: after.devCanaryPassRate };
  }

  const devCaseById = new Map(options.devCases.map((c) => [c.id, c]));

  /** One-call structural & idiom map of the current NatLang codebase inside the draft folder. */
  async function inspectProject(draftFolder?: unknown) {
    const snap = currentSnap(draftFolder);
    const files = sourceFiles(snap);
    const esmFiles: Record<string, string> = files['package.json']
      ? files
      : { 'package.json': JSON.stringify({ type: 'module' }), ...files };
    const built = compileProject({
      project: '/project',
      files: virtualProjectFiles(esmFiles, '/project'),
      target: 'node',
      constrained: options.constrained !== false,
      surfaceSpecifiers: ['@natlang/browser', '@natlang/node'],
      write: false,
      emit: false,
      adaptation: false,
    });
    const nlFunctions = built.manifest.named.map((fn) => {
      const rel = fn.source.replace(/^\/project\//, '');
      const text = files[rel] ?? '';
      const readoutMatch = /^readout:\s*([^\n#]+)/m.exec(text);
      const companionPrefix = `${rel.replace(/\.nl$/, '')}/`;
      const helpers = Object.keys(files).filter((p) => p.startsWith(companionPrefix)).sort();
      return {
        source: rel,
        signature: fn.signature,
        readout: readoutMatch ? readoutMatch[1]!.trim() : null,
        helpers,
      };
    });
    const tsModules = Object.keys(files)
      .filter((p) => !p.startsWith('.natlang/') && /\.m?ts$/.test(p) && !p.endsWith('.d.ts'))
      .sort();
    const idiomWarnings = built.diagnostics
      .filter((d) => d.severity === 'warning')
      .map((d) => ({
        file: (d.file ?? '').replace(/^\/project\//, ''),
        line: d.line ?? 1,
        code: d.code,
        message: d.message,
      }));
    const compiled = loadCompiledArtifactsFromFiles(files);
    const kbEntries = wb.kb.snapshotEntries ? await wb.kb.snapshotEntries() : [];
    return {
      sourceDigest: snap.digest,
      entry: `${options.entry}#${options.exportName}`,
      nlFunctions,
      tsModules,
      idiomWarnings,
      compiled: {
        decisions: compiled.counts.decisions,
        crispFastPaths: compiled.counts.crispFastPaths,
      },
      kbEntryCount: kbEntries.length,
    };
  }

  /** Scaffold a cleanly formatted `.nl` function inside the transactional draft folder. */
  function scaffoldFunction(
    spec: {
      path: string;
      description: string;
      args: Record<string, string>;
      returns: string;
      readout?: 'decision' | 'instant' | 'json';
      instructions: string;
    },
    draftFolder?: Folder | FolderHandle,
  ): { path: string; bytes: number } {
    const cleanPath = String(spec.path ?? '').replace(/^\/+/, '');
    if (!/^[A-Za-z0-9_/-]+\.nl$/.test(cleanPath) || cleanPath.includes('..')) {
      throw new Error(`Invalid .nl function path "${spec.path}"; use a relative path ending in .nl (e.g. classify.nl or triage/score.nl).`);
    }
    const argLines = Object.entries(spec.args ?? {}).map(([name, type]) => `  ${name}: ${type}`);
    const quotedDesc = JSON.stringify(String(spec.description ?? '').trim() || 'Perform this semantic judgment.');
    const lines = [
      '---',
      `description: ${quotedDesc}`,
      ...(argLines.length ? ['args:', ...argLines] : ['args: {}']),
      `returns: ${String(spec.returns ?? 'string').trim()}`,
      ...(spec.readout ? [`readout: ${spec.readout}`] : []),
      '---',
      String(spec.instructions ?? '').trim(),
      '',
    ];
    const text = lines.join('\n');
    const target = (draftFolder ?? activeDraftFolder) as { writeText?: (p: string, c: string) => void; folder?: Folder };
    if (typeof target.writeText === 'function') target.writeText(cleanPath, text);
    else if (target.folder) target.folder.writeText(cleanPath, text);
    else throw new TypeError('scaffoldFunction requires a writable draft folder');
    return { path: cleanPath, bytes: text.length };
  }

  /** Graduate a proven KB lesson directly into a function-local `<fn>/skills/<skillName>/SKILL.md` file in the draft folder. */
  async function graduateKbLesson(
    req: { recordId: string; functionFile: string; skillName: string; description?: string },
    draftFolder?: Folder | FolderHandle,
  ): Promise<{ recordId: string; skillPath: string }> {
    const entries = wb.kb.snapshotEntries ? await wb.kb.snapshotEntries() : [];
    const found = entries.find((e) => e.recordId === req.recordId);
    if (!found) {
      throw new Error(`KB record "${req.recordId}" not found; call kb.retrieve(...) to inspect available lesson IDs.`);
    }
    const fnRel = String(req.functionFile ?? '').replace(/^\/+/, '');
    if (!fnRel.endsWith('.nl') || fnRel.includes('..')) {
      throw new Error(`functionFile "${req.functionFile}" must be a relative .nl path (e.g., route.nl).`);
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(req.skillName ?? '')) {
      throw new Error(`skillName "${req.skillName}" must use lowercase letters, digits, and hyphens.`);
    }
    const fnStem = fnRel.slice(0, -3);
    const skillPath = `${fnStem}/skills/${req.skillName}/SKILL.md`;
    const firstSentence = found.text.split(/[\n.!?]/).map((s) => s.trim()).find(Boolean) ?? 'Graduated domain procedure';
    const desc = JSON.stringify((req.description?.trim() || firstSentence).slice(0, 160));
    const body = `---\nname: ${req.skillName}\ndescription: ${desc}\n---\n\n# ${req.skillName}\n\n${found.text.trim()}\n`;
    const target = (draftFolder ?? activeDraftFolder) as { writeText?: (p: string, c: string) => void; folder?: Folder };
    if (typeof target.writeText === 'function') target.writeText(skillPath, body);
    else if (target.folder) target.folder.writeText(skillPath, body);
    else throw new TypeError('kb.graduate requires a writable draft folder');
    return { recordId: found.recordId, skillPath };
  }

  function extractDecisionLabel(optionText: string): string {
    const trimmed = optionText.trim();
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (typeof parsed === 'string') return parsed;
      if (parsed && typeof parsed === 'object' && 'value' in parsed) {
        const val = (parsed as { value: unknown }).value;
        return typeof val === 'string' ? val : JSON.stringify(val);
      }
      return JSON.stringify(parsed);
    } catch {
      const valMatch = /"value"\s*:\s*("([^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?)/.exec(trimmed);
      if (valMatch) {
        try {
          const parsed = JSON.parse(valMatch[1]!) as unknown;
          return typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
        } catch { /* fall through */ }
      }
      return trimmed;
    }
  }

  /** One-call decision calibration from scored `dev_fit` traces in a completed `runDevSuite` run. */
  async function compileDecisionFromRun(
    runId: string,
    opts: { siteId: string; fastThreshold?: number; riskThresholds?: Readonly<Record<string, number>> },
    draftFolder?: Folder | FolderHandle,
  ) {
    const inspected = await wb.inspectTrace(runId, { onlyFailures: false });
    const samples: DecisionCalibrationSample[] = [];
    let labels: string[] | null = null;
    for (const row of inspected.cases) {
      if (row.partition !== 'dev_fit') continue;
      const devCase = devCaseById.get(row.caseId);
      if (!devCase || devCase.expected === undefined) continue;
      const expectedStr = typeof devCase.expected === 'string' ? devCase.expected : JSON.stringify(devCase.expected);
      for (const tr of row.traces) {
        if (tr.callKind !== 'decision' || !tr.decision) continue;
        const nameMatch = tr.siteId === opts.siteId || tr.functionName === opts.siteId || tr.functionName.replace(/\.nl$/, '') === opts.siteId;
        if (!nameMatch) continue;
        const decOpts = tr.decision.options.map(extractDecisionLabel);
        if (!labels) labels = decOpts;
        if (decOpts.length !== labels.length || !decOpts.every((o, i) => o === labels![i])) continue;
        const targetIndex = labels.findIndex((o) => o === expectedStr || o === JSON.stringify(devCase.expected));
        if (targetIndex < 0) continue;
        samples.push({ logits: [...tr.decision.logProbs], targetIndex });
      }
    }
    if (!labels || !samples.length) {
      throw new Error(`No scored dev_fit decision traces matched site "${opts.siteId}" in run "${runId}"; run runDevSuite({ tier: 'full' }, folder) first.`);
    }
    return wb.compile.compileDecision((draftFolder ?? activeDraftFolder) as Folder, {
      siteId: opts.siteId,
      labels,
      calibrationSamples: samples,
      fastThreshold: opts.fastThreshold,
      riskThresholds: opts.riskThresholds,
    });
  }

  /** One-call 0-FP crisp fast-path promotion over disjoint `dev_fit` and `dev_canary` traces from a `runDevSuite` run. */
  async function promoteCrispFromRun(
    runId: string,
    opts: { siteId: string; sourceCode: string; minCoverage?: number },
    draftFolder?: Folder | FolderHandle,
  ) {
    const inspected = await wb.inspectTrace(runId, { onlyFailures: false });
    const fitTraces: CrispTraceCase<unknown[], unknown>[] = [];
    const canaryTraces: CrispTraceCase<unknown[], unknown>[] = [];
    const isEntry = opts.siteId === options.exportName;
    for (const row of inspected.cases) {
      const devCase = devCaseById.get(row.caseId);
      if (!devCase) continue;
      let traceItem: CrispTraceCase<unknown[], unknown> | null = null;
      if (isEntry && devCase.expected !== undefined) {
        traceItem = { id: row.caseId, args: [devCase.input], expected: devCase.expected };
      } else if (row.passed) {
        const hit = row.traces.find(
          (tr) => (tr.siteId === opts.siteId || tr.functionName === opts.siteId || tr.functionName.replace(/\.nl$/, '') === opts.siteId) && tr.output !== undefined,
        );
        if (hit) {
          const args = Array.isArray(hit.inputs) ? hit.inputs : [hit.inputs ?? devCase.input];
          traceItem = { id: row.caseId, args, expected: hit.output };
        }
      }
      if (!traceItem) continue;
      if (row.partition === 'dev_canary') canaryTraces.push(traceItem);
      else fitTraces.push(traceItem);
    }
    if (!fitTraces.length || !canaryTraces.length) {
      throw new Error(`promoteCrispFromRun needs traces in both dev_fit (${fitTraces.length}) and dev_canary (${canaryTraces.length}) for site "${opts.siteId}"; run runDevSuite({ tier: 'full' }) first.`);
    }
    return wb.compile.promoteCrisp((draftFolder ?? activeDraftFolder) as Folder, {
      siteId: opts.siteId,
      sourceCode: opts.sourceCode,
      devFit: fitTraces,
      devCanary: canaryTraces,
      minCoverage: opts.minCoverage,
    });
  }

  const kbService = {
    retrieve: (args: Parameters<SupervisorKBClient['retrieve']>[0]) => wb.kb.retrieve(args),
    curate: (req: KBCurateRequest, draftFolder?: unknown) => curateWithCanaryGuard(req, draftFolder),
    curateWithCanaryGuard,
    graduate: graduateKbLesson,
    recordOutcome: (args: Parameters<SupervisorKBClient['recordOutcome']>[0]) => wb.kb.recordOutcome(args),
    rollback: () => wb.kb.rollback(),
    commit: async () => ({
      committed: false,
      applied: 0,
      deferred: true,
      reason: 'KB edits commit atomically when the supervisor proposal is accepted.',
    }),
  };

  const workbenchBindings = withBoundSkillFiles(
    {
      inspectProject,
      scaffoldFunction,
      checkProject: (draftFolder?: unknown) => wb.checkProject(currentSnap(draftFolder)),
      runDevSuite: (
        opts?: { tier?: 'screen' | 'full' | 'canary'; caseIds?: readonly string[]; label?: string },
        draftFolder?: unknown,
      ) => wb.runDevSuite(currentSnap(draftFolder), { ...opts, frontierCallsSpent: supervisorModelCalls }),
      inspectTrace: (
        runId: string,
        opts?: { onlyFailures?: boolean; caseIds?: readonly string[]; runCausal?: boolean },
      ) => wb.inspectTrace(runId, opts),
      kb: kbService,
      compile: {
        compileDecision: (
          opts: Parameters<typeof wb.compile.compileDecision>[1],
          draftFolder?: Folder | FolderHandle,
        ) => wb.compile.compileDecision((draftFolder ?? activeDraftFolder) as Folder, opts),
        compileDecisionFromRun,
        promoteCrisp: (
          opts: Parameters<typeof wb.compile.promoteCrisp>[1],
          draftFolder?: Folder | FolderHandle,
        ) => wb.compile.promoteCrisp((draftFolder ?? activeDraftFolder) as Folder, opts),
        promoteCrispFromRun,
        fitWeights: async (
          opts: SupervisorWeightFitRequest = {},
          draftFolder?: Folder | FolderHandle,
        ) => {
          const res = await wb.compile.fitWeights((draftFolder ?? activeDraftFolder) as Folder, opts);
          if (res.fitted && (res.adapters.length || res.softPrompts)) {
            moeRouter.registerPackage({
              packageId: res.packageId,
              adapters: res.adapters,
              ...(res.softPrompts ? { softPrompts: res.softPrompts } : {}),
              ...(opts.sites?.length ? { sites: opts.sites } : {}),
            });
            if (!opts.sites?.length) {
              moeRouter.setDefaultPackage(res.packageId);
            }
          }
          return res;
        },
        artifacts: () => wb.compile.artifacts(),
        paretoDiff: () => wb.compile.paretoDiff(),
      },
    },
    skillFiles,
  );

  const reducer = rebind(
    defineNatlang(options.reducerSource ?? SUPERVISOR_REDUCER_NL, {
      name: 'superviseApp',
    }),
    Context.of({}, workbenchBindings),
  );

  const meteredSupervisor = wrapDriver(options.supervisorDriver, {
    turn: async (req: ModelTurnRequest, signal?: AbortSignal): Promise<ModelTurn> => {
      supervisorModelCalls++;
      return options.supervisorDriver(req, signal);
    },
  });

  const supervisorRuntime = createNatlangRuntime({ model: meteredSupervisor, calls: false });
  let proposal;
  try {
    proposal = await supervisorRuntime.run(() =>
      options.folder.propose(async (draft: FolderHandle) => {
        activeDraftFolder = draft.folder;
        return draft.apply(reducer, options.brief);
      }),
    );
  } catch (err) {
    await wb.kb.rollback().catch(() => {});
    throw err;
  }

  let finalCheck: ProjectCheckSummary;
  let finalDevRun: Awaited<ReturnType<typeof wb.runDevSuite>> | null = null;
  let accepted = false;
  let verifiedSuccess = false;
  const artifactDigests: Record<string, string> = { ...wb.compile.artifacts() };
  try {
    finalCheck = await wb.checkProject(proposal.folder);
    finalDevRun = finalCheck.ok
      ? await wb.runDevSuite(proposal.folder, {
          tier: 'full',
          label: 'final',
          frontierCallsSpent: supervisorModelCalls,
        })
      : null;
    const hasVerifiedPass =
      finalDevRun !== null &&
      finalDevRun.casesRun > 0 &&
      finalDevRun.passRate > 0 &&
      finalDevRun.perCase.some((c) => c.passed && !c.timedOut && c.failureCategory !== 'timeout_crash');
    verifiedSuccess = finalCheck.ok && finalDevRun?.criticalViolations === 0 && hasVerifiedPass;

    if (verifiedSuccess && options.acceptIfValid !== false) {
      await options.folder.accept(proposal);
      // Carry accepted KB lessons into the serving bundle when non-empty.
      if (wb.kb.snapshotEntries) {
        const entries = await wb.kb.snapshotEntries();
        if (entries.length > 0) {
          const bundle = {
            schema: 'natlang.kb-serving-bundle/1',
            kbDigest: wb.kb.digest,
            entries,
          };
          const bundlePath = '.natlang/kb/lessons.json';
          const serialized = `${JSON.stringify(bundle, null, 2)}\n`;
          options.folder.writeText(bundlePath, serialized);
          artifactDigests[bundlePath] = fingerprint(bundle);
        }
      }
      await wb.kb.commit();
      accepted = true;
    } else {
      await wb.kb.rollback();
    }
  } catch (err) {
    await wb.kb.rollback().catch(() => {});
    throw err;
  }

  return {
    accepted,
    verifiedSuccess,
    value: proposal.value,
    changedPaths: proposal.diff.changes.map((c) => c.path),
    finalCheck,
    finalDevRun,
    kbRollbacks,
    supervisorModelCalls,
    artifactDigests,
    pareto: wb.compile.paretoDiff(),
  };
}
