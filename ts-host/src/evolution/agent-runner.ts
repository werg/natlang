/**
 * Real NatLang model-driven Executor & Architect runners for `natlang evolve run`.
 *
 * Connects the living domain evolution loop directly to `natlangRuntime` / `createNatlangRuntime`,
 * `defineNatlang`, mounted `.nl` procedures from `<domainRoot>/kernel/*.nl` + mounted packages,
 * persistent `CallStore` trajectory recording, scoped KB + compiled artifacts, and resettable
 * sandbox host services (`env.asNatlangService()`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { checkProject } from '../compiler/node-project.js';
import { natlangRuntime } from '../configured-runtime.js';
import { namedModelEnvironment } from '../model/config.js';
import { isExperienceScope, type ExperienceScope } from '../memory/experience-kb.js';
import { openProjectKb } from '../memory/project-kb.js';
import { openMachineStore } from '../platform/machine-store.js';
import { createNatlangRuntime } from '../platform/node.js';
import { defineNatlang } from '../runtime/callable.js';
import { PATH_ONLY, parseNatlang, type ItemRecord } from '../runtime/loader.js';
import { wrapDriver } from '../runtime/driver.js';
import { milestone } from '../runtime/milestones.js';
import { compactCaptures, trajectoryTurn } from '../runtime/trajectory.js';
import type { InvocationTrace, ModelDriver, NatlangRuntime, NatlangRuntimeOptions } from '../runtime/runtime.js';
import type { MountedDomainBundle } from '../package/domain-packages.js';
import type { DomainArchitectFn, DomainExecutorFn } from './loop.js';

export type ModelRunnerConfig = {
  profile?: string;
  provider?: string;
  model?: string;
  /** Optional explicit driver (useful for deterministic testing or custom harnesses). */
  driver?: ModelDriver;
  modelId?: string;
  /** Optional CallStore directory preserving complete turn-by-turn call graphs. */
  callStoreDir?: string;
  maxTurns?: number;
  /** Per-attempt wall-clock cap in seconds (default 60 for live models; prevents runaway recursive child loops). */
  maxSeconds?: number;
  /** Request exact token-ID RL sampling receipts (`exact_ids: true` -> `x_natlang_rl_capture`) when supported by the server. */
  rlCapture?: boolean;
  /** Optional sampling temperature override (e.g. >0 for RL exploration / exact token-ID capture). */
  temperature?: number;
};

const GRAPH_EVENT_KINDS = new Set(['model_turn', 'block_write', 'block_read']);

function extractExecutionGraph(traces: readonly InvocationTrace[]): Record<string, unknown>[] {
  const graph: Record<string, unknown>[] = [];
  for (const tr of traces) {
    for (const ev of tr.events) {
      if (typeof ev.kind === 'string' && GRAPH_EVENT_KINDS.has(ev.kind)) {
        graph.push(structuredClone(ev as unknown as Record<string, unknown>));
      }
    }
  }
  return graph;
}

type AcquiredRuntime = {
  runtime: NatlangRuntime;
  modelId: string;
  close: () => Promise<void>;
};

function summarizeTraces(traces: readonly InvocationTrace[]): {
  tokens: number;
  turns: number;
  compiledHit: boolean;
  rootCallId?: string;
  calledProcedures: string[];
} {
  let tokens = 0;
  let turns = 0;
  let compiledHit = false;
  const calledProcedures = new Set<string>();
  for (const tr of traces) {
    if (
      tr.name
      && tr.name !== 'evolveDomainExecutor'
      && tr.name !== 'evolveDomainArchitect'
      && !tr.name.startsWith('nl@eval:')
    ) {
      calledProcedures.add(tr.name);
    }
    for (const ev of tr.events) {
      if (ev.kind === 'model_request' && ev.phase === 'end') {
        const p = typeof ev.prompt_tokens === 'number' ? ev.prompt_tokens : 0;
        const c = typeof ev.completion_tokens === 'number' ? ev.completion_tokens : 0;
        tokens += p + c;
      } else if (ev.kind === 'model_turn') {
        turns += 1;
      } else if (ev.kind === 'crisp_fast_path' || (ev.kind === 'decision_readout' && ev.fast_path === true)) {
        compiledHit = true;
      }
    }
  }
  const rootTrace = traces.find((t) => t.parentCallId === null) ?? traces[traces.length - 1];
  return {
    tokens,
    turns: Math.max(turns, traces.length),
    compiledHit,
    ...(rootTrace?.callId ? { rootCallId: rootTrace.callId } : {}),
    calledProcedures: [...calledProcedures],
  };
}

function safeIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_$]/g, '_');
  return /^[A-Za-z_$]/.test(cleaned) ? cleaned : `fn_${cleaned}`;
}

/**
 * Load all `.nl` procedures from `<domainRoot>/kernel/` plus the currently mounted packages
 * into a callable `codebase` record so the Executor can invoke live authored `.nl` functions
 * directly inside `eval` (and Architect edits to `.nl` files take effect immediately on retry!).
 */
export function loadMountedDomainProcedures(
  domainRoot: string,
  bundle: Pick<MountedDomainBundle, 'mounted'>,
): { codebase: Record<string, ItemRecord>; procedureNames: string[]; warnings: string[] } {
  const root = resolve(domainRoot);
  const codebase: Record<string, ItemRecord> = {};
  const procedureNames: string[] = [];
  const warnings: string[] = [];

  const addNlFile = (absPath: string, namespaceKey?: string) => {
    const fnName = safeIdentifier(basename(absPath, '.nl'));
    const rel = relative(root, absPath).split(sep).join('/');
    try {
      const text = readFileSync(absPath, 'utf8');
      const parsed = parseNatlang(rel, text, {}, PATH_ONLY);
      const record: ItemRecord = {
        ...parsed,
        name: fnName,
        id: `nl:domain/${rel}@${parsed.revision}`,
        source: rel,
        codebase: {},
      };
      if (namespaceKey) {
        const nsName = safeIdentifier(namespaceKey);
        const existingNs = codebase[nsName];
        const nsRecord =
          existingNs && existingNs.kind === 'namespace'
            ? existingNs
            : { kind: 'namespace' as const, name: nsName, source: namespaceKey, codebase: {} as Record<string, ItemRecord> };
        nsRecord.codebase[fnName] = record;
        codebase[nsName] = nsRecord;
        const desc = parsed.description ? `: ${parsed.description}` : '';
        procedureNames.push(`${nsName}.${fnName}${desc}`);
      }
      // Also expose at top level if name is unambiguous so the executor can call e.g. `await reproducePytest(...)`.
      if (!(fnName in codebase)) {
        codebase[fnName] = record;
      }
    } catch (err) {
      warnings.push(`Skipped invalid .nl procedure ${rel}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const kernelDir = join(root, 'kernel');
  if (existsSync(kernelDir)) {
    for (const entry of readdirSync(kernelDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isFile() && extname(entry.name) === '.nl') {
        addNlFile(join(kernelDir, entry.name), 'kernel');
      }
    }
  }

  for (const pkg of bundle.mounted) {
    for (const nlFile of pkg.nlFiles) {
      addNlFile(nlFile, pkg.id);
    }
  }

  return { codebase, procedureNames: procedureNames.sort(), warnings };
}

async function acquireRuntime(
  config: ModelRunnerConfig,
  extra: {
    programRoot: string;
    services: Record<string, object>;
    compiler?: NatlangRuntimeOptions['compiler'];
    trace: (tr: InvocationTrace) => void;
    capturedTurns: Record<string, unknown>[];
  },
): Promise<AcquiredRuntime> {
  const callsOption = config.callStoreDir ? openMachineStore(resolve(config.callStoreDir)) : (false as const);
  const attachCapture = (inner: ModelDriver): ModelDriver =>
    wrapDriver(inner, {
      turn: async (request, signal) => {
        const effReq = {
          ...request,
          ...(config.rlCapture ? { exact_ids: true as const } : {}),
          ...(typeof config.temperature === 'number' ? { temperature: config.temperature } : {}),
        };
        const response = await inner(effReq, signal);
        extra.capturedTurns.push(trajectoryTurn(effReq, response));
        return response;
      },
    });

  if (config.driver) {
    const runtime = createNatlangRuntime({
      model: {
        driver: attachCapture(config.driver),
        id: config.modelId ?? 'custom-driver',
        ...(config.maxTurns ? { maxTurns: config.maxTurns } : {}),
      },
      programRoot: extra.programRoot,
      services: extra.services,
      ...(extra.compiler ? { compiler: extra.compiler } : {}),
      calls: callsOption,
      trace: extra.trace,
    });
    return {
      runtime,
      modelId: config.modelId ?? 'custom-driver',
      close: async () => {
        runtime.close();
      },
    };
  }

  const hasExplicitSelector = Boolean(config.profile || config.provider || config.model);
  const configured = await natlangRuntime({
    profile: config.profile,
    provider: config.provider,
    model: config.model,
    ...(hasExplicitSelector ? { environment: namedModelEnvironment(process.env) } : {}),
    programRoot: extra.programRoot,
    compiled: false, // Domain bundle supplies exact mounted compiled artifacts & scoped KB.
    wrapDriver: attachCapture,
    runtime: {
      services: extra.services,
      ...(extra.compiler ? { compiler: extra.compiler } : {}),
      calls: callsOption,
      trace: extra.trace,
    },
  });
  await configured.prepare();
  return {
    runtime: configured.runtime,
    modelId: configured.executorIdentity.id,
    close: () => configured.close(),
  };
}

const EXECUTOR_NL_SOURCE = `---
description: Solve a domain task inside the resettable sandbox using env tools, mounted package playbooks, and domain .nl procedures.
args:
  taskPrompt: string
  domain: string
  mountedPackages: string[]
  mountedProcedures: string[]
  mountedPlaybooks: string
  workspaceFiles: string[]
returns: { summary: string; editedFiles: string[]; capabilitiesUsed: string[] }
---
Solve \`taskPrompt\` directly inside the sandbox using the \`env\` service in \`eval\`.

1. Inspect files or state directly with \`await env.listFiles(dir?)\`, \`await env.readFile(path)\`, or \`await env.exec(command)\` — act directly in \`eval\` rather than delegating to new ad-hoc \`nl\` calls.
2. Run required shell commands and make minimal file edits directly with \`await env.exec(command)\` and \`await env.writeFile(path, content)\` (passing a plain string such as \`res.stdout\`, making parent directories as needed).
3. Follow the guidance in \`mountedPlaybooks\`, and call a procedure from \`mountedProcedures\` only when its description directly matches a concrete subproblem.
4. Verify your created or edited artifacts directly with \`await env.readFile(path)\` or \`await env.exec(verifyCmd)\`, record key checkpoints with \`milestones.record(name)\`, and return \`{ summary, editedFiles, capabilitiesUsed }\`.
`;

const ARCHITECT_NL_SOURCE = `---
description: Improve the candidate living domain codebase after a failed executor attempt.
args:
  taskPrompt: string
  verifierOutput: string
  executorActions: string
  mountedPackages: string[]
  candidateFiles: string[]
  traceSummary: string
returns: { actionKind: "shared_package_edit" | "refactor" | "compile" | "retire"; decisionSummary: string }
---
You are the Architect maintaining a living domain-expert NatLang codebase.

1. Read \`taskPrompt\`, the exact failure diagnostics in \`verifierOutput\`, the executor's actual \`executorActions\`, and \`traceSummary\` to pinpoint why the local executor failed.
2. Use \`domainFs.listFiles()\`, \`domainFs.readFile(relPath)\`, \`domainFs.writeFile(relPath, content)\`, and \`domainFs.checkDomain()\` to make a concise, high-signal, reusable improvement inside the candidate domain codebase: keep \`SKILL.md\` short (~2-4 KB) with universal domain rules, and add focused \`.nl\` procedures for recurring multi-step workflows.
3. For topic-specific or tool-specific lessons (e.g. a particular CLI flag, file format, or corner case), prefer \`kb.add({ scope, text, kind?, pkg? })\` (using \`pkg:<name>\` or \`domain:<name>\`) keeping each KB entry concise (~200-500 chars) and rich in exact topic/tool keywords so it is retrieved only when relevant instead of bloating \`SKILL.md\` or unrelated prompts; inspect existing lessons with \`kb.list(pkg?)\` first to avoid duplicates.
4. Call \`domainFs.checkDomain()\` after editing any \`.nl\` file to ensure zero syntax or type errors before returning.
5. Keep all guidance general, concise, and directly executable for a small local model (keep playbooks short and use self-contained patterns rather than undefined placeholder shell variables that a small model might execute verbatim).
6. Return \`{ actionKind, decisionSummary }\` summarizing the edit.
`;

/**
 * Create a real NatLang model-driven Executor that mounts live `.nl` procedures from the domain
 * kernel + mounted packages, operates on the resettable sandbox via `services.env`, and records
 * milestones, full CallStore graphs, token/turn usage, and exercised capabilities.
 */
export function createNatlangDomainExecutor(config: ModelRunnerConfig = {}): DomainExecutorFn {
  return async ({ task, env, bundle, domainRoot }) => {
    const traces: InvocationTrace[] = [];
    const capturedTurns: Record<string, unknown>[] = [];
    const actions: Array<{ tool: string; args: unknown; ok: boolean }> = [];
    const rawService = env.asNatlangService();

    const { codebase, procedureNames } = loadMountedDomainProcedures(domainRoot, bundle);
    const solveTask = defineNatlang(EXECUTOR_NL_SOURCE, {
      name: 'evolveDomainExecutor',
      codebase,
    }) as (
      taskPrompt: string,
      domain: string,
      mountedPackages: string[],
      mountedProcedures: string[],
      mountedPlaybooks: string,
      workspaceFiles: string[],
    ) => Promise<{ summary: string; editedFiles: string[]; capabilitiesUsed: string[] }>;

    const auditedEnvService = {
      listFiles: async (relDir?: string | { dir?: string; path?: string }) => {
        const res = await rawService.listFiles(relDir);
        actions.push({ tool: 'env.listFiles', args: { relDir }, ok: true });
        return res;
      },
      readFile: async (relPath: string) => {
        try {
          const res = await rawService.readFile(relPath);
          actions.push({ tool: 'env.readFile', args: { relPath }, ok: true });
          return res;
        } catch (err) {
          actions.push({
            tool: 'env.readFile',
            args: { relPath, error: String(err instanceof Error ? err.message : err).slice(0, 240) },
            ok: false,
          });
          throw err;
        }
      },
      ...(rawService.chmod
        ? {
            chmod: async (relPath: string, mode: number | string) => {
              try {
                const res = await rawService.chmod!(relPath, mode);
                actions.push({ tool: 'env.chmod', args: { relPath, mode }, ok: true });
                return res;
              } catch (err) {
                actions.push({
                  tool: 'env.chmod',
                  args: { relPath, mode, error: String(err instanceof Error ? err.message : err).slice(0, 240) },
                  ok: false,
                });
                throw err;
              }
            },
          }
        : {}),
      ...(rawService.mkdir
        ? {
            mkdir: async (relPath: string) => {
              const res = await rawService.mkdir!(relPath);
              actions.push({ tool: 'env.mkdir', args: { relPath }, ok: true });
              return res;
            },
          }
        : {}),
      ...(rawService.exists
        ? {
            exists: async (relPath: string) => {
              const res = await rawService.exists!(relPath);
              actions.push({ tool: 'env.exists', args: { relPath, exists: res }, ok: true });
              return res;
            },
          }
        : {}),
      writeFile: async (relPath: string, content: string) => {
        const bytes = typeof content === 'string' ? content.length : -1;
        try {
          const res = await rawService.writeFile(relPath, content);
          actions.push({ tool: 'env.writeFile', args: { relPath, bytes }, ok: true });
          return res;
        } catch (err) {
          actions.push({
            tool: 'env.writeFile',
            args: { relPath, bytes, error: String(err instanceof Error ? err.message : err).slice(0, 240) },
            ok: false,
          });
          throw err;
        }
      },
      exec: async (command: string, opts?: Parameters<typeof rawService.exec>[1]) => {
        const res = await rawService.exec(command, opts);
        const stderrSnippet = res.stderr ? String(res.stderr).trim().slice(-240) : '';
        actions.push({
          tool: 'env.exec',
          args: {
            command,
            exitCode: res.exitCode,
            ...(stderrSnippet ? { stderr: stderrSnippet } : {}),
            ...(res.timedOut ? { timedOut: true } : {}),
          },
          ok: res.exitCode === 0 && !res.blocked && !res.timedOut,
        });
        return res;
      },
      snapshot: async (label?: string) => {
        const res = await rawService.snapshot(label);
        actions.push({ tool: 'env.snapshot', args: { label }, ok: true });
        return res;
      },
      restore: async (snapshotId: string) => {
        const res = await rawService.restore(snapshotId);
        actions.push({ tool: 'env.restore', args: { snapshotId }, ok: true });
        return res;
      },
    };

    const milestonesService = {
      record: (name: string, evidence?: Record<string, unknown>) => {
        const ev = milestone(name, evidence);
        actions.push({ tool: 'milestones.record', args: { name }, ok: true });
        return ev;
      },
    };

    const acquired = await acquireRuntime(config, {
      programRoot: domainRoot,
      services: { env: auditedEnvService, milestones: milestonesService },
      compiler: {
        ...(bundle.compiled.compiledDecisions.size ? { compiledDecisions: bundle.compiled.compiledDecisions } : {}),
        ...(bundle.compiled.crispFastPaths.size ? { crispFastPaths: bundle.compiled.crispFastPaths } : {}),
        ...(bundle.compiled.experienceKb ? { experienceKb: bundle.compiled.experienceKb } : {}),
      },
      trace: (tr) => {
        traces.push(tr);
      },
      capturedTurns,
    });

    try {
      const workspaceFiles = await env.listFiles();
      let output: { summary: string; editedFiles: string[]; capabilitiesUsed: string[] } | undefined;
      let failureMode: string | undefined;
      const maxSeconds = config.maxSeconds ?? (config.driver ? undefined : 60);
      const signal = maxSeconds ? AbortSignal.timeout(maxSeconds * 1000) : undefined;
      try {
        output = await acquired.runtime.run(
          () =>
            solveTask(
              task.prompt,
              task.domain,
              bundle.mountedNames,
              procedureNames,
              bundle.combinedSkillText,
              workspaceFiles.slice(0, 200),
            ),
          signal ? { signal } : undefined,
        );
      } catch (err) {
        failureMode = err instanceof Error ? err.message : String(err);
      }
      const stats = summarizeTraces(traces);
      const trajectory = compactCaptures(capturedTurns) as Record<string, unknown>[];
      const executionGraph = extractExecutionGraph(traces);
      // Surface concrete eval/tool diagnostics (e.g. unbound-name, typescript-syntax, TypeError)
      // to the Architect so it never has to guess blindly when 0 env.* calls succeeded.
      const seenEvalErrors = new Set<string>();
      for (const turn of trajectory) {
        const ctx = Array.isArray(turn.context) ? (turn.context as Array<{ role?: string; content?: unknown }>) : [];
        const last = ctx[ctx.length - 1];
        if (!last || last.role !== 'tool') continue;
        const text = typeof last.content === 'string' ? last.content.trim() : '';
        if (
          /^(?:\d+:\d+\s+)?(?:unbound-name|typescript-syntax|invalid-binding|callable-scope|TypeError|ReferenceError|SyntaxError|Error):/m.test(
            text,
          ) ||
          text.includes('does not exist yet')
        ) {
          const snippet = text.split('\n').slice(0, 3).join(' | ').slice(0, 260);
          if (snippet && !seenEvalErrors.has(snippet) && seenEvalErrors.size < 4) {
            seenEvalErrors.add(snippet);
            actions.push({ tool: 'eval', args: { error: snippet }, ok: false });
          }
        }
      }
      const evalErrorDigest = seenEvalErrors.size ? ` | evalErrors: ${[...seenEvalErrors].join(' ; ')}` : '';
      const exercised = [
        ...new Set([
          ...(Array.isArray(output?.capabilitiesUsed) ? output.capabilitiesUsed.map(String) : []),
          ...stats.calledProcedures,
        ]),
      ];

      return {
        output: output ?? null,
        modelId: acquired.modelId,
        ...(stats.rootCallId ? { callId: stats.rootCallId } : {}),
        ...(config.callStoreDir ? { callStoreDir: resolve(config.callStoreDir) } : {}),
        turns: stats.turns,
        tokens: stats.tokens,
        compiledHit: stats.compiledHit,
        exercisedCapabilities: exercised,
        actions,
        ...(trajectory.length ? { trajectory } : {}),
        ...(executionGraph.length ? { executionGraph } : {}),
        traceSummary: `${output?.summary ?? (failureMode ? `executor error: ${failureMode}` : 'executor completed')}${evalErrorDigest}`,
        ...(failureMode ? { failureMode } : {}),
      };
    } finally {
      await acquired.close();
    }
  };
}

function listCandidateFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.natlang') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && !entry.name.endsWith('.d.nl.ts')) {
        out.push(relative(root, full).split(sep).join('/'));
      }
    }
  };
  walk(root);
  return out.sort();
}

/**
 * Create a real NatLang model-driven Architect that inspects a failed attempt and edits the isolated
 * `candidateDomainRoot` copy (playbooks, `.nl` procedures, manifests, or scoped KB lessons) with
 * built-in `checkDomain()` verification before returning.
 */
export function createNatlangDomainArchitect(
  config: ModelRunnerConfig & { isStrongerModel?: boolean } = {},
): DomainArchitectFn {
  const evolveCandidate = defineNatlang(ARCHITECT_NL_SOURCE, { name: 'evolveDomainArchitect' }) as (
    taskPrompt: string,
    verifierOutput: string,
    executorActions: string,
    mountedPackages: string[],
    candidateFiles: string[],
    traceSummary: string,
  ) => Promise<{
    actionKind: 'shared_package_edit' | 'refactor' | 'compile' | 'retire';
    decisionSummary: string;
  }>;

  return async ({ task, candidateDomainRoot, bundle, initialRun, initialVerification }) => {
    const traces: InvocationTrace[] = [];
    const capturedTurns: Record<string, unknown>[] = [];
    const safeResolve = (relPath: string): string => {
      const abs = resolve(candidateDomainRoot, relPath);
      const rel = relative(candidateDomainRoot, abs);
      if (rel.startsWith('..') || rel.startsWith('/')) {
        throw new Error(`Architect path "${relPath}" escapes candidate domain root.`);
      }
      return abs;
    };

    const domainFs = {
      listFiles: () => listCandidateFiles(candidateDomainRoot),
      readFile: (relPath: string) => readFileSync(safeResolve(relPath), 'utf8'),
      writeFile: (relPath: string, content: string) => {
        const abs = safeResolve(relPath);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, 'utf8');
        return { ok: true, path: relPath };
      },
      checkDomain: () => {
        const res = checkProject(candidateDomainRoot);
        return {
          ok: res.diagnostics.filter((d) => d.severity === 'error').length === 0,
          diagnostics: res.diagnostics.map((d) => ({
            severity: d.severity,
            file: d.file ? relative(candidateDomainRoot, d.file) : undefined,
            message: d.message,
          })),
        };
      },
    };

    const kbTargetRoot = (pkg?: string): string => {
      if (!pkg) return candidateDomainRoot;
      const pkgDir = safeResolve(join('packages', pkg));
      if (!existsSync(pkgDir)) throw new Error(`Unknown package "${pkg}" in candidate domain.`);
      return pkgDir;
    };

    const kb = {
      list: (pkg?: string) => openProjectKb(kbTargetRoot(pkg)).list(),
      add: (req: { scope?: string; text: string; kind?: 'success' | 'repair' | 'doc' | 'guidance'; pkg?: string }) => {
        const scopeRaw = req.scope ?? (req.pkg ? `pkg:${req.pkg}` : `domain:${task.domain}`);
        if (!isExperienceScope(scopeRaw)) {
          throw new Error(`Invalid KB scope "${scopeRaw}".`);
        }
        return openProjectKb(kbTargetRoot(req.pkg)).curate({
          action: 'ADD_NEW',
          scope: scopeRaw as ExperienceScope,
          kind: req.kind ?? 'repair',
          text: req.text,
          taskIds: [task.id],
          ...(task.sourceGroup ? { sourceGroups: [task.sourceGroup] } : {}),
        });
      },
    };

    const acquired = await acquireRuntime(config, {
      programRoot: candidateDomainRoot,
      services: { domainFs, kb },
      trace: (tr) => {
        traces.push(tr);
      },
      capturedTurns,
    });

    try {
      const files = listCandidateFiles(candidateDomainRoot);
      const verifierOutput = [
        initialVerification.summary,
        initialVerification.stdout ? `STDOUT:\n${initialVerification.stdout.slice(-1800)}` : '',
        initialVerification.stderr ? `STDERR:\n${initialVerification.stderr.slice(-1000)}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      const executorActions = JSON.stringify((initialRun.actions ?? []).slice(0, 30), null, 2).slice(0, 2000);
      let out:
        | { actionKind: 'shared_package_edit' | 'refactor' | 'compile' | 'retire'; decisionSummary: string }
        | undefined;
      const maxSeconds = config.maxSeconds ?? (config.driver ? undefined : 60);
      const signal = maxSeconds ? AbortSignal.timeout(maxSeconds * 1000) : undefined;
      try {
        out = await acquired.runtime.run(
          () =>
            evolveCandidate(
              task.prompt,
              verifierOutput,
              executorActions,
              bundle.mountedNames,
              files,
              initialRun.traceSummary ?? '',
            ),
          signal ? { signal } : undefined,
        );
      } catch {
        // If architect quiesces or fails after editing candidate files, return null so candidate is safely discarded.
        return null;
      }
      const stats = summarizeTraces(traces);
      const trajectory = compactCaptures(capturedTurns) as Record<string, unknown>[];
      const executionGraph = extractExecutionGraph(traces);
      return {
        actionKind: out?.actionKind ?? 'shared_package_edit',
        architectModelId: acquired.modelId,
        usedStrongerModel: config.isStrongerModel,
        ...(stats.rootCallId ? { callId: stats.rootCallId } : {}),
        ...(config.callStoreDir ? { callStoreDir: resolve(config.callStoreDir) } : {}),
        architectTokens: stats.tokens,
        decisionSummary: out?.decisionSummary ?? 'Updated candidate domain codebase',
        note: out?.decisionSummary,
        ...(trajectory.length ? { trajectory } : {}),
        ...(executionGraph.length ? { executionGraph } : {}),
      };
    } finally {
      await acquired.close();
    }
  };
}
