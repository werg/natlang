/**
 * Real NatLang model-driven Executor & Architect runners for `natlang evolve run`.
 *
 * Connects the living domain evolution loop directly to `natlangRuntime` / `createNatlangRuntime`,
 * `defineNatlang`, persistent `CallStore` trajectory recording, mounted package playbooks + scoped
 * KB + compiled artifacts, and resettable sandbox host services (`env.asNatlangService()`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { natlangRuntime } from '../configured-runtime.js';
import { openMachineStore } from '../platform/machine-store.js';
import { createNatlangRuntime } from '../platform/node.js';
import { defineNatlang } from '../runtime/callable.js';
import { milestone } from '../runtime/milestones.js';
import type { InvocationTrace, ModelDriver, NatlangRuntime, NatlangRuntimeOptions } from '../runtime/runtime.js';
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
};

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
} {
  let tokens = 0;
  let turns = 0;
  let compiledHit = false;
  for (const tr of traces) {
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
  return {
    tokens,
    turns: Math.max(turns, traces.length),
    compiledHit,
    ...(traces[0]?.callId ? { rootCallId: traces[0].callId } : {}),
  };
}

async function acquireRuntime(
  config: ModelRunnerConfig,
  extra: {
    programRoot: string;
    services: Record<string, object>;
    compiler?: NatlangRuntimeOptions['compiler'];
    trace: (tr: InvocationTrace) => void;
  },
): Promise<AcquiredRuntime> {
  const callsOption = config.callStoreDir ? openMachineStore(resolve(config.callStoreDir)) : (false as const);

  if (config.driver) {
    const runtime = createNatlangRuntime({
      model: {
        driver: config.driver,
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

  const configured = await natlangRuntime({
    profile: config.profile,
    provider: config.provider,
    model: config.model,
    programRoot: extra.programRoot,
    compiled: false, // Domain bundle supplies exact mounted compiled artifacts & scoped KB.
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
description: Solve a domain task inside the resettable sandbox using mounted package playbooks.
args:
  taskPrompt: string
  domain: string
  mountedPackages: string[]
  mountedPlaybooks: string
  workspaceFiles: string[]
returns: { summary: string; editedFiles: string[]; capabilitiesUsed: string[] }
---
Solve the task described in \`taskPrompt\` inside the sandbox exposed through the \`env\` service.

1. Available tools on \`env\`: \`listFiles(dir?)\`, \`readFile(path)\`, \`writeFile(path, content)\`, \`exec(command)\`, \`snapshot(label?)\`, \`restore(snapshotId)\`.
2. Call \`milestones.record(name, evidence?)\` whenever you reach key checkpoints (such as "reproduce-failure", "localize-fault", "minimal-patch", "verify-preserved-behavior").
3. Follow the guidance in \`mountedPlaybooks\`. Keep edits minimal, reproduce before editing when possible, and verify via \`env.exec\` before returning.
4. Return \`{ summary, editedFiles, capabilitiesUsed }\` listing the files you edited and the capabilities you actually exercised.
`;

const ARCHITECT_NL_SOURCE = `---
description: Improve the candidate living domain codebase after a failed executor attempt.
args:
  taskPrompt: string
  verifierSummary: string
  mountedPackages: string[]
  candidateFiles: string[]
  traceSummary: string
returns: { actionKind: "shared_package_edit" | "refactor" | "compile" | "retire"; decisionSummary: string }
---
You are the Architect maintaining a living domain-expert NatLang codebase.

1. The executor failed on \`taskPrompt\` with verifier output \`verifierSummary\` and trace summary \`traceSummary\`.
2. Use \`domainFs.listFiles()\`, \`domainFs.readFile(relPath)\`, and \`domainFs.writeFile(relPath, content)\` to make a clean, reusable improvement inside the candidate domain codebase (such as refining a package \`SKILL.md\` playbook or \`.nl\` procedure).
3. Never write one-off hacks targeting a specific task ID or repo name; keep guidance reusable across unfamiliar workspaces.
4. Return \`{ actionKind, decisionSummary }\` summarizing the edit.
`;

/**
 * Create a real NatLang model-driven Executor that operates on the resettable sandbox via
 * `services.env` (`readFile`, `writeFile`, `listFiles`, `exec`, `snapshot`, `restore`) and records
 * milestones, full CallStore graphs, token/turn usage, and exercised capabilities.
 */
export function createNatlangDomainExecutor(config: ModelRunnerConfig = {}): DomainExecutorFn {
  const solveTask = defineNatlang(EXECUTOR_NL_SOURCE, { name: 'evolveDomainExecutor' }) as (
    taskPrompt: string,
    domain: string,
    mountedPackages: string[],
    mountedPlaybooks: string,
    workspaceFiles: string[],
  ) => Promise<{ summary: string; editedFiles: string[]; capabilitiesUsed: string[] }>;

  return async ({ task, env, bundle, domainRoot }) => {
    const traces: InvocationTrace[] = [];
    const actions: Array<{ tool: string; args: unknown; ok: boolean }> = [];
    const rawService = env.asNatlangService();

    const auditedEnvService = {
      listFiles: async (relDir?: string) => {
        const res = await rawService.listFiles(relDir);
        actions.push({ tool: 'env.listFiles', args: { relDir }, ok: true });
        return res;
      },
      readFile: async (relPath: string) => {
        const res = await rawService.readFile(relPath);
        actions.push({ tool: 'env.readFile', args: { relPath }, ok: true });
        return res;
      },
      writeFile: async (relPath: string, content: string) => {
        const res = await rawService.writeFile(relPath, content);
        actions.push({ tool: 'env.writeFile', args: { relPath, bytes: content.length }, ok: true });
        return res;
      },
      exec: async (command: string, opts?: Parameters<typeof rawService.exec>[1]) => {
        const res = await rawService.exec(command, opts);
        actions.push({ tool: 'env.exec', args: { command }, ok: res.exitCode === 0 && !res.blocked });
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
    });

    try {
      const workspaceFiles = await env.listFiles();
      const output = await acquired.runtime.run(() =>
        solveTask(
          task.prompt,
          task.domain,
          bundle.mountedNames,
          bundle.combinedSkillText,
          workspaceFiles.slice(0, 200),
        ),
      );
      const stats = summarizeTraces(traces);
      const exercised = Array.isArray(output?.capabilitiesUsed) ? output.capabilitiesUsed.map(String) : [];

      return {
        output,
        modelId: acquired.modelId,
        ...(stats.rootCallId ? { callId: stats.rootCallId } : {}),
        ...(config.callStoreDir ? { callStoreDir: resolve(config.callStoreDir) } : {}),
        turns: stats.turns,
        tokens: stats.tokens,
        compiledHit: stats.compiledHit,
        exercisedCapabilities: exercised,
        actions,
        traceSummary: output?.summary ?? 'executor completed',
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
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(relative(root, full).split(sep).join('/'));
    }
  };
  walk(root);
  return out.sort();
}

/**
 * Create a real NatLang model-driven Architect that inspects a failed attempt and edits the isolated
 * `candidateDomainRoot` copy (playbooks, `.nl` procedures, or manifests) transactionally.
 */
export function createNatlangDomainArchitect(
  config: ModelRunnerConfig & { isStrongerModel?: boolean } = {},
): DomainArchitectFn {
  const evolveCandidate = defineNatlang(ARCHITECT_NL_SOURCE, { name: 'evolveDomainArchitect' }) as (
    taskPrompt: string,
    verifierSummary: string,
    mountedPackages: string[],
    candidateFiles: string[],
    traceSummary: string,
  ) => Promise<{
    actionKind: 'shared_package_edit' | 'refactor' | 'compile' | 'retire';
    decisionSummary: string;
  }>;

  return async ({ task, candidateDomainRoot, bundle, initialRun, initialVerification }) => {
    const traces: InvocationTrace[] = [];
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
    };

    const acquired = await acquireRuntime(config, {
      programRoot: candidateDomainRoot,
      services: { domainFs },
      trace: (tr) => {
        traces.push(tr);
      },
    });

    try {
      const files = listCandidateFiles(candidateDomainRoot);
      const out = await acquired.runtime.run(() =>
        evolveCandidate(
          task.prompt,
          initialVerification.summary,
          bundle.mountedNames,
          files,
          initialRun.traceSummary ?? '',
        ),
      );
      const stats = summarizeTraces(traces);
      return {
        actionKind: out?.actionKind ?? 'shared_package_edit',
        architectModelId: acquired.modelId,
        usedStrongerModel: config.isStrongerModel,
        ...(stats.rootCallId ? { callId: stats.rootCallId } : {}),
        architectTokens: stats.tokens,
        decisionSummary: out?.decisionSummary ?? 'Updated candidate domain codebase',
        note: out?.decisionSummary,
      };
    } finally {
      await acquired.close();
    }
  };
}
