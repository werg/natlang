/**
 * Live runner connecting the compact 5-verb In-NatLang Supervisor Workbench directly to a real
 * multi-file NatLang application (`compileVirtualProject`, live executor runtime, canary-guarded
 * KB curation with automatic rollback, artifact-persisting compilation, and shipped skill binding).
 */
import ts from 'typescript';
import { checkConstrainedSource } from '../compiler/policy.js';
import { exportedSignature } from '../improvement/source-policy.js';
import { sourceFiles } from '../improvement/host.js';
import {
  formatStageADemonstrations,
  type ExperienceScope,
  type RetrievedExperience,
} from '../memory/experience-kb.js';
import type { Folder, FolderHandle, FolderSnapshot } from '../native/scoped-fs.js';
import * as nodeRuntime from '../platform/node.js';
import { compileVirtualProject, createNatlangRuntime } from '../platform/node.js';
import type { ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import { defineNatlang } from '../runtime/callable.js';
import { Context, rebind } from '../runtime/contexts.js';
import { wrapDriver } from '../runtime/driver.js';
import type { ModelDriver } from '../runtime/runtime.js';
import {
  loadShippedAuthoringSkillFiles,
  SHIPPED_AUTHORING_SKILLS,
  withBoundSkillFiles,
} from '../skills/node.js';
import { loadSkills, memorySkillSource } from '../skills/registry.js';
import { filterExperiencesForSite, inferSiteIdFromRequest } from './methods.js';
import {
  createHttpKBOverlayClient,
  createLocalTransactionalKB,
  createSupervisorWorkbench,
  SUPERVISOR_REDUCER_NL,
  type DevCaseRunOutcome,
  type KBCurateRequest,
  type ProjectCheckSummary,
  type SupervisorDevCase,
  type SupervisorKBClient,
} from './supervisor-workbench.js';

export type LiveCaseScoreInput<I = unknown, E = unknown> = {
  testCase: SupervisorDevCase<I, E>;
  output: unknown;
  error?: Error;
};

export type LiveCaseScoreOutput = {
  passed: boolean;
  silentFailure: boolean;
  criticalViolation?: boolean;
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
  /** Accept the proposal into `folder` when the project checks pass and no critical violations remain (default true). */
  acceptIfValid?: boolean;
};

export type LiveSupervisorResult = {
  accepted: boolean;
  value: unknown;
  changedPaths: readonly string[];
  finalCheck: ProjectCheckSummary;
  finalDevRun: Awaited<ReturnType<ReturnType<typeof createSupervisorWorkbench>['runDevSuite']>> | null;
  kbRollbacks: number;
  pareto: ReturnType<ReturnType<typeof createSupervisorWorkbench>['compile']['paretoDiff']>;
};

/**
 * Compile and validate a real `FolderSnapshot` using `compileVirtualProject`, constrained-source checks,
 * `SKILL.md` validation, and optional pinned entry signature verification.
 */
export async function checkVirtualAppFolder(
  folder: FolderSnapshot,
  options: { entry: string; exportName: string; pinnedSignature?: string; constrained?: boolean },
): Promise<{ ok: boolean; diagnostics: { file?: string; line?: number; code?: string; message: string }[] }> {
  const files = sourceFiles(folder);
  const diagnostics: { file?: string; line?: number; code?: string; message: string }[] = [];

  if (!files[options.entry]) {
    diagnostics.push({ file: options.entry, line: 1, code: 'missing-entry', message: `external entry ${options.entry} was removed` });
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
        diagnostics.push({ file: d.path, line: 1, code: d.code, message: d.message });
      }
    }
  }

  // Check constrained TypeScript source rules (no unbounded while/do loops, etc.).
  if (options.constrained !== false) {
    for (const [relPath, src] of Object.entries(files)) {
      if (!/\.m?ts$/.test(relPath) || relPath.endsWith('.d.ts')) continue;
      const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.ES2022, true);
      for (const issue of checkConstrainedSource(sf)) {
        diagnostics.push({ file: relPath, line: issue.line, code: 'constrained-source', message: issue.message });
      }
    }
  }

  // Verify pinned external signature if specified.
  if (options.pinnedSignature && files[options.entry]) {
    const expected = exportedSignature(`export function ${options.pinnedSignature} {}`, options.exportName);
    const actual = exportedSignature(files[options.entry]!, options.exportName);
    if (expected && actual !== expected) {
      diagnostics.push({
        file: options.entry,
        line: 1,
        code: 'signature-changed',
        message: `pinned external signature changed for ${options.exportName}`,
      });
    }
  }

  // Compile the virtual project (TypeScript + `.nl` declarations & lowering).
  const built = compileVirtualProject({ files }, nodeRuntime, {
    target: 'node',
    constrained: options.constrained !== false,
    emit: true,
  });
  for (const d of built.diagnostics) {
    if (d.severity === 'error') {
      diagnostics.push({
        file: d.file ?? '',
        line: d.line ?? 1,
        code: d.code ?? 'compile-error',
        message: d.message,
      });
    }
  }
  return { ok: diagnostics.length === 0 && built.ok, diagnostics };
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

  const wb = createSupervisorWorkbench<I, E>({
    devCases: options.devCases,
    executorId: options.executorId ?? 'local-executor',
    kb: kbClient,
    checkFolder: (snap) =>
      checkVirtualAppFolder(snap, {
        entry: options.entry,
        exportName: options.exportName,
        pinnedSignature: options.pinnedSignature,
        constrained: options.constrained,
      }),
    executeDevCase: async ({ folder: snap, testCase, kb }) => {
      const started = Date.now();
      const files = sourceFiles(snap);
      const built = compileVirtualProject({ files }, nodeRuntime, {
        target: 'node',
        constrained: options.constrained !== false,
        emit: true,
      });
      if (!built.ok) {
        return {
          passed: false,
          silentFailure: false,
          modelCalls: 0,
          tokens: 0,
          latencyMs: Date.now() - started,
          failureCategory: 'schema_type_rejection',
          diagnostic: built.diagnostics.map((d) => d.message).join('; '),
        };
      }

      // Retrieve Stage-A KB lessons excluding the entire source group (pre-top-k hygiene).
      const retrieved: readonly RetrievedExperience[] = await kb.retrieve({
        query: JSON.stringify(testCase.input).slice(0, 500),
        scopes: kbScopes,
        excludeTasks: caseIdsByGroup.get(testCase.group) ?? [testCase.id],
        topK: 6,
      });

      let modelCalls = 0;
      let tokens = 0;
      const traceList: { functionName: string; modelCalls: number; tokens: number; retrievedKbIds?: string[] }[] = [];
      const meteredExecutor = wrapDriver(options.executorDriver, {
        turn: async (req: ModelTurnRequest, signal?: AbortSignal): Promise<ModelTurn> => {
          modelCalls++;
          const siteId = inferSiteIdFromRequest(req);
          const siteLessons = filterExperiencesForSite(retrieved, siteId);
          const addendum = formatStageADemonstrations(siteLessons, 2400);
          const nextReq: ModelTurnRequest = addendum
            ? { ...req, messages: [{ role: 'system', content: addendum }, ...req.messages] }
            : req;
          const reply = await options.executorDriver(nextReq, signal);
          const estTok = Math.max(1, Math.round((JSON.stringify(nextReq.messages).length + JSON.stringify(reply).length) / 4));
          tokens += estTok;
          traceList.push({
            functionName: siteId ?? options.exportName,
            modelCalls: 1,
            tokens: estTok,
            ...(siteLessons.length ? { retrievedKbIds: siteLessons.map((l) => l.recordId) } : {}),
          });
          return reply;
        },
      });

      const execRuntime = createNatlangRuntime({ model: meteredExecutor, calls: false });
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

      const scored = await options.scoreCase({ testCase, output, error: runErr });
      return {
        passed: scored.passed,
        silentFailure: scored.silentFailure,
        criticalViolation: scored.criticalViolation,
        modelCalls,
        tokens,
        latencyMs: Date.now() - started,
        failureCategory: scored.failureCategory ?? (runErr ? 'timeout_crash' : undefined),
        diagnostic: scored.diagnostic ?? runErr?.message,
        traces: traceList,
      };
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

  const kbService = {
    retrieve: (args: Parameters<SupervisorKBClient['retrieve']>[0]) => wb.kb.retrieve(args),
    curate: (req: KBCurateRequest) => wb.kb.curate(req),
    recordOutcome: (args: Parameters<SupervisorKBClient['recordOutcome']>[0]) => wb.kb.recordOutcome(args),
    commit: (opts?: { promoteToParent?: boolean }) => wb.kb.commit(opts),
    rollback: () => wb.kb.rollback(),
    /** Curate with automatic `dev_canary` regression guard — rolls back immediately if canary drops! */
    async curateWithCanaryGuard(req: KBCurateRequest, draftFolder?: unknown) {
      const snap = currentSnap(draftFolder);
      const before = await wb.runDevSuite(snap, { tier: 'canary' });
      const curated = await wb.kb.curate(req);
      if (!curated.applied) return { ...curated, rolledBack: false };
      const after = await wb.runDevSuite(snap, { tier: 'canary' });
      if (
        (after.devCanaryPassRate ?? 0) < (before.devCanaryPassRate ?? 0) ||
        after.criticalViolations > before.criticalViolations ||
        after.silentFailureRate > before.silentFailureRate
      ) {
        await wb.kb.rollback();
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
    },
  };

  const workbenchBindings = withBoundSkillFiles(
    {
      checkProject: (draftFolder?: unknown) => wb.checkProject(currentSnap(draftFolder)),
      runDevSuite: (opts?: { tier?: 'screen' | 'full' | 'canary'; caseIds?: readonly string[]; label?: string }, draftFolder?: unknown) =>
        wb.runDevSuite(currentSnap(draftFolder), opts),
      inspectTrace: (runId: string, opts?: { onlyFailures?: boolean; caseIds?: readonly string[] }) =>
        wb.inspectTrace(runId, opts),
      kb: kbService,
      compile: {
        compileDecision: (
          opts: Parameters<typeof wb.compile.compileDecision>[1],
          draftFolder?: Folder | FolderHandle,
        ) => wb.compile.compileDecision((draftFolder ?? activeDraftFolder) as Folder, opts),
        promoteCrisp: (
          opts: Parameters<typeof wb.compile.promoteCrisp>[1],
          draftFolder?: Folder | FolderHandle,
        ) => wb.compile.promoteCrisp((draftFolder ?? activeDraftFolder) as Folder, opts),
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

  const supervisorRuntime = createNatlangRuntime({ model: options.supervisorDriver, calls: false });
  const proposal = await supervisorRuntime.run(() =>
    options.folder.propose(async (draft: FolderHandle) => {
      activeDraftFolder = draft.folder;
      return draft.apply(reducer, options.brief);
    }),
  );

  const finalCheck = await wb.checkProject(proposal.folder);
  const finalDevRun = finalCheck.ok ? await wb.runDevSuite(proposal.folder, { tier: 'full', label: 'final' }) : null;
  let accepted = false;
  if (finalCheck.ok && finalDevRun?.criticalViolations === 0 && options.acceptIfValid !== false) {
    await options.folder.accept(proposal);
    accepted = true;
  }

  return {
    accepted,
    value: proposal.value,
    changedPaths: proposal.diff.changes.map((c) => c.path),
    finalCheck,
    finalDevRun,
    kbRollbacks,
    pareto: wb.compile.paretoDiff(),
  };
}
