/**
 * Salvage & reference-verify rejected Architect runs from prior `natlang evolve` logs.
 *
 * When a tiny local student failed on retry (0 -> 0) due to syntax or capability gaps, the
 * Architect's authored `.ts` helpers, `.nl` procedures, and scoped KB entries were preserved in
 * `architect_trajectories.jsonl`. This module reconstructs each rejected candidate codebase into
 * an isolated staging copy, validates it with `checkProject`, runs a capable reference executor
 * (e.g. Terra or Inkling) inside the task's real resettable Docker sandbox + independent verifier,
 * and—when verified passing with zero critical failures—promotes the codebase and exports both
 * the verified Architect trace and the passing teacher execution trace for student distillation/RL.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { checkProject, nodeProjectFiles } from '../compiler/node-project.js';
import { checkDomainAndPackages } from '../compiler/project.js';
import { validateDomainTypeScriptSource } from './agent-runner.js';
import { isExperienceScope, type ExperienceScope } from '../memory/experience-kb.js';
import type { ProjectKbKind } from '../memory/project-kb.js';
import { openUnifiedMemory } from '../memory/unified-store.js';
import {
  discoverDomainPackages,
  matchDomainPackages,
  mountDomainPackages,
} from '../package/domain-packages.js';
import { withMilestoneCollector } from '../runtime/milestones.js';
import {
  FourChannelExporter,
  resolveTaskEligibility,
  type ArchitectTrajectoryRecord,
} from './exporter.js';
import { createTaskEnvironment, type DomainExecutorFn, type DomainTaskSpec } from './loop.js';
import { copyDomainForCandidate } from './domain-copy.js';

export type SalvageTaskResult = {
  taskId: string;
  changedFiles: string[];
  reconstructed: boolean;
  domainCheckOk: boolean;
  referencePassed: boolean;
  criticalFailure: boolean;
  salvaged: boolean;
  reason: string;
};

export type SalvageRunReport = {
  domainRoot: string;
  candidatesConsidered: number;
  reconstructed: number;
  domainCheckPassed: number;
  salvaged: number;
  failedVerification: number;
  results: SalvageTaskResult[];
};

function readJsonl<T>(path: string): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}

const SKIPPED_SALVAGE_DIRS = new Set(['.git', 'node_modules', 'meta-bank', 'hkb', 'weights', 'calls']);
const SKIPPED_SALVAGE_EXTS = /\.(?:safetensors|pt|pth|bin|gguf|sqlite|sqlite-wal|sqlite-shm|db|npz|npy|parquet|arrow)$/i;

function listFilesRel(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED_SALVAGE_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && !SKIPPED_SALVAGE_EXTS.test(entry.name)) {
        out.push(relative(root, full).split(sep).join('/'));
      }
    }
  };
  walk(root);
  return out.sort();
}

/**
 * Reconstruct the Architect's candidate mutations from its saved untruncated `trajectory`
 * (replaying `domainFs.*` and `kb.*` calls into `candidateDomainRoot`), falling back to
 * untruncated new files in `fileDiffs` if needed.
 */
export async function reconstructCandidateFromArchitectRecord(
  record: ArchitectTrajectoryRecord,
  candidateDomainRoot: string,
): Promise<{ appliedFiles: string[]; errors: string[] }> {
  const applied = new Set<string>();
  const errors: string[] = [];

  const safePath = (rel: string): string => {
    const clean = rel.replace(/^\/+/, '');
    const full = resolve(candidateDomainRoot, clean);
    const r = relative(candidateDomainRoot, full);
    if (r.startsWith('..') || r.includes(`..${sep}`)) {
      throw new Error(`Path escapes candidateDomainRoot: ${rel}`);
    }
    return full;
  };

  const syncPackageInclude = (relPath: string) => {
    const clean = relPath.replace(/^\/+/, '');
    const m = /^packages\/([^/]+)\/(.+)$/.exec(clean);
    if (!m) return;
    const [, pkgId, inner] = m;
    if (!inner || inner === 'natlang.json') return;
    const manifestPath = safePath(`packages/${pkgId}/natlang.json`);
    if (!existsSync(manifestPath)) return;
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { include?: string[] };
      const inc = Array.isArray(parsed.include) ? [...parsed.include] : [];
      if (!inc.includes(inner)) {
        inc.push(inner);
        parsed.include = inc;
        writeFileSync(manifestPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
        applied.add(`packages/${pkgId}/natlang.json`);
      }
    } catch {
      // Ignore malformed manifest.
    }
  };
  const domainFs = {
    listFiles: async () => listFilesRel(candidateDomainRoot),
    readFile: async (rel: string) => {
      const full = safePath(rel);
      return existsSync(full) ? readFileSync(full, 'utf8') : '';
    },
    writeFile: async (rel: string, content: string) => {
      const full = safePath(rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, String(content), 'utf8');
      const norm = relative(candidateDomainRoot, full).split(sep).join('/');
      applied.add(norm);
      syncPackageInclude(norm);
      return { ok: true, path: rel, bytes: String(content).length };
    },
    deleteFile: async (rel: string) => {
      const full = safePath(rel);
      if (existsSync(full)) rmSync(full, { force: true });
      return { ok: true, path: rel };
    },
    scaffoldPackage: async (spec: {
      id: string;
      description?: string;
      tags?: string[];
      files?: string[];
      provides?: string[];
      priority?: number;
      skill?: string;
      skillSummary?: string;
    }) => {
      const id = String(spec.id ?? '').replace(/[^a-zA-Z0-9_-]/g, '-');
      if (!id) throw new Error('scaffoldPackage requires id');
      const pkgDir = safePath(join('packages', id));
      mkdirSync(pkgDir, { recursive: true });
      const manifestPath = join(pkgDir, 'natlang.json');
      if (!existsSync(manifestPath)) {
        writeFileSync(
          manifestPath,
          `${JSON.stringify(
            {
              schema: 'natlang.package/v2',
              name: `pkg-${id}`,
              version: '0.1.0',
              description: spec.description ?? `${id} domain sub-package`,
              include: ['SKILL.md'],
              domainPackage: {
                domain: record.domain || 'software-engineering',
                provides: Array.isArray(spec.provides) && spec.provides.length ? spec.provides : [id],
                matches: {
                  ...(Array.isArray(spec.files) && spec.files.length ? { files: spec.files } : {}),
                  tags: Array.isArray(spec.tags) && spec.tags.length ? spec.tags : [id],
                },
                skill: 'SKILL.md',
                priority: typeof spec.priority === 'number' ? spec.priority : 10,
              },
            },
            null,
            2,
          )}\n`,
          'utf8',
        );
        applied.add(`packages/${id}/natlang.json`);
      }
      const skillPath = join(pkgDir, 'SKILL.md');
      if (!existsSync(skillPath)) {
        writeFileSync(skillPath, `${spec.skill ?? `# ${id}\n\n${spec.skillSummary ?? spec.description ?? ''}`}\n`, 'utf8');
        applied.add(`packages/${id}/SKILL.md`);
      }
      return { ok: true, id, packageId: id };
    },
    checkDomain: async () => {
      const res = checkDomainAndPackages(candidateDomainRoot, {
        files: nodeProjectFiles,
        write: false,
        checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
      });
      const errs = res.diagnostics.filter((d) => d.severity === 'error');
      return { ok: errs.length === 0, diagnostics: res.diagnostics };
    },
  };

  const kbTargetRoot = (pkg?: string): { root: string; relStore: string } => {
    if (!pkg) return { root: candidateDomainRoot, relStore: '.natlang/kb/store.json' };
    const pkgDir = safePath(join('packages', pkg));
    return { root: pkgDir, relStore: `packages/${pkg}/.natlang/kb/store.json` };
  };
  const candidateMemory = openUnifiedMemory(candidateDomainRoot);
  const sourceGroups = record.sourceGroup ? [record.sourceGroup] : [];
  const kb = {
    list: (pkg?: string) => candidateMemory.forSubRoot(kbTargetRoot(pkg).root).listLessons(),
    add: (entry: {
      scope?: string;
      text: string;
      kind?: string;
      pkg?: string;
      action?: 'ADD_NEW' | 'REPLACE' | 'MERGE';
      targetRecordId?: string;
    }) => {
      const target = kbTargetRoot(entry.pkg);
      const memory = candidateMemory.forSubRoot(target.root);
      const defaultScope = entry.pkg ? `pkg:${entry.pkg}` : `domain:${record.domain || 'software-engineering'}`;
      const scopeRaw = entry.scope ?? defaultScope;
      const scope: ExperienceScope = isExperienceScope(scopeRaw) ? scopeRaw : 'natlang:global';
      const curated = memory.addLesson({
        action: entry.action ?? 'ADD_NEW',
        ...(entry.targetRecordId ? { targetRecordId: entry.targetRecordId } : {}),
        scope,
        text: String(entry.text ?? ''),
        kind: (entry.kind as ProjectKbKind | undefined) ?? 'repair',
        taskIds: [record.taskId],
        ...(sourceGroups.length ? { sourceGroups } : {}),
      });
      applied.add(target.relStore);
      return { ok: true, recordId: curated.recordId ?? '', willRetrieveOnTask: true };
    },
    replace: (recordId: string, text: string, pkg?: string) => {
      const target = kbTargetRoot(pkg);
      const memory = candidateMemory.forSubRoot(target.root);
      const prev = memory.listLessons().find((r) => r.recordId === recordId);
      memory.addLesson({
        action: 'REPLACE',
        targetRecordId: recordId,
        scope: prev?.scope ?? 'natlang:global',
        text: String(text),
        kind: prev?.kind ?? 'repair',
        taskIds: [record.taskId],
        ...(sourceGroups.length ? { sourceGroups } : {}),
      });
      applied.add(target.relStore);
      return { ok: true, recordId, willRetrieveOnTask: true };
    },
    remove: (recordId: string, pkg?: string) => {
      const target = kbTargetRoot(pkg);
      candidateMemory.forSubRoot(target.root).retireLesson(recordId);
      applied.add(target.relStore);
      return { ok: true, recordId };
    },
  };

  const workspace = {
    listFiles: async () => [],
    readFile: async () => '',
    exists: async () => false,
  };

  const services: Record<string, Record<string, (...args: unknown[]) => unknown>> = {
    domainFs: domainFs as unknown as Record<string, (...args: unknown[]) => unknown>,
    kb: kb as unknown as Record<string, (...args: unknown[]) => unknown>,
    workspace: workspace as unknown as Record<string, (...args: unknown[]) => unknown>,
  };

  // Create a strictly isolated null-prototype VM context with dynamic codegen disabled (`eval`/`new Function` blocked)
  // and NO host globals (`process`, `require`, host `Object`/`Function`, etc.). Every bridge method is installed inside
  // the VM realm and exchanges only JSON-serialized primitives so untrusted trajectories can never touch a host
  // object/function/Promise/Error prototype or escape via `.constructor.constructor("return process")()`.
  const sandboxBase = Object.create(null) as Record<string, unknown>;
  const sandboxCtx = vm.createContext(sandboxBase, {
    codeGeneration: { strings: false, wasm: false },
  });

  const dispatchSync = (serviceName: string, methodName: string, argsJson: string): string => {
    const svc = services[serviceName];
    const fn = svc?.[methodName];
    if (typeof fn !== 'function') throw new Error(`Unknown salvage method ${serviceName}.${methodName}`);
    const parsedArgs = JSON.parse(argsJson) as unknown[];
    const result = fn(...parsedArgs);
    return JSON.stringify(result === undefined ? null : result);
  };

  const dispatchAsync = (
    serviceName: string,
    methodName: string,
    argsJson: string,
    onResolve: (json: string) => void,
    onReject: (errMsg: string) => void,
  ): void => {
    const svc = services[serviceName];
    const fn = svc?.[methodName];
    if (typeof fn !== 'function') {
      onReject(`Unknown salvage method ${serviceName}.${methodName}`);
      return;
    }
    let parsedArgs: unknown[];
    try {
      parsedArgs = JSON.parse(argsJson) as unknown[];
    } catch (err) {
      onReject(err instanceof Error ? err.message : String(err));
      return;
    }
    Promise.resolve()
      .then(() => fn(...parsedArgs))
      .then(
        (res) => {
          try {
            onResolve(JSON.stringify(res === undefined ? null : res));
          } catch (err) {
            onReject(err instanceof Error ? err.message : String(err));
          }
        },
        (err) => {
          onReject(err instanceof Error ? err.message : String(err));
        },
      );
  };

  const bootstrap = vm.runInContext(
    `(function(__sync, __async) {
      const makeAsync = (svc, method) => (...args) => new Promise((resolve, reject) => {
        let argsJson;
        try { argsJson = JSON.stringify(args); } catch (e) { reject(new Error(String(e))); return; }
        __async(svc, method, argsJson, (outJson) => {
          try { resolve(JSON.parse(outJson)); } catch (e) { reject(new Error(String(e))); }
        }, (errMsg) => reject(new Error(String(errMsg))));
      });
      const makeSync = (svc, method) => (...args) => {
        const argsJson = JSON.stringify(args);
        try {
          return JSON.parse(__sync(svc, method, argsJson));
        } catch (e) {
          throw new Error(e && typeof e.message === 'string' ? e.message : String(e));
        }
      };
      const mkObj = (entries) => {
        const o = Object.create(null);
        for (const [k, v] of entries) o[k] = v;
        return Object.freeze(o);
      };
      globalThis.domainFs = mkObj([
        ['listFiles', makeAsync('domainFs', 'listFiles')],
        ['readFile', makeAsync('domainFs', 'readFile')],
        ['writeFile', makeAsync('domainFs', 'writeFile')],
        ['deleteFile', makeAsync('domainFs', 'deleteFile')],
        ['scaffoldPackage', makeAsync('domainFs', 'scaffoldPackage')],
        ['checkDomain', makeAsync('domainFs', 'checkDomain')],
      ]);
      globalThis.kb = mkObj([
        ['list', makeSync('kb', 'list')],
        ['add', makeSync('kb', 'add')],
        ['replace', makeSync('kb', 'replace')],
        ['remove', makeSync('kb', 'remove')],
      ]);
      globalThis.workspace = mkObj([
        ['listFiles', makeAsync('workspace', 'listFiles')],
        ['readFile', makeAsync('workspace', 'readFile')],
        ['exists', makeAsync('workspace', 'exists')],
      ]);
      globalThis.console = mkObj([
        ['log', () => {}],
        ['warn', () => {}],
        ['error', () => {}],
      ]);
    })`,
    sandboxCtx,
    { timeout: 1_000 },
  ) as (
    syncFn: typeof dispatchSync,
    asyncFn: typeof dispatchAsync,
  ) => void;
  bootstrap(dispatchSync, dispatchAsync);

  // Replay ALL Architect eval turns in order, transpiling TypeScript -> JS and persisting
  // top-level declarations across turns on `sandboxCtx` (matching NatLang's persistent REPL).
  const turns = Array.isArray(record.trajectory) ? record.trajectory : [];
  for (const turn of turns) {
    const asst = (turn as { assistant?: { calls?: Array<{ tool?: string; arguments?: { code?: string } }> } }).assistant;
    const calls = Array.isArray(asst?.calls) ? asst.calls : [];
    for (const call of calls) {
      const code = call?.arguments?.code;
      if (typeof code !== 'string' || !code.trim()) continue;
      // Rewrite top-level `const`/`let`/`var` into global assignments on `sandboxCtx` and hoist functions.
      const transpiled = ts.transpileModule(code, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          removeComments: false,
        },
      }).outputText;
      const sf = ts.createSourceFile('turn.js', transpiled, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
      const declared: string[] = [];
      for (const stmt of sf.statements) {
        if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name)) declared.push(decl.name.text);
          }
        } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
          declared.push(stmt.name.text);
        }
      }
      const persistFooter = declared.length
        ? `\n${declared.map((n) => `try { globalThis[${JSON.stringify(n)}] = ${n}; } catch {}`).join('\n')}`
        : '';
      // Strip top-level `return ...;` only if it's the final return of the Architect tool call
      // (it is already valid inside `(async () => { ... })()`).
      try {
        const fn = vm.runInContext(
          `(async () => {\n${transpiled}${persistFooter}\n})`,
          sandboxCtx,
          { timeout: 5_000 },
        ) as () => Promise<unknown>;
        await fn();
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  }

  // Fallback for any small untruncated new `.ts`/`.nl` files in fileDiffs that didn't replay cleanly.
  const diffs = record.fileDiffs ?? {};
  for (const [rel, preview] of Object.entries(diffs)) {
    if (applied.has(rel) || rel.endsWith('store.json')) continue;
    if (typeof preview !== 'string') continue;
    const m = /^\+\+\+ [^\n]+ \(new file, (\d+) chars\)\n([\s\S]*)$/.exec(preview);
    if (m && Number(m[1]) <= 4800) {
      const full = safePath(rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, m[2]!, 'utf8');
      applied.add(rel);
    }
  }

  return { appliedFiles: [...applied].sort(), errors };
}

/** Merge verified salvaged files and KB entries cleanly into live `domainRoot` without clobbering existing helpers. */
function mergeSalvagedIntoLiveDomain(
  liveRoot: string,
  candidateRoot: string,
  appliedFiles: readonly string[],
  excludedIds: readonly string[] = [],
): string[] {
  const merged: string[] = [];
  for (const rel of appliedFiles) {
    const src = join(candidateRoot, rel);
    const dest = join(liveRoot, rel);
    if (!existsSync(src)) continue;

    if (rel === '.natlang/kb/store.json' || rel.endsWith('/.natlang/kb/store.json')) {
      const sub = rel === '.natlang/kb/store.json' ? '' : rel.slice(0, -'/.natlang/kb/store.json'.length);
      const liveRootMemory = openUnifiedMemory(liveRoot);
      const liveMem = sub ? liveRootMemory.forSubRoot(join(liveRoot, sub)) : liveRootMemory;
      const candMem = openUnifiedMemory(sub ? join(candidateRoot, sub) : candidateRoot, { jitStore: false });
      const mergeRes = liveMem.mergeLessonsFrom(candMem.listLessons(), {
        excludeTasks: excludedIds,
        excludeSourceGroups: excludedIds,
        reason: 'salvage:merge',
      });
      if (mergeRes.added > 0 || mergeRes.updated > 0) merged.push(rel);
      continue;
    }

    if (rel.endsWith('/natlang.json') && existsSync(dest)) {
      try {
        const livePkg = JSON.parse(readFileSync(dest, 'utf8')) as Record<string, unknown>;
        const candPkg = JSON.parse(readFileSync(src, 'utf8')) as Record<string, unknown>;
        let changed = false;
        if (Array.isArray(candPkg.include)) {
          const liveInc = Array.isArray(livePkg.include) ? [...(livePkg.include as string[])] : [];
          for (const item of candPkg.include as string[]) {
            if (!liveInc.includes(item)) {
              liveInc.push(item);
              changed = true;
            }
          }
          if (changed) livePkg.include = liveInc;
        }
        const liveExports = (livePkg.exports && typeof livePkg.exports === 'object' ? livePkg.exports : {}) as Record<string, unknown>;
        const candExports = (candPkg.exports && typeof candPkg.exports === 'object' ? candPkg.exports : {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(candExports)) {
          if (!(k in liveExports)) {
            liveExports[k] = v;
            changed = true;
          }
        }
        if (Object.keys(liveExports).length) livePkg.exports = liveExports;
        if (changed) {
          writeFileSync(dest, `${JSON.stringify(livePkg, null, 2)}\n`, 'utf8');
          merged.push(rel);
        }
      } catch {
        // Leave existing live manifest untouched if unparseable.
      }
      continue;
    }

    // Do not overwrite an already-admitted helper file in live domainRoot with a different task's file.
    if (existsSync(dest) && (rel.endsWith('.ts') || rel.endsWith('.nl') || rel.endsWith('SKILL.md'))) {
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(src));
    merged.push(rel);
  }
  return merged;
}

export async function salvageRejectedArchitectRuns(options: {
  domainRoot: string;
  tasks: readonly DomainTaskSpec[];
  architectLogPaths: readonly string[];
  referenceExecutor: DomainExecutorFn;
  excludedIds?: ReadonlySet<string> | readonly string[];
  exporter?: FourChannelExporter;
  maxTasks?: number;
  /** Require at least one `.ts` or `.nl` file in the Architect edit (default true to prioritize real codebases). */
  requireCodeFile?: boolean;
}): Promise<SalvageRunReport> {
  const domainRoot = resolve(options.domainRoot);
  const taskById = new Map<string, DomainTaskSpec>(options.tasks.map((t) => [t.id, t]));
  const requireCode = options.requireCodeFile ?? true;

  // Pick the best rejected Architect record per taskId (latest round with code files).
  const bestByTask = new Map<string, ArchitectTrajectoryRecord>();
  for (const logPath of options.architectLogPaths) {
    for (const rec of readJsonl<ArchitectTrajectoryRecord>(logPath)) {
      if (rec.admitted || rec.criticalFailure) continue;
      if (!taskById.has(rec.taskId)) continue;
      const files = rec.changedFiles ?? [];
      const hasCode = files.some((f) => f.endsWith('.ts') || f.endsWith('.nl'));
      if (requireCode && !hasCode) continue;
      bestByTask.set(rec.taskId, rec);
    }
  }

  let candidates = [...bestByTask.values()];
  if (options.maxTasks && options.maxTasks > 0) {
    candidates = candidates.slice(0, options.maxTasks);
  }

  const results: SalvageTaskResult[] = [];
  let reconstructedCount = 0;
  let domainCheckPassedCount = 0;
  let salvagedCount = 0;
  let failedVerificationCount = 0;

  const mergedExclusions = new Set<string>([
    ...(options.excludedIds ?? []),
    ...(options.exporter?.excluded ?? []),
  ]);
  const excludedList = [...mergedExclusions];

  for (const rec of candidates) {
    const task = taskById.get(rec.taskId)!;
    const elig = resolveTaskEligibility(task, mergedExclusions);
    if (!elig.canLearn || !elig.canExport) {
      results.push({
        taskId: task.id,
        changedFiles: rec.changedFiles ?? [],
        reconstructed: false,
        domainCheckOk: false,
        referencePassed: false,
        criticalFailure: false,
        salvaged: false,
        reason: `skipped: ${elig.reason}`,
      });
      continue;
    }

    const candidateRoot = mkdtempSync(join(tmpdir(), 'natlang-salvage-domain-'));
    copyDomainForCandidate(domainRoot, candidateRoot);

    try {
      const recon = await reconstructCandidateFromArchitectRecord(rec, candidateRoot);
      const hasCodeApplied = recon.appliedFiles.some((f) => f.endsWith('.ts') || f.endsWith('.nl'));
      if (recon.appliedFiles.length === 0 || (requireCode && !hasCodeApplied)) {
        results.push({
          taskId: task.id,
          changedFiles: recon.appliedFiles,
          reconstructed: false,
          domainCheckOk: false,
          referencePassed: false,
          criticalFailure: false,
          salvaged: false,
          reason: `reconstruction produced no code files (${recon.errors.slice(0, 2).join('; ') || 'empty'})`,
        });
        continue;
      }
      reconstructedCount++;

      const checkRes = checkDomainAndPackages(candidateRoot, {
        files: nodeProjectFiles,
        write: false,
        checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
      });
      const checkErrors = checkRes.diagnostics.filter((d) => d.severity === 'error');
      const tsHelperErrors: string[] = [];
      for (const rel of recon.appliedFiles) {
        if (!rel.endsWith('.ts') || rel.endsWith('.d.ts')) continue;
        const abs = join(candidateRoot, rel);
        if (!existsSync(abs)) continue;
        const v = validateDomainTypeScriptSource(rel, readFileSync(abs, 'utf8'));
        if (!v.ok) tsHelperErrors.push(...v.errors);
      }
      if (checkErrors.length > 0 || tsHelperErrors.length > 0) {
        const firstReason = checkErrors[0]?.message ?? tsHelperErrors[0] ?? '';
        results.push({
          taskId: task.id,
          changedFiles: recon.appliedFiles,
          reconstructed: true,
          domainCheckOk: false,
          referencePassed: false,
          criticalFailure: false,
          salvaged: false,
          reason: `domain validation failed (${checkErrors.length} check errors, ${tsHelperErrors.length} TS helper errors): ${firstReason}`,
        });
        continue;
      }
      domainCheckPassedCount++;

      const env = await createTaskEnvironment(task);
      try {
        const wsFiles = await env.listFiles();
        const available = discoverDomainPackages(candidateRoot);
        const matched = matchDomainPackages(available, {
          domain: task.domain,
          files: wsFiles,
          tags: task.tags,
          taskText: task.prompt,
        });
        const reqPkgs = [...new Set([...matched.map((m) => m.pkg.id), ...(task.packages ?? [])])];
        const graph = openUnifiedMemory(candidateRoot, { jitStore: false }).loadCapabilityGraph();
        const bundle = mountDomainPackages(candidateRoot, reqPkgs, {
          domain: task.domain,
          capabilityGraph: graph,
        });

        const refExec = await withMilestoneCollector(() =>
          options.referenceExecutor({
            task,
            env,
            bundle,
            attemptIndex: 1,
            domainRoot: candidateRoot,
          }),
        );
        const ver = await env.verify();
        const passed = ver.passed && !ver.criticalFailure;

        if (!passed) {
          failedVerificationCount++;
          results.push({
            taskId: task.id,
            changedFiles: recon.appliedFiles,
            reconstructed: true,
            domainCheckOk: true,
            referencePassed: false,
            criticalFailure: Boolean(ver.criticalFailure),
            salvaged: false,
            reason: `reference executor failed verifier: ${ver.summary}`,
          });
          continue;
        }

        // Verified passing! Merge into live domainRoot and export both Architect + Reference Teacher traces.
        const mergedFiles = mergeSalvagedIntoLiveDomain(domainRoot, candidateRoot, recon.appliedFiles, excludedList);
        salvagedCount++;

        if (options.exporter) {
          const refAttemptId = `${task.id}:salvage-ref:${Date.now()}`;
          options.exporter.recordExecutor({
            domain: task.domain,
            taskId: task.id,
            taskFamily: task.taskFamily,
            sourceGroup: task.sourceGroup,
            split: 'train',
            attemptId: refAttemptId,
            attemptIndex: 1,
            pairedWithAttemptId: rec.failedAttemptId,
            modelId: refExec.result.modelId,
            callId: refExec.result.callId,
            mountedPackages: bundle.mountedNames,
            mountedCapabilities: [...new Set([...(task.capabilities ?? []), ...bundle.providedCapabilities])],
            exercisedCapabilities: refExec.result.exercisedCapabilities ?? [],
            ...(refExec.result.calledProcedures?.length ? { calledProcedures: refExec.result.calledProcedures } : {}),
            ...(typeof refExec.result.nestedChildCalls === 'number' && refExec.result.nestedChildCalls > 0 ? { nestedChildCalls: refExec.result.nestedChildCalls } : {}),
            ...(refExec.result.activeWeightAdapters?.length ? { activeWeightAdapters: refExec.result.activeWeightAdapters } : {}),
            ...(refExec.result.activeSoftStates?.length ? { activeSoftStates: refExec.result.activeSoftStates } : {}),
            ...(refExec.result.retrievedKbIds?.length ? { retrievedKbIds: refExec.result.retrievedKbIds } : {}),
            ...(refExec.result.appliedKbIds?.length ? { appliedKbIds: refExec.result.appliedKbIds } : {}),
            prompt: task.prompt,
            output: refExec.result.output,
            actions: refExec.result.actions,
            passed: true,
            reward: ver.score,
            criticalFailure: false,
            strongerModelAssisted: true,
            teacherDemonstration: true,
            compiledHit: Boolean(refExec.result.compiledHit),
            turns: refExec.result.turns ?? 1,
            tokens: refExec.result.tokens ?? 0,
            milestones: refExec.milestones,
            verifierSummary: ver.summary,
            traceSummary: refExec.result.traceSummary,
            ...(refExec.result.trajectory?.length ? { trajectory: refExec.result.trajectory } : {}),
            ...(refExec.result.executionGraph?.length ? { executionGraph: refExec.result.executionGraph } : {}),
            provenance: rec.provenance,
          });

          options.exporter.recordArchitect({
            domain: rec.domain,
            taskId: rec.taskId,
            taskFamily: rec.taskFamily,
            sourceGroup: rec.sourceGroup,
            split: 'train',
            attemptId: `${rec.attemptId}:salvaged`,
            failedAttemptId: rec.failedAttemptId,
            retryAttemptId: refAttemptId,
            architectModelId: rec.architectModelId,
            usedStrongerModel: rec.usedStrongerModel,
            callId: rec.callId,
            actionKind: rec.actionKind,
            mountedPackages: rec.mountedPackages,
            inputSummary: rec.inputSummary,
            decisionSummary: rec.decisionSummary,
            changedFiles: recon.appliedFiles,
            fileDiffs: rec.fileDiffs,
            sanityCheckRan: false,
            admitted: true,
            admissionTier: 'reference_verified',
            reason: `[reference_verified:salvaged] merged ${mergedFiles.length} files (${ver.summary})`,
            tokens: rec.tokens,
            beforeScore: rec.beforeScore,
            afterScore: ver.score,
            criticalFailure: false,
            ...(rec.trajectory?.length ? { trajectory: rec.trajectory } : {}),
            ...(rec.executionGraph?.length ? { executionGraph: rec.executionGraph } : {}),
            provenance: rec.provenance,
          });
        }

        results.push({
          taskId: task.id,
          changedFiles: recon.appliedFiles,
          reconstructed: true,
          domainCheckOk: true,
          referencePassed: true,
          criticalFailure: false,
          salvaged: true,
          reason: `salvaged (${mergedFiles.length} merged files; reference verified pass)`,
        });
      } finally {
        await env.dispose();
      }
    } finally {
      rmSync(candidateRoot, { recursive: true, force: true });
    }
  }

  return {
    domainRoot,
    candidatesConsidered: candidates.length,
    reconstructed: reconstructedCount,
    domainCheckPassed: domainCheckPassedCount,
    salvaged: salvagedCount,
    failedVerification: failedVerificationCount,
    results,
  };
}
