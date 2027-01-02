/**
 * Real NatLang model-driven Executor & Architect runners for `natlang evolve run`.
 *
 * Connects the living domain evolution loop directly to `natlangRuntime` / `createNatlangRuntime`,
 * `defineNatlang`, mounted `.nl` procedures from `<domainRoot>/kernel/*.nl` + mounted packages,
 * persistent `CallStore` trajectory recording, scoped KB + compiled artifacts, and resettable
 * sandbox host services (`env.asNatlangService()`).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { loadProgramWeights } from '../adaptation/weights/program-weights.js';
import {
  PerCallPackageAdapterRouter,
  parseDomainPackageAdapterConfig,
  wrapDriverWithPackageMoERouting,
  type PackageMoERoute,
} from '../calls/moe-routing.js';
import { checkProject } from '../compiler/node-project.js';
import { natlangRuntime } from '../configured-runtime.js';
import { namedModelEnvironment } from '../model/config.js';
import { isExperienceScope, type ExperienceScope } from '../memory/experience-kb.js';
import { retrieveFromProjectKbEntries } from '../memory/project-kb.js';
import { openUnifiedMemory } from '../memory/unified-store.js';
import { openMachineStore } from '../platform/machine-store.js';
import { createNatlangRuntime } from '../platform/node.js';
import { defineNatlang, invokeAt } from '../runtime/callable.js';
import { shownCharsFor } from '../native/cutoff.js';
import { registerNativeAgentHooks } from '../native/agent.js';
import { hexDigest } from '../native/hash.js';
import type { ModelTurnRequest } from '../protocol/model.js';
import { isNeuraleseRef, NeuraleseUnsupportedError, supportsNeuralese } from '../native/neuralese.js';
import { readNeuraleseForCurrentTask } from '../neuralese/combinators.js';
import { prepareFusion } from '../fusion/prepare.js';
import { parseFusionSettings, type FusionSettings } from '../fusion/settings.js';
import { iterateOn } from '../runtime/iterate.js';
import {
  askBatch as runtimeAskBatch,
  compressOutput as runtimeCompressOutput,
  ensureNativeCompactionCapture,
  registerContextHelperHooks,
  type AskBatchOptions,
  type CompressOutputOptions,
} from '../runtime/context-helpers.js';
import {
  parseDurableSupportStoreEnv,
  recordDelayedOutcome,
  recordVerifiedJitSupport,
  type JitCompilerConfig,
} from '../runtime/jit.js';
import { loadCallableFolder, type ItemRecord, type ModuleRecord, type NatlangRecord } from '../runtime/loader.js';
import { nodeSourceFiles } from '../runtime/node-source-files.js';
import { wrapDriver } from '../runtime/driver.js';
import { milestone } from '../runtime/milestones.js';
import { untrusted } from '../runtime/surface.js';
import { compactCaptures, trajectoryTurn } from '../runtime/trajectory.js';
import type { InvocationTrace, ModelDriver, NatlangRuntime, NatlangRuntimeOptions } from '../runtime/runtime.js';
import { discoverDomainPackages, matchDomainPackages, type MountedDomainBundle } from '../package/domain-packages.js';
import { formatExemplarsSection, selectDiverseExemplars } from './exemplar-bank.js';
import type { DomainArchitectFn, DomainConsolidatorFn, DomainExecutorFn } from './loop.js';
import {
  createSimulatedEnterpriseToolHost,
  type SimulatedEnterpriseToolHost,
} from './simulated-tools.js';
import {
  evaluateCandidateActionSignals,
  formatCriticFeedbackForRepair,
  hasWorkspaceChanges,
  normalizeWorkspaceRelPath,
  reconcileBorderlineConsensus,
  resolveSpecCriticEnabled,
  runAdversarialSpecCritic,
  type BorderlineConsensusOptions,
  type ConsensusItemInput,
  type SpecViolation,
} from './spec-critic.js';

export type ModelRunnerConfig = {
  profile?: string;
  provider?: string;
  model?: string;
  /** Optional OpenAI-compatible base URL override (e.g. for a dedicated frontier Architect or reference server). */
  server?: string;
  /** Optional API key override paired with `server` (never falls back to executor's key when explicitly set). */
  apiKey?: string;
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
  /** Optional nucleus sampling override (`top_p`). Defaults to `0.95` when `temperature > 0` to prevent repetition loops (set `1.0` to opt out). */
  topP?: number;
  /** Optional explicit runtime seed policy. When omitted and `temperature > 0`, defaults to `{ mode: 'backend' }` so parallel rollouts do not share a `root: 0` derived seed. */
  seed?: NatlangRuntimeOptions['seed'];
  /** Per-turn completion token cap preventing single-turn runaway loops on 128k-context servers (default `8192`, matching Tinker RL; set `0` to disable). */
  maxTurnTokens?: number;
  /** Optional path to program weights / LoRA adapter / soft-state bundle (auto-discovered from `<domainRoot>/.natlang/weights` on native servers). */
  weightsPath?: string;
  /** Optional Mode-P T3 live compile-site JIT endpoint URL for local adapter / soft-prompt adaptation. */
  compileSiteUrl?: string;
  /** Optional explicit JIT compiler config (e.g. for tests or custom compile-site clients). */
  jit?: JitCompilerConfig;
  /** Optional calibrated System-1 Decision Head path/URL. */
  decisionHead?: string;
  /** Optional explicit Neuralese runtime options (for custom native drivers/tests). */
  neuralese?: NatlangRuntimeOptions['neuralese'];
  /** Optional call-graph fusion toggle/settings (default on; `false` or `NATLANG_NO_FUSION=1` opts out). */
  fusion?: boolean | FusionSettings;
  /** Opt-in adversarial spec-critic pre-return contract audit + bounded repair round (default false; env `NATLANG_SPEC_CRITIC=1`). */
  specCritic?: boolean;
  /** Maximum bounded repair rounds after a spec-critic violation (default 1; set 0 to audit without repair). */
  specCriticMaxRepairs?: number;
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
  criticDriver: ModelDriver;
  modelId: string;
  close: () => Promise<void>;
};

function summarizeTraces(traces: readonly InvocationTrace[]): {
  tokens: number;
  turns: number;
  compiledHit: boolean;
  rootCallId?: string;
  calledProcedures: string[];
  nestedChildCalls: number;
  retrievedKbIds: string[];
  appliedKbIds: string[];
  activeWeightAdapters: string[];
  activeSoftStates: string[];
} {
  let tokens = 0;
  let turns = 0;
  let compiledHit = false;
  let nestedChildCalls = 0;
  const calledProcedures = new Set<string>();
  const retrievedKbIds = new Set<string>();
  const appliedKbIds = new Set<string>();
  const activeWeightAdapters = new Set<string>();
  const activeSoftStates = new Set<string>();
  for (const tr of traces) {
    if (tr.parentCallId !== null && tr.parentCallId !== undefined) {
      nestedChildCalls += 1;
    }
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
      } else if (ev.kind === 'experience_kb') {
        if (Array.isArray(ev.retrieved_ids)) {
          for (const id of ev.retrieved_ids) if (typeof id === 'string' && id) retrievedKbIds.add(id);
        }
        if (Array.isArray(ev.applied_ids)) {
          for (const id of ev.applied_ids) if (typeof id === 'string' && id) appliedKbIds.add(id);
        }
      } else if (ev.kind === 'jit_compile_bound') {
        const aid = typeof ev.adapter_id === 'string'
          ? ev.adapter_id
          : (typeof ev.adapterId === 'string' ? ev.adapterId : '');
        if (aid) activeWeightAdapters.add(aid);
        const nid = typeof ev.native_state_id === 'string'
          ? ev.native_state_id
          : (typeof ev.nativeStateId === 'string' ? ev.nativeStateId : (typeof ev.stateId === 'string' ? ev.stateId : ''));
        if (nid) activeSoftStates.add(nid);
      } else if (ev.kind === 'soft_state_text') {
        const bid = typeof ev.binding === 'string' ? ev.binding : '';
        if (bid) activeSoftStates.add(bid);
      }
    }
    const prov = tr.adaptation as
      | { weights?: { effective?: readonly { id?: string }[]; soft?: { instructions?: { state?: string }; skills?: Record<string, { state?: string }> } } }
      | undefined;
    if (prov?.weights) {
      for (const eff of prov.weights.effective ?? []) {
        if (typeof eff?.id === 'string' && eff.id) activeWeightAdapters.add(eff.id);
      }
      if (typeof prov.weights.soft?.instructions?.state === 'string' && prov.weights.soft.instructions.state) {
        activeSoftStates.add(prov.weights.soft.instructions.state);
      }
      for (const sk of Object.values(prov.weights.soft?.skills ?? {})) {
        if (typeof sk?.state === 'string' && sk.state) activeSoftStates.add(sk.state);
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
    nestedChildCalls,
    retrievedKbIds: [...retrievedKbIds],
    appliedKbIds: [...appliedKbIds],
    activeWeightAdapters: [...activeWeightAdapters],
    activeSoftStates: [...activeSoftStates],
  };
}

function safeIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_$]/g, '_');
  return /^[A-Za-z_$]/.test(cleaned) ? cleaned : `fn_${cleaned}`;
}

function formatItemSignatures(prefix: string, items: Record<string, ItemRecord>, out: string[]): void {
  const rankKind = (item: ItemRecord): number => (item.kind === 'natlang' ? 0 : item.kind === 'module' ? 1 : 2);
  for (const [name, item] of Object.entries(items).sort(([a, ai], [b, bi]) => rankKind(ai) - rankKind(bi) || a.localeCompare(b))) {
    const qualified = prefix ? `${prefix}.${name}` : name;
    if (item.kind === 'natlang') {
      const nl = item as NatlangRecord;
      const argSig = Object.entries(nl.args ?? {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      const childNames = Object.keys(nl.codebase ?? {});
      const childNote = childNames.length ? ` [callable-folder children: ${childNames.join(', ')}]` : '';
      const desc = nl.description ? `: ${nl.description}` : '';
      out.push(`${qualified}(${argSig}) -> ${nl.returns} [nl]${desc}${childNote}`);
    } else if (item.kind === 'module') {
      const mod = item as ModuleRecord;
      const fnExports = Object.entries(mod.exports ?? {}).sort(([a], [b]) => a.localeCompare(b));
      if (fnExports.length) {
        const sameNamed = mod.exports?.[name];
        const primary = mod.exports?.default?.kind === 'function'
          ? mod.exports.default
          : sameNamed?.kind === 'function'
            ? sameNamed
            : undefined;
        if (primary) {
          const argSig = Object.entries(primary.args ?? {})
            .map(([k, v]) => `${k}: ${v}`)
            .join(', ');
          const doc = primary.doc ? `: ${primary.doc.split('\n')[0]}` : '';
          out.push(`${qualified}(${argSig}) -> ${primary.returns} [crisp TS]${doc}`);
        }
        for (const [expName, exp] of fnExports) {
          if (expName === 'default' || (primary && expName === name)) continue;
          if (exp.kind === 'function') {
            const argSig = Object.entries(exp.args ?? {})
              .map(([k, v]) => `${k}: ${v}`)
              .join(', ');
            const doc = exp.doc ? `: ${exp.doc.split('\n')[0]}` : '';
            out.push(`${qualified}.${expName}(${argSig}) -> ${exp.returns} [crisp TS]${doc}`);
          } else {
            out.push(`${qualified}.${expName}: ${exp.type ?? 'unknown'} [crisp TS]`);
          }
        }
      } else {
        out.push(`${qualified} [crisp TS module]`);
      }
      if (Object.keys(mod.codebase ?? {}).length) {
        formatItemSignatures(qualified, mod.codebase, out);
      }
    } else if (item.kind === 'namespace') {
      formatItemSignatures(qualified, item.codebase, out);
    }
  }
}

/**
 * Load all `.nl` procedures, callable folders (`foo.nl` + `foo/*`), and crisp `.ts` helper modules
 * from `<domainRoot>/kernel/` plus every mounted package using NatLang's canonical `loadCallableFolder`
 * loader so the Executor can call live authored `.nl` workflows AND crisp `.ts` helpers directly in `eval`.
 */
export interface PackagePreFlightContext {
  sh: (command: string, options?: { timeoutMs?: number }) => Promise<{ exitCode: number; stdout: string; stderr: string; timedOut?: boolean }>;
  read: (relPath: string) => Promise<string>;
  listFiles: (relDir?: string) => Promise<string[]>;
  workspaceFiles: string[];
  taskPrompt: string;
  domainId: string;
}

export interface PackagePreFlightResult {
  digest: string;
  executedHooks: string[];
  warnings: string[];
}

function loadPackageTsModuleSandboxed(
  pkgRootAbs: string,
  entryAbs: string,
  cache: Map<string, Record<string, unknown>>,
): Record<string, unknown> {
  const normEntry = resolve(entryAbs);
  const existing = cache.get(normEntry);
  if (existing) return existing;
  const rootWithSep = pkgRootAbs.endsWith(sep) ? pkgRootAbs : `${pkgRootAbs}${sep}`;
  if (normEntry !== pkgRootAbs && !normEntry.startsWith(rootWithSep)) {
    throw new Error(`preFlight import escapes package root: ${normEntry}`);
  }
  const source = readFileSync(normEntry, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: normEntry,
  }).outputText;
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  cache.set(normEntry, mod.exports);
  const localRequire = (specifier: string): unknown => {
    if (/^@natlang\/(?:node|browser|core)$/.test(specifier)) {
      return {
        __esModule: true,
        milestone,
        untrusted,
        compressOutput: async (input: unknown) => (typeof input === 'string' ? input.slice(0, 2000) : String(input ?? '')),
      };
    }
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
      throw new Error(`preFlight module may only import sibling files inside its package (got "${specifier}")`);
    }
    const base = resolve(dirname(normEntry), specifier.replace(/\.(?:ts|js|mjs|cjs)$/, ''));
    const candidates = [`${base}.ts`, join(base, 'index.ts')];
    const target = candidates.find((c) => existsSync(c));
    if (!target) {
      throw new Error(`Cannot resolve preFlight import "${specifier}" from ${normEntry}`);
    }
    return loadPackageTsModuleSandboxed(pkgRootAbs, target, cache);
  };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled) as (
    exports: Record<string, unknown>,
    require: (spec: string) => unknown,
    module: { exports: Record<string, unknown> },
    filename: string,
    dirname: string,
  ) => void;
  fn(mod.exports, localRequire, mod, normEntry, dirname(normEntry));
  cache.set(normEntry, mod.exports);
  return mod.exports;
}

/**
 * Deterministically run any exported `preFlight(ctx)` hooks across mounted packages before Turn 1.
 * Bounded per hook (12s timeout, <=3,000 chars) and total (<=6,000 chars); fail-safe so a throwing
 * hook never aborts an episode.
 */
export async function runMountedPackagePreFlightHooks(
  bundle: Pick<MountedDomainBundle, 'mounted'>,
  ctx: PackagePreFlightContext,
  options: { perHookTimeoutMs?: number; maxCharsPerHook?: number; maxTotalChars?: number } = {},
): Promise<PackagePreFlightResult> {
  const perHookTimeoutMs = Math.max(1000, options.perHookTimeoutMs ?? 12_000);
  const maxCharsPerHook = Math.max(400, options.maxCharsPerHook ?? 3_000);
  const maxTotalChars = Math.max(800, options.maxTotalChars ?? 6_000);
  const sections: string[] = [];
  const executedHooks: string[] = [];
  const warnings: string[] = [];
  let totalChars = 0;

  for (const pkg of bundle.mounted) {
    if (totalChars >= maxTotalChars) break;
    const preFlightPath = join(pkg.root, 'preFlight.ts');
    if (!existsSync(preFlightPath)) continue;
    try {
      const modCache = new Map<string, Record<string, unknown>>();
      const mod = loadPackageTsModuleSandboxed(resolve(pkg.root), preFlightPath, modCache);
      const hookFn = mod.preFlight;
      if (typeof hookFn !== 'function') continue;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const rawOut = await Promise.race([
        Promise.resolve((hookFn as (c: PackagePreFlightContext) => Promise<string | null> | string | null)(ctx)),
        new Promise<null>((resolveTimeout) => {
          timer = setTimeout(() => resolveTimeout(null), perHookTimeoutMs);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
      if (typeof rawOut !== 'string' || !rawOut.trim()) continue;
      let cleaned = rawOut.trim();
      if (cleaned.length > maxCharsPerHook) {
        cleaned = `${cleaned.slice(0, maxCharsPerHook - 18)}\n... [truncated]`;
      }
      const remaining = maxTotalChars - totalChars;
      if (cleaned.length > remaining) {
        cleaned = `${cleaned.slice(0, Math.max(200, remaining - 18))}\n... [truncated]`;
      }
      sections.push(cleaned);
      executedHooks.push(pkg.id);
      totalChars += cleaned.length;
    } catch (err) {
      warnings.push(`preFlight(${pkg.id}) failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    digest: sections.join('\n\n'),
    executedHooks,
    warnings,
  };
}

export function loadMountedDomainProcedures(
  domainRoot: string,
  bundle: Pick<MountedDomainBundle, 'mounted'>,
): {
  codebase: Record<string, ItemRecord>;
  procedureNames: string[];
  packageSites: Record<string, string[]>;
  warnings: string[];
} {
  const root = resolve(domainRoot);
  const files = nodeSourceFiles(root);
  const codebase: Record<string, ItemRecord> = {};
  const procedureNames: string[] = [];
  const packageSites: Record<string, string[]> = {};
  const warnings: string[] = [];

  const mountDir = (dirAbs: string, namespaceKey: string, packageId?: string) => {
    if (!existsSync(dirAbs)) return;
    const nsName = safeIdentifier(namespaceKey);
    try {
      const loaded = loadCallableFolder(dirAbs, files);
      const entries = Object.entries(loaded);
      if (!entries.length) return;
      // Mount unambiguous items ONCE at top-level so symbol counts do not double and trip `largeCallableScope`.
      // Only colliding items are nested under `codebase[nsName]`.
      const topLevelItems: Record<string, ItemRecord> = {};
      const collidingItems: Record<string, ItemRecord> = {};
      const mountedNamesForPkg: string[] = [];
      for (const [itemName, item] of entries) {
        if (!(itemName in codebase)) {
          codebase[itemName] = item;
          topLevelItems[itemName] = item;
          mountedNamesForPkg.push(itemName);
        } else {
          collidingItems[itemName] = item;
          mountedNamesForPkg.push(`${nsName}.${itemName}`);
        }
      }
      if (Object.keys(collidingItems).length) {
        codebase[nsName] = {
          kind: 'namespace',
          name: nsName,
          source: relative(root, dirAbs).split(sep).join('/') || namespaceKey,
          codebase: collidingItems,
        };
        formatItemSignatures(nsName, collidingItems, procedureNames);
      }
      if (Object.keys(topLevelItems).length) {
        formatItemSignatures('', topLevelItems, procedureNames);
      }
      if (packageId && mountedNamesForPkg.length) {
        packageSites[packageId] = mountedNamesForPkg;
      }
    } catch (err) {
      warnings.push(
        `Skipped invalid domain directory ${relative(root, dirAbs) || namespaceKey}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  mountDir(join(root, 'kernel'), 'kernel');
  for (const pkg of bundle.mounted) {
    mountDir(pkg.root, pkg.id, pkg.id);
  }

  return { codebase, procedureNames: [...new Set(procedureNames)].sort(), packageSites, warnings };
}

function isRunnableWeightsDir(dir: string): { path: string; manifest: Record<string, unknown> } | null {
  const resultPath = join(dir, 'result.json');
  const manifestPath = join(dir, 'manifest.json');
  const filePath = existsSync(resultPath) ? resultPath : (existsSync(manifestPath) ? manifestPath : null);
  if (!filePath) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.schema !== 'natlang.package-weights-manifest/1' &&
      parsed.schema !== 'natlang.sleep-compiler-package/1' &&
      parsed.schema !== 'natlang.sleep-compiler-state/1'
    ) {
      return { path: dir, manifest: parsed };
    }
  } catch {
    // Ignore malformed manifest.
  }
  return null;
}

/**
 * Discover per-package MoE adapter routes across all mounted packages that have runnable
 * `.natlang/weights` releases (including optional SGLang `shared_basis_core_fp32.safetensors`).
 */
export function discoverMountedPackageMoERoutes(
  programRoot: string,
  mountedPackages?: readonly string[],
  codebase?: Record<string, ItemRecord>,
  packageSites?: Readonly<Record<string, readonly string[]>>,
): { routes: PackageMoERoute[]; weightDirs: string[]; siteToPackage: Record<string, string> } {
  const routes: PackageMoERoute[] = [];
  const weightDirs: string[] = [];
  const siteToPackage: Record<string, string> = {};
  for (const pkg of mountedPackages ?? []) {
    const dir = join(programRoot, 'packages', pkg, '.natlang', 'weights');
    const runnable = isRunnableWeightsDir(dir);
    if (!runnable) continue;
    const parsed = parseDomainPackageAdapterConfig(runnable.manifest, pkg);
    if (!parsed) continue;
    const coreFile = join(dir, 'shared_basis_core_fp32.safetensors');
    const hasCore = existsSync(coreFile);
    const adapters = hasCore
      ? parsed.adapters.map((a) => (a.sharedBasisCores ? a : { ...a, sharedBasisCores: coreFile }))
      : parsed.adapters;
    const nsName = safeIdentifier(pkg);
    const nsItem = codebase?.[nsName];
    const pkgSites = new Set<string>(parsed.sites ?? []);
    const pkgSourcePrefix = `packages/${pkg}/`;
    if (nsItem?.kind === 'namespace') {
      for (const itemName of Object.keys(nsItem.codebase)) {
        pkgSites.add(itemName);
        pkgSites.add(`${nsName}.${itemName}`);
        siteToPackage[itemName] = pkg;
        siteToPackage[`${nsName}.${itemName}`] = pkg;
      }
    }
    for (const site of packageSites?.[pkg] ?? []) {
      pkgSites.add(site);
      siteToPackage[site] = pkg;
    }
    if (codebase) {
      for (const [itemName, item] of Object.entries(codebase)) {
        if (item.kind === 'namespace') continue;
        const src = String((item as { source?: string }).source ?? '').replace(/\\/g, '/');
        if (src.startsWith(pkgSourcePrefix) || src === `packages/${pkg}`) {
          pkgSites.add(itemName);
          pkgSites.add(`${nsName}.${itemName}`);
          siteToPackage[itemName] = pkg;
          siteToPackage[`${nsName}.${itemName}`] = pkg;
        }
      }
    }
    const hydratedSoftPrompts = (() => {
      const sp = parsed.softPrompts;
      if (!sp?.softStates?.length) return sp;
      const hydrated = sp.softStates.map((item) => {
        if (item.binding.startsWith('prompt:') || typeof item.text === 'string') return item;
        const candidates: string[] = [];
        if (item.target && typeof item.target === 'string') {
          candidates.push(join(programRoot, item.target));
        } else if (item.kind === 'instructions') {
          candidates.push(join(programRoot, 'kernel', 'solveTask.nl'));
          const pkgDir = join(programRoot, 'packages', pkg);
          if (existsSync(pkgDir)) {
            for (const entry of readdirSync(pkgDir).sort()) {
              if (entry.endsWith('.nl')) candidates.push(join(pkgDir, entry));
            }
          }
        }
        for (const cand of candidates) {
          if (!existsSync(cand)) continue;
          try {
            const raw = readFileSync(cand, 'utf8').trim();
            if (!raw) continue;
            if (!item.textSha256 || hexDigest(raw) === item.textSha256) {
              return { ...item, text: raw };
            }
          } catch {
            // Ignore unreadable candidate file.
          }
        }
        return item;
      });
      return { ...sp, softStates: hydrated };
    })();
    routes.push({
      ...parsed,
      packageId: pkg,
      adapters,
      ...(hydratedSoftPrompts ? { softPrompts: hydratedSoftPrompts } : {}),
      ...(pkgSites.size ? { sites: [...pkgSites] } : {}),
    });
    weightDirs.push(dir);
  }
  return { routes, weightDirs, siteToPackage };
}

/**
 * Auto-discover a runnable program-weights release directory for a domain executor run:
 * prefers mounted package weights (`packages/<pkg>/.natlang/weights`) in mount order, then
 * `<programRoot>/.natlang/weights`. Never selects pending sleep-compiler queue/bookkeeping files.
 */
export function resolveAutoWeightsPath(
  programRoot: string,
  mountedPackages?: readonly string[],
  explicitWeightsPath?: string,
): string | undefined {
  if (explicitWeightsPath) return undefined;
  const candidates: string[] = [];
  for (const pkg of mountedPackages ?? []) {
    candidates.push(join(programRoot, 'packages', pkg, '.natlang', 'weights'));
  }
  candidates.push(join(programRoot, '.natlang', 'weights'));
  for (const dir of candidates) {
    if (existsSync(join(dir, 'result.json'))) return dir;
    const mp = join(dir, 'manifest.json');
    if (existsSync(mp)) {
      try {
        const parsed = JSON.parse(readFileSync(mp, 'utf8')) as Record<string, unknown>;
        // Only auto-load real runnable weight releases (never pending sleep-compiler queue files).
        if (
          parsed &&
          typeof parsed === 'object' &&
          parsed.schema !== 'natlang.package-weights-manifest/1' &&
          parsed.schema !== 'natlang.sleep-compiler-package/1' &&
          parsed.schema !== 'natlang.sleep-compiler-state/1'
        ) {
          return dir;
        }
      } catch {
        // Ignore malformed manifest.
      }
    }
  }
  return undefined;
}

const DEFAULT_EVOLVE_MAX_TURN_TOKENS = 8192;

/**
 * Explicit TypeScript declarations shown to the Executor model in `eval` for all host bindings
 * (exact parameter names, option types, return types, and concise JSDoc).
 * Note: `askBatch`, `compressOutput`, and `iterateOn` remain unbound in top-level `services` so
 * the runtime's own typed intrinsic bindings are never shadowed; their typed signatures are also
 * exposed on `env` and in `EXECUTOR_SERVICE_DECLARATIONS`.
 */
export const EXECUTOR_SERVICE_DECLARATIONS: Record<string, string> = {
  sh: `declare const sh: {
  /** Execute a shell command in the sandbox; returns complete untruncated stdout/stderr plus offloaded handles when >8 KB. */
  (command: string, options?: { timeoutMs?: number; cwd?: string }): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut?: boolean; blocked?: boolean; stdoutHandle?: string; stderrHandle?: string; stdoutTotalChars?: number; stderrTotalChars?: number }>;
};`,
  read: `declare const read: {
  /** Read a complete untruncated workspace file by relative path, or unpack a Neuralese<string> handle to plain text. */
  (pathOrHandle: string | Neuralese<string>): Promise<string>;
};`,
  write: `declare const write: {
  /** Create or overwrite a workspace file (auto-creates parent dirs; shebang scripts starting with #! become executable). */
  (relPath: string | { path?: string; relPath?: string; file?: string; content?: string | string[]; text?: string | string[] }, content?: string | string[]): Promise<{ ok: boolean; path?: string; bytes?: number }>;
};`,
  ls: `declare const ls: {
  /** List relative file paths inside the sandbox directory (defaults to "."). */
  (relDir?: string | { dir?: string; path?: string }): Promise<string[]>;
};`,
  spawnInspector: `declare const spawnInspector: {
  /** Delegate read-only multi-file or offloaded-output investigation to an isolated sub-agent and return concise evidence. */
  (question: string | Neuralese<string>, options?: { paths?: readonly string[]; representation?: 'auto' | 'crisp' | 'neuralese' }): Promise<string | Neuralese<string>>;
};`,
  readSkill: `declare const readSkill: {
  /** Load a progressively disclosed mounted package playbook (SKILL.md) by package name. */
  (skillName: string): string | Promise<string>;
};`,
  reconcileBorderlineConsensus: `declare const reconcileBorderlineConsensus: {
  /** Reconcile 2-pass classification/counting labels, invoking an isolated tie-breaker only on items where pass1 !== pass2. */
  <L extends string = string>(items: ReadonlyArray<{ id: string; content: string; pass1: L; pass2: L }>, options: { taskSpec: string; allowedLabels?: readonly L[]; concurrency?: number; maxItemChars?: number; timeoutMs?: number }): Promise<{ items: Array<{ id: string; label: L; agreed: boolean; pass1: L; pass2: L; tieBreakerLabel?: L; rationale?: string }>; counts: Record<string, number>; agreedCount: number; flippedCount: number; tieBreakerTokens: number; tieBreakerTurns: number }>;
};`,
  askBatch: `declare const askBatch: {
  /** Run bounded-concurrency parallel sub-queries in isolated child contexts, preserving input order. */
  (prompts: readonly unknown[], options?: { concurrency?: number; instruction?: string | Neuralese<string>; representation?: 'auto' | 'text' | 'crisp' | 'neuralese' }): Promise<unknown[]>;
};`,
  compressOutput: `declare const compressOutput: {
  /** Compress a large string, offloaded handle ("out_1"), or Neuralese value conditioned on query. */
  (input: unknown, query?: string | Neuralese<string>, options?: { mode?: 'auto' | 'native' | 'nl'; representation?: 'auto' | 'text' | 'crisp' | 'neuralese'; chunkChars?: number; concurrency?: number }): Promise<string | Neuralese<string>>;
};`,
  milestones: `declare namespace milestones {
  /** Record a structured execution checkpoint milestone with optional evidence. */
  export function record(name: string, evidence?: Record<string, unknown>): unknown;
}`,
  env: `declare namespace env {
  /** Execute a shell command in the sandbox; returns complete untruncated stdout/stderr plus offloaded handles when >8 KB. */
  export function exec(command: string, options?: { timeoutMs?: number; cwd?: string }): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut?: boolean; blocked?: boolean; stdoutHandle?: string; stderrHandle?: string; stdoutTotalChars?: number; stderrTotalChars?: number }>;
  /** Read a complete untruncated workspace file by relative path. */
  export function readFile(relPath: string): Promise<string>;
  /** Create or overwrite a workspace file (auto-creates parent dirs; shebang scripts starting with #! become executable). */
  export function writeFile(relPath: string | { path?: string; relPath?: string; file?: string; content?: string | string[]; text?: string | string[] }, content?: string | string[]): Promise<{ ok: boolean; path?: string; bytes?: number }>;
  /** List relative file paths inside the sandbox directory (defaults to "."). */
  export function listFiles(relDir?: string | { dir?: string; path?: string }): Promise<string[]>;
  /** Check whether a workspace path exists. */
  export function exists(relPath: string): Promise<boolean>;
  /** Create a directory recursively inside the workspace. */
  export function mkdir(relPath: string): Promise<unknown>;
  /** Change file permissions inside the workspace. */
  export function chmod(relPath: string, mode: number | string): Promise<unknown>;
  /** Slice a character range from an offloaded output handle ("out_1"). */
  export function sliceOutput(id: string, start?: number, length?: number): { id: string; start: number; end: number; totalChars: number; text: string };
  /** Search lines matching a regex/pattern inside an offloaded output handle ("out_1"). */
  export function searchOutput(id: string, pattern: string, maxMatches?: number): { id: string; totalLines: number; matchCount: number; matches: Array<{ line: number; text: string }> };
  /** List or retrieve full offloaded outputs saved for >8 KB tool/file outputs. */
  export const outputs: Readonly<{ list(): Array<{ id: string; chars: number; lines: number }>; get(id: string): string | null }>;
  /** Capture a resettable workspace snapshot. */
  export function snapshot(label?: string): Promise<string>;
  /** Restore a previously captured workspace snapshot. */
  export function restore(snapshotId: string): Promise<void>;
  /** Run bounded-concurrency parallel sub-queries in isolated child contexts, preserving order. */
  export function askBatch(prompts: readonly unknown[], options?: { concurrency?: number; instruction?: string | Neuralese<string>; representation?: 'auto' | 'text' | 'crisp' | 'neuralese' }): Promise<unknown[]>;
  /** Compress a large string, offloaded handle ("out_1"), or Neuralese value conditioned on query. */
  export function compressOutput(input: unknown, query?: string | Neuralese<string>, options?: { mode?: 'auto' | 'native' | 'nl'; representation?: 'auto' | 'text' | 'crisp' | 'neuralese'; chunkChars?: number; concurrency?: number }): Promise<string | Neuralese<string>>;
  /** Delegate read-only multi-file or offloaded-output investigation to an isolated sub-agent. */
  export function spawnInspector(question: string | Neuralese<string>, options?: { paths?: readonly string[]; representation?: 'auto' | 'crisp' | 'neuralese' }): Promise<string | Neuralese<string>>;
  /** Load a progressively disclosed mounted package playbook (SKILL.md) by package name. */
  export function readSkill(skillName: string): string | Promise<string>;
  /** Reconcile 2-pass classification/counting labels via isolated tie-breaker on flipped items. */
  export function reconcileBorderlineConsensus<L extends string = string>(items: ReadonlyArray<{ id: string; content: string; pass1: L; pass2: L }>, options: { taskSpec: string; allowedLabels?: readonly L[]; concurrency?: number; maxItemChars?: number; timeoutMs?: number }): Promise<{ items: Array<{ id: string; label: L; agreed: boolean; pass1: L; pass2: L; tieBreakerLabel?: L; rationale?: string }>; counts: Record<string, number>; agreedCount: number; flippedCount: number; tieBreakerTokens: number; tieBreakerTurns: number }>;
}`,
};

async function acquireRuntime(
  config: ModelRunnerConfig,
  extra: {
    programRoot: string;
    mountedPackages?: readonly string[];
    codebase?: Record<string, ItemRecord>;
    packageSites?: Readonly<Record<string, readonly string[]>>;
    compileSiteScopes?: readonly string[];
    compileSiteExcludeTasks?: readonly string[];
    phase?: 'initial_executor' | 'architect' | 'retry_executor';
    services: Record<string, object>;
    serviceDeclarations?: Record<string, string>;
    systemAddendum?: string;
    hostTools?: NatlangRuntimeOptions['hostTools'];
    compiler?: NatlangRuntimeOptions['compiler'];
    trace: (tr: InvocationTrace) => void;
    capturedTurns: Record<string, unknown>[];
    onCompaction?: () => void;
    buildCompactionAnchor?: () => string | null;
  },
): Promise<AcquiredRuntime> {
  const callsOption = config.callStoreDir ? openMachineStore(resolve(config.callStoreDir)) : (false as const);
  const pmScopes = extra.compileSiteScopes?.filter(Boolean);
  const attachCapture = (inner: ModelDriver): ModelDriver =>
    wrapDriver(inner, {
      turn: async (request, signal) => {
        const effTemp =
          typeof request.temperature === 'number' && typeof config.temperature === 'number'
            ? Math.max(config.temperature, request.temperature)
            : (typeof config.temperature === 'number' ? config.temperature : request.temperature);
        const effTopP =
          typeof config.topP === 'number' && Number.isFinite(config.topP)
            ? config.topP
            : (request.top_p !== undefined
              ? request.top_p
              : (typeof effTemp === 'number' && effTemp > 0 ? 0.95 : undefined));
        const turnCap =
          config.maxTurnTokens === 0
            ? undefined
            : (typeof config.maxTurnTokens === 'number' && Number.isFinite(config.maxTurnTokens) && config.maxTurnTokens > 0
              ? Math.floor(config.maxTurnTokens)
              : DEFAULT_EVOLVE_MAX_TURN_TOKENS);
        const effMaxTokens =
          turnCap === undefined
            ? request.max_tokens
            : (typeof request.max_tokens === 'number' && request.max_tokens > 0
              ? Math.min(request.max_tokens, turnCap)
              : turnCap);
        const effReq: ModelTurnRequest & { x_natlang_position_memory_scope?: string[] } = {
          ...request,
          ...(config.rlCapture ? { exact_ids: true as const } : {}),
          ...(effTemp !== undefined ? { temperature: effTemp } : {}),
          ...(effTopP !== undefined ? { top_p: effTopP } : {}),
          ...(effMaxTokens !== undefined ? { max_tokens: effMaxTokens } : {}),
          ...(extra.phase && request.x_natlang_phase === undefined ? { x_natlang_phase: extra.phase } : {}),
          ...(pmScopes?.length && (request as { x_natlang_position_memory_scope?: unknown }).x_natlang_position_memory_scope === undefined
            ? { x_natlang_position_memory_scope: [...pmScopes] }
            : {}),
        };
        const response = await inner(effReq, signal);
        extra.capturedTurns.push(trajectoryTurn(effReq, response));
        return response;
      },
    });

  const mergedCompiler: NatlangRuntimeOptions['compiler'] = config.jit
    ? { ...(extra.compiler ?? {}), jit: config.jit }
    : extra.compiler;

  const ensureDomainJitSupportStore = (rt: NatlangRuntime, env?: Readonly<Record<string, string | undefined>>): void => {
    const jit = rt.options.compiler?.jit;
    if (!jit || jit.supportStore !== undefined || jit.supportPersist === false) return;
    const envCfg = parseDurableSupportStoreEnv(env ?? process.env);
    if (!envCfg.persist || envCfg.storePath) return;
    jit.supportStore = join(extra.programRoot, '.natlang', 'jit-support.jsonl');
  };

  const effectiveSeed: NatlangRuntimeOptions['seed'] | undefined =
    config.seed ?? (typeof config.temperature === 'number' && config.temperature > 0 ? { mode: 'backend' } : undefined);

  if (config.driver) {
    const driverNeuralese = ensureNativeCompactionCapture(
      config.neuralese ?? (await config.driver.neuraleseRuntime?.()),
      config.driver,
    );
    const runtime = createNatlangRuntime({
      model: {
        driver: attachCapture(config.driver),
        id: config.modelId ?? 'custom-driver',
        ...(config.maxTurns ? { maxTurns: config.maxTurns } : {}),
      },
      ...(effectiveSeed ? { seed: effectiveSeed } : {}),
      ...(driverNeuralese ? { neuralese: driverNeuralese } : {}),
      programRoot: extra.programRoot,
      services: extra.services,
      ...(extra.serviceDeclarations ? { serviceDeclarations: extra.serviceDeclarations } : {}),
      ...(extra.systemAddendum ? { systemPrompt: `\n\n${extra.systemAddendum}` } : {}),
      ...(extra.hostTools?.length ? { hostTools: extra.hostTools } : {}),
      ...(mergedCompiler ? { compiler: mergedCompiler } : {}),
      calls: callsOption,
      trace: extra.trace,
    });
    ensureDomainJitSupportStore(runtime);
    const rawFusionEnv = process.env.NATLANG_FUSION?.trim().toLowerCase();
    if (
      rawFusionEnv !== undefined
      && rawFusionEnv !== ''
      && !['0', '1', 'true', 'false', 'yes', 'no', 'on', 'off', 'shadow'].includes(rawFusionEnv)
    ) {
      throw new TypeError(`NATLANG_FUSION must be "on", "off", "shadow", "1", or "0" (received ${JSON.stringify(process.env.NATLANG_FUSION)})`);
    }
    const noFusionEnv = ['1', 'true', 'yes', 'on'].includes(process.env.NATLANG_NO_FUSION?.trim().toLowerCase() ?? '')
      || ['0', 'off', 'false'].includes(rawFusionEnv ?? '');
    if (config.fusion !== false && !noFusionEnv && existsSync(extra.programRoot)) {
      let fusionSetting: FusionSettings = { mode: rawFusionEnv === 'shadow' ? 'shadow' : 'on', planner: 'crisp' };
      let explicitManifestFusion = false;
      if (config.fusion && typeof config.fusion === 'object') {
        fusionSetting = parseFusionSettings(config.fusion);
        explicitManifestFusion = true;
      } else {
        const manifestPath = join(extra.programRoot, 'natlang.json');
        if (existsSync(manifestPath)) {
          let parsedManifest: { fusion?: unknown };
          try {
            parsedManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { fusion?: unknown };
          } catch (err) {
            throw new SyntaxError(`Invalid JSON in ${manifestPath}: ${err instanceof Error ? err.message : String(err)}`);
          }
          if (parsedManifest.fusion !== undefined) {
            fusionSetting = parseFusionSettings(parsedManifest.fusion);
            explicitManifestFusion = true;
          }
        }
      }
      if (fusionSetting.mode !== 'off') {
        if (fusionSetting.certificate) {
          const certPath = resolve(extra.programRoot, fusionSetting.certificate);
          if (!existsSync(certPath)) {
            throw new Error(`Configured fusion certificate not found: ${certPath}`);
          }
          try {
            JSON.parse(readFileSync(certPath, 'utf8'));
          } catch (err) {
            throw new SyntaxError(`Invalid JSON in fusion certificate ${certPath}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        try {
          const preparedFusion = await prepareFusion(runtime, extra.programRoot, fusionSetting);
          if (preparedFusion && (preparedFusion.edges.length > 0 || explicitManifestFusion)) {
            (runtime.options as { fusion?: typeof preparedFusion }).fusion = preparedFusion;
          }
        } catch (err) {
          if (explicitManifestFusion) throw err;
          // Auto-discovered directories without a fusible call graph stay text.
        }
      }
    }
    return {
      runtime,
      criticDriver: config.driver,
      modelId: config.modelId ?? 'custom-driver',
      close: async () => {
        runtime.close();
      },
    };
  }

  const hasExplicitSelector = Boolean(config.profile || config.provider || config.model || config.server);
  const baseEnv: Record<string, string | undefined> = hasExplicitSelector
    ? { ...namedModelEnvironment(process.env) }
    : { ...process.env };
  if (config.server) baseEnv.NATLANG_SERVER = config.server;
  if (config.apiKey !== undefined) baseEnv.NATLANG_API_KEY = config.apiKey;
  if (config.server && config.model) baseEnv.NATLANG_MODEL = config.model;
  const moeDiscovered = !config.weightsPath && !baseEnv.NATLANG_PROGRAM_WEIGHTS
    ? discoverMountedPackageMoERoutes(extra.programRoot, extra.mountedPackages, extra.codebase, extra.packageSites)
    : { routes: [], weightDirs: [], siteToPackage: {} };
  const useMultiPackageMoE = moeDiscovered.routes.length >= 2;
  const moeRouter = useMultiPackageMoE
    ? new PerCallPackageAdapterRouter({
        routes: moeDiscovered.routes,
        siteToPackage: moeDiscovered.siteToPackage,
        defaultPackageId: moeDiscovered.routes[0]!.packageId,
      })
    : undefined;
  const autoWeightsDir = useMultiPackageMoE
    ? undefined
    : resolveAutoWeightsPath(extra.programRoot, extra.mountedPackages, config.weightsPath);
  const hasAutoWeights = Boolean(autoWeightsDir);
  const wrapWithCaptureAndMoE = (inner: ModelDriver): ModelDriver => {
    const captured = attachCapture(inner);
    if (moeRouter && supportsNeuralese(inner)) {
      return wrapDriverWithPackageMoERouting(captured, moeRouter);
    }
    return captured;
  };
  const buildRuntime = async (envOverride: Record<string, string | undefined>) => {
    const rt = await natlangRuntime({
      profile: config.profile,
      provider: config.provider,
      model: config.model,
      ...(config.maxTurns ? { maxTurns: config.maxTurns } : {}),
      environment: envOverride,
      programRoot: extra.programRoot,
      ...(config.fusion !== undefined ? { fusion: config.fusion } : {}),
      ...(config.compileSiteUrl ? { compileSiteUrl: config.compileSiteUrl } : {}),
      ...(extra.compileSiteScopes?.length ? { compileSiteScopes: extra.compileSiteScopes } : {}),
      ...(extra.compileSiteExcludeTasks?.length ? { compileSiteExcludeTasks: extra.compileSiteExcludeTasks } : {}),
      ...(config.decisionHead ? { decisionHead: config.decisionHead } : {}),
      compiled: false, // Domain bundle supplies exact mounted compiled artifacts & scoped KB.
      wrapDriver: wrapWithCaptureAndMoE,
      runtime: {
        services: extra.services,
        ...(extra.serviceDeclarations ? { serviceDeclarations: extra.serviceDeclarations } : {}),
        ...(extra.systemAddendum ? { systemPrompt: `\n\n${extra.systemAddendum}` } : {}),
        ...(effectiveSeed ? { seed: effectiveSeed } : {}),
        ...(extra.hostTools?.length ? { hostTools: extra.hostTools } : {}),
        ...(mergedCompiler ? { compiler: mergedCompiler } : {}),
        calls: callsOption,
        trace: extra.trace,
      },
    });
    await rt.prepare();
    if (useMultiPackageMoE && rt.runtime.options.neuralese?.store && rt.runtime.options.neuralese.nativeStateConsumer) {
      const reader = rt.runtime.options.neuralese.nativeStateConsumer;
      const publishedOnly = envOverride.NATLANG_PREPUBLISHED_WEIGHTS === '1';
      for (const dir of moeDiscovered.weightDirs) {
        try {
          await loadProgramWeights(dir, {
            store: rt.runtime.options.neuralese.store,
            executor: {
              architecture: reader.architecture,
              checkpoint_sha256: reader.checkpoint_sha256,
              embedding_weight_sha256: reader.embedding_weight_sha256,
              tokenizer_fingerprint: reader.tokenizer_fingerprint,
            },
            nativeState: true,
            strict: false,
            publishedOnly,
          });
        } catch {
          // Best-effort artifact hydration for multi-package MoE routes.
        }
      }
    }
    const effectiveNeuralese = ensureNativeCompactionCapture(
      config.neuralese ?? rt.runtime.options.neuralese,
      rt.driver,
    );
    if (effectiveNeuralese && effectiveNeuralese !== rt.runtime.options.neuralese) {
      (rt.runtime.options as { neuralese?: NatlangRuntimeOptions['neuralese'] }).neuralese = effectiveNeuralese;
    }
    ensureDomainJitSupportStore(rt.runtime, envOverride);
    return rt;
  };
  let configured: Awaited<ReturnType<typeof natlangRuntime>>;
  if (config.weightsPath) {
    configured = await buildRuntime({ ...baseEnv, NATLANG_PROGRAM_WEIGHTS: resolve(config.weightsPath) });
  } else if (hasAutoWeights && !baseEnv.NATLANG_PROGRAM_WEIGHTS) {
    try {
      configured = await buildRuntime({ ...baseEnv, NATLANG_PROGRAM_WEIGHTS: autoWeightsDir });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/program weights require a native model identity/i.test(msg)) throw err;
      configured = await buildRuntime(baseEnv);
    }
  } else {
    configured = await buildRuntime(baseEnv);
  }
  return {
    runtime: configured.runtime,
    criticDriver: configured.driver,
    modelId: configured.executorIdentity.id,
    close: () => configured.close(),
  };
}

const MAX_INLINE_TOOL_OUTPUT_CHARS = 8192;
const INLINE_HEAD_CHARS = 4096;
const INLINE_TAIL_CHARS = 3072;

export function windowOversizedOutput(
  text: string,
  handleId: string,
  maxChars = MAX_INLINE_TOOL_OUTPUT_CHARS,
): { text: string; truncated: boolean; totalChars: number; handleId?: string } {
  const totalChars = text.length;
  if (totalChars <= maxChars) {
    return { text, truncated: false, totalChars };
  }
  const head = text.slice(0, Math.min(INLINE_HEAD_CHARS, Math.floor(maxChars * 0.55)));
  const tail = text.slice(-Math.min(INLINE_TAIL_CHARS, Math.floor(maxChars * 0.35)));
  const omitted = totalChars - head.length - tail.length;
  return {
    text:
      `${head}\n\n... [${omitted} chars omitted; total=${totalChars} chars saved in handle "${handleId}". ` +
      `Inspect via eval: await compressOutput("${handleId}", "<what you need>") (uses Neuralese automatically on native servers, text otherwise), ` +
      `env.sliceOutput("${handleId}", start, len), env.searchOutput("${handleId}", "pattern"), ` +
      `or read/process full content directly in eval with read(...) / chunkedMapReduce] ...\n\n${tail}`,
    truncated: true,
    totalChars,
    handleId,
  };
}

function containsNeuraleseRef(value: unknown, seen = new Set<object>()): boolean {
  if (isNeuraleseRef(value)) return true;
  if (!value || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.some((item) => containsNeuraleseRef(item, seen));
    const proto = Object.getPrototypeOf(value);
    if (proto === null || proto === Object.prototype) {
      return Object.values(value).some((item) => containsNeuraleseRef(item, seen));
    }
    return false;
  } finally {
    seen.delete(value);
  }
}

/**
 * Unpack `NeuraleseRef` values ONLY at crisp external boundaries (file writes, shell commands,
 * search/slice helpers) that require plain text. Leaves plain values untouched and recursively
 * unpacks arrays/plain objects containing `NeuraleseRef` handles.
 */
export async function resolveTextBoundaryArg(value: unknown): Promise<unknown> {
  if (isNeuraleseRef(value)) {
    return readNeuraleseForCurrentTask(value);
  }
  if (!value || typeof value !== 'object' || !containsNeuraleseRef(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => resolveTextBoundaryArg(item)));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) {
    const entries = await Promise.all(
      Object.entries(value).map(async ([k, v]) => [k, await resolveTextBoundaryArg(v)] as const),
    );
    return Object.fromEntries(entries);
  }
  return value;
}

async function resolveTextBoundaryString(value: unknown): Promise<string> {
  const resolved = await resolveTextBoundaryArg(value);
  if (Array.isArray(resolved)) {
    return resolved.map((item) => String(item ?? '')).join('\n');
  }
  return typeof resolved === 'string' ? resolved : String(resolved ?? '');
}

const EXECUTOR_NL_SOURCE = `---
description: Solve a domain task inside the resettable sandbox using mounted .nl callable folders and procedures first, crisp TS mechanics for exact checks/plumbing, package playbooks, and sandbox tools.
args:
  taskPrompt: string
  domainId: string
  mountedPackages: string[]
  workspaceFiles: string[]
returns: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }
---
Solve \`taskPrompt\` inside the sandbox. Mounted \`.nl\` procedures, playbooks, and crisp mechanics are provided in the system guidance below; follow them directly.

1. **Lead with mounted \`.nl\` callable folders and \`eval\` workflows:** Inside \`eval\`, call mounted domain \`.nl\` procedures (\`[nl]\`) directly for structured diagnosis, planning, triage, auditing, and verification, paired with minimal crisp TypeScript mechanics (\`[crisp TS]\`) for exact checks. Read complete untruncated files/command outputs with \`await read(path)\` and \`await sh(cmd)\`, write artifacts with \`await write(path, content)\`, fan out parallel sub-queries with \`await askBatch(prompts, { concurrency: 4, instruction })\`, compact large outputs losslessly with \`await compressOutput(handleOrText, goal)\` (defaults to Neuralese automatically on native servers and plain text otherwise; pass \`{ representation: "text" }\` only when you specifically need a raw string for regex/JSON parsing), delegate read-only multi-file reads with \`await spawnInspector(question, { paths })\`, reconcile 2-pass borderline classifications with \`await reconcileBorderlineConsensus(items, { taskSpec, allowedLabels })\`, refine drafts with \`await iterateOn(...)\`, load extra mounted playbooks on demand with \`await readSkill("<name>")\`, and record checkpoints with \`milestones.record('name')\`.
2. **Use direct sandbox tools for simple single-step edits or checks:** Call \`list_files\`, \`read_file\`, \`write_file\`, or \`bash\` directly (shebang scripts starting with \`#!\` are automatically made executable). Oversized \`read_file\` / \`bash\` outputs (>8 KB) are windowed at the chat boundary and saved to handles (\`"out_1"\`, etc.) that you can compact with \`await compressOutput("out_1", "<what you need>")\` or read in full inside \`eval\` with \`await read(...)\`.
3. **Verify every deliverable before finishing:** Follow the mounted playbooks and any retrieved Experience KB lessons, run the relevant verifier/build/test procedure or command to confirm your output matches every contract requirement, and return a concise summary string (or \`{ summary }\`).
`;

const INSPECTOR_NL_SOURCE = `---
description: Read-only sub-agent that inspects files and offloaded outputs in an isolated context window and returns a concise finding or native Neuralese state.
generic:
  R: string | Neuralese<string>
args:
  question: string | Neuralese<string>
  hintPaths: string[]
returns: R
---
Investigate \`question\` using ONLY read-only file/output inspection (\`read_file\`, \`list_files\`, \`env.sliceOutput\`, \`env.searchOutput\`). Never modify files or run mutating commands.

1. Start with \`hintPaths\` when provided, or call \`list_files\` to locate relevant files.
2. Read only the relevant sections (slicing/searching large outputs programmatically).
3. Return a concise finding with exact line/symbol/value evidence so the parent agent does not have to ingest raw files.
`;

const ARCHITECT_NL_SOURCE = `---
description: Evolve the candidate living domain codebase after failed or expensive executor attempts using NatLang-native architecture (typed .nl callable folders first, crisp TS helpers only for exact mechanics, composable sub-packages, and scoped KB).
args:
  taskPrompt: string
  verifierOutput: string
  executorActions: string
  mountedPackages: string[]
  candidateFiles: string[]
  traceSummary: string
  previousRoundFeedback: string
returns: { actionKind: "shared_package_edit" | "refactor" | "compile" | "retire"; decisionSummary: string }
---
You are the Architect growing a modular, **NatLang-native** living domain codebase for a local executor.
Follow the core rule: **Policy and workflows are natural language (\`.nl\`); exact external mechanics are crisp (\`.ts\`).** Every \`.nl\` function is also the exact site where compiled weights, soft-prompt states, decision heads, and in-model lattice memory attach and compound.

1. Pinpoint the exact root cause first: read \`verifierOutput\`, \`executorActions\`, \`traceSummary\`, and \`previousRoundFeedback\` (if non-empty), AND inspect the student's actual failed workspace using read-only \`await workspace.listFiles(dir?)\` / \`await workspace.readFile(path)\` so you see the exact broken artifact or reasoning miss instead of guessing.
2. Choose the highest-leverage **general** abstraction (NEVER single-task recipes or puzzle solvers):
   - **Typed \`.nl\` callable folder (\`packages/<pkg>/<name>.nl\` + optional \`<name>/<step>.{nl,ts}\`, PRIMARY DEFAULT for workflows, triage, planning, verification, and judgment):** Decompose recurring domain reasoning into a named, typed \`.nl\` procedure with numbered steps over named data so small local models execute it reliably and can invoke it directly in \`eval\`. Pair it with a 1-sentence scoped \`kb.add\` pointer naming the \`.nl\` function.
   - **Crisp TS helper (\`packages/<pkg>/<name>.ts\`, ONLY for exact deterministic mechanics):** Use crisp TypeScript strictly where exactness or the outside world requires it (schema/file profiling, SQL/query execution or trap checks, JSON/output contract validators, chunking/batching, command/test runners, escaping, path/permission checks). Exported functions are bound automatically in \`eval\`. Call \`domainFs.checkDomain()\` to confirm zero diagnostics.
   - **New composable sub-package (\`domainFs.scaffoldPackage({ id, description, tags, provides })\`):** When a distinct sub-domain emerges (e.g. \`sys-archives\`, \`sys-cron-services\`, \`net-http-tls\`, \`build-c-cmake\`, \`data-text-cli\`) so packages stay focused and mount ONLY on matching tasks.
   - **Scoped KB lesson (\`kb.add({ scope: "pkg:<mounted>", text, kind: "repair" })\`):** Use ONLY as a concise pointer to a \`.nl\` procedure / crisp \`.ts\` helper or for genuinely non-procedural judgment (~150-320 chars, NO benchmark harness filenames like \`BRIEF.md\`/\`corpus/index.json\`/\`problem.md\`, NO single-task recipes). Check \`willRetrieveOnTask\` and refine keywords if false.
   - **\`SKILL.md\` (hard cap 4,500 chars, LAST RESORT):** Edit ONLY to wire a newly added reusable \`.nl\` procedure or crisp \`.ts\` helper; NEVER dump single-task prose bullets into \`SKILL.md\`.
3. If \`previousRoundFeedback\` reports a sanity regression after editing \`SKILL.md\`, revert the \`SKILL.md\` edit and isolate the fix inside a typed \`.nl\` procedure, a crisp mechanic helper, a tightly-tagged sub-package, or a scoped \`kb.add\` lesson.
4. Keep every \`.nl\` procedure, helper, and lesson general, concise, and directly callable by a small local model.
5. You MUST actually persist your edit via \`domainFs.writeFile(...)\`, \`domainFs.scaffoldPackage(...)\`, \`kb.add(...)\`, or \`kb.remove(...)\` BEFORE calling \`return_result\` (merely describing a fix in \`decisionSummary\` writes nothing and rejects the round). Return \`{ actionKind, decisionSummary }\` summarizing the concrete improvement you wrote.
`;

const CONSOLIDATOR_NL_SOURCE = `---
description: Refactor accumulated flat KB entries in a living domain codebase into typed .nl callable folders, modular sub-packages, and minimal crisp TypeScript mechanics, retiring redundant raw KB notes.
args:
  domain: string
  candidateFiles: string[]
  kbSummary: string
  weakCapabilities: string
returns: { refactored: boolean; summary: string; retiredRecordIds: string[]; createdFiles: string[] }
---
You are performing a structural consolidation ("sleep/refactor") pass on a living NatLang domain codebase.

1. Inspect \`candidateFiles\`, \`kbSummary\`, and \`weakCapabilities\`. Look for clusters of 2+ related KB lessons or recurring multi-step workflows currently trapped as prose.
2. Refactor high-leverage clusters into reusable **NatLang-native** architecture (do NOT inflate \`SKILL.md\` with single-task prose bullets):
   - **Primary:** Extract recurring multi-step reasoning, verification, triage, or planning workflows into typed callable \`.nl\` folders (\`packages/<pkg>/<name>.nl\` + \`<name>/<step>.{nl,ts}\`) with clear numbered steps over named data so local models invoke them directly and site compilation/memory can attach to them.
   - Extract exact deterministic mechanics (parsing, validation, schema inspection, batching, command runners) into minimal crisp TypeScript modules (\`packages/<pkg>/<name>.ts\`) called by those \`.nl\` folders or \`eval\`.
   - Scaffold focused sub-packages with \`domainFs.scaffoldPackage({ id, description, tags, provides })\` when 2+ lessons belong to a coherent sub-domain, giving tight \`tags\` so they mount only when relevant.
   - Keep each package's \`SKILL.md\` compact (<= 4,500 chars), surfacing its callable \`.nl\` folders and crisp helpers rather than accumulating raw prose rules.
3. For every KB entry whose knowledge has been promoted into a callable \`.nl\` folder, crisp \`.ts\` helper, or focused sub-package — or any narrow single-task prose recipe — retire the redundant note with \`kb.remove(recordId)\`.
4. Always run \`domainFs.checkDomain()\` after all edits and fix any diagnostics before returning \`{ refactored, summary, retiredRecordIds, createdFiles }\`.
`;

function resolveDomainExecutorNlSource(domainRoot: string): string {
  for (const rel of ['kernel/solveTask.nl', 'kernel/orchestrate.nl']) {
    const p = join(domainRoot, rel);
    if (existsSync(p)) {
      try {
        const text = readFileSync(p, 'utf8').trim();
        if (text.startsWith('---') && text.includes('args:')) {
          return text;
        }
      } catch { /* fall back to default executor source */ }
    }
  }
  return EXECUTOR_NL_SOURCE;
}

/**
 * Create a real NatLang model-driven Executor that mounts live `.nl` procedures from the domain
 * kernel + mounted packages, operates on the resettable sandbox via `services.env`, and records
 * milestones, full CallStore graphs, token/turn usage, and exercised capabilities.
 */
export function createNatlangDomainExecutor(config: ModelRunnerConfig = {}): DomainExecutorFn {
  return async ({ task, env, bundle, attemptIndex, domainRoot, remainingSeconds, suppressKbIds }) => {
    const traces: InvocationTrace[] = [];
    const capturedTurns: Record<string, unknown>[] = [];
    const actions: Array<{ tool: string; args: unknown; ok: boolean }> = [];
    const rawService = env.asNatlangService();

    const { codebase, procedureNames, packageSites, warnings: procedureWarnings } = loadMountedDomainProcedures(domainRoot, bundle);
    for (const warn of procedureWarnings) {
      process.stderr.write(`natlang evolve: ${warn}\n`);
      actions.push({ tool: 'domain.mount', args: { warning: warn }, ok: false });
    }
    const solveTask = defineNatlang(resolveDomainExecutorNlSource(domainRoot), {
      name: 'evolveDomainExecutor',
      codebase,
    }) as (
      taskPrompt: string,
      domain: string,
      mountedPackages: string[],
      workspaceFiles: string[],
    ) => Promise<string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }>;

    // No-progress loop breaker: stop identical unchanged read/list/failing-exec/piped-inspect spin loops on the 3rd repeat,
    // WITHOUT killing legitimate status polls (where external state/output changes) or post-compaction re-reads.
    const READ_ONLY_SHELL_VERB_RE =
      /^(?:ls|cat|head|tail|stat|pwd|id|whoami|find|grep|egrep|fgrep|rg|wc|file|du|df|ps|env|printenv|which|type|test|\[|mkdir|sed|awk|gawk|mawk|cut|sort|uniq|tr|echo|printf|nl|jq|less|more|paste|comm|diff|dirname|basename|realpath|readlink|date|true|false)$/;
    const READ_ONLY_GIT_SUBCMD_RE = /^(?:status|log|diff|show|branch)$/;
    const SKIPPED_FP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.natlang', '.pytest_cache']);
    const snapshotWorkspaceFiles = (): Map<string, string> => {
      const snap = new Map<string, string>();
      const root = env.workspaceRoot;
      if (!root || !existsSync(root)) return snap;
      const walk = (dir: string, depth: number) => {
        if (depth > 4 || snap.size >= 300) return;
        let items;
        try {
          items = readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const item of items) {
          if (snap.size >= 300) return;
          if (SKIPPED_FP_DIRS.has(item.name)) continue;
          const full = join(dir, item.name);
          if (item.isDirectory()) {
            walk(full, depth + 1);
          } else {
            try {
              const st = statSync(full);
              snap.set(relative(root, full).split(sep).join('/'), `${st.size}:${Math.trunc(st.mtimeMs)}`);
            } catch { /* ignore transient file */ }
          }
        }
      };
      walk(root, 0);
      return snap;
    };
    const computeWorkspaceFingerprint = (snap = snapshotWorkspaceFiles()): string => {
      if (snap.size === 0) return '';
      const entries = [...snap.entries()].map(([k, v]) => `${k}:${v}`).sort();
      return hexDigest(entries.join('\n'));
    };

    const isReadOnlyGitSegment = (stripped: string): boolean => {
      const tokens = stripped.split(/\s+/);
      let idx = 1;
      while (idx < tokens.length) {
        const tok = tokens[idx]!;
        if (tok === '-C' || tok === '-c' || tok === '--git-dir' || tok === '--work-tree') {
          idx += 2;
          continue;
        }
        if (tok.startsWith('-')) {
          idx += 1;
          continue;
        }
        break;
      }
      const sub = tokens[idx] ?? '';
      if (!READ_ONLY_GIT_SUBCMD_RE.test(sub)) return false;
      if (sub === 'branch') {
        const rest = tokens.slice(idx + 1);
        const hasMutatingFlag = rest.some((t) => /^-(?:[dDmMcCf]|-delete|-move|-copy|-force|-unset-upstream|-set-upstream)/.test(t));
        const hasPositionalBranch = rest.some((t) => t.length > 0 && !t.startsWith('-') && !t.startsWith('>') && !t.startsWith('<'));
        return !hasMutatingFlag && !hasPositionalBranch;
      }
      return true;
    };

    const classifyShellCommand = (cmd: string): { isReadOnlyOrTmpPipe: boolean; cmdClass: string } => {
      const segments: string[] = [];
      let cur = '';
      let q: '"' | "'" | null = null;
      let esc = false;
      for (let i = 0; i < cmd.length; i++) {
        const ch = cmd[i]!;
        if (esc) { cur += ch; esc = false; continue; }
        if (q === "'") { cur += ch; if (ch === "'") q = null; continue; }
        if (ch === '\\') { cur += ch; esc = true; continue; }
        if (q === '"') { cur += ch; if (ch === '"') q = null; continue; }
        if (ch === "'" || ch === '"') { cur += ch; q = ch; continue; }
        if (ch === '|' || ch === ';' || ch === '&' || ch === '\n') {
          if (cur.trim()) segments.push(cur.trim());
          cur = '';
          if ((ch === '|' || ch === '&') && cmd[i + 1] === ch) i++;
          continue;
        }
        cur += ch;
      }
      if (cur.trim()) segments.push(cur.trim());
      const verbs: string[] = [];
      let allSegmentsReadOnly = segments.length > 0;
      let writesWorkspaceTarget = false;
      for (const seg of segments) {
        const stripped = seg.replace(/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/, '').trim();
        const verb = stripped.split(/\s+/)[0]?.replace(/^.*\//, '') ?? '';
        if (verb) verbs.push(verb);
        const segReadOnly = READ_ONLY_SHELL_VERB_RE.test(verb) || (verb === 'git' && isReadOnlyGitSegment(stripped));
        if (!segReadOnly) allSegmentsReadOnly = false;
        if ((verb === 'sed' || verb === 'gsed') && /\s-i(?:\b|\S)/.test(stripped)) {
          writesWorkspaceTarget = true;
        }
        for (const m of stripped.matchAll(/(?:^|[^0-9])>{1,2}\s*([^\s;&|]+)/g)) {
          const target = (m[1] ?? '').replace(/^['"]|['"]$/g, '');
          if (!target) continue;
          if (/^(?:\/(?:var\/)?tmp(?:\/|$)|\/dev\/null$|&\d+$)/.test(target)) continue;
          writesWorkspaceTarget = true;
        }
      }
      const isReadOnlyOrTmpPipe = allSegmentsReadOnly && !writesWorkspaceTarget;
      return { isReadOnlyOrTmpPipe, cmdClass: verbs.join('|') || (cmd.trim().split(/\s+/)[0] ?? '') };
    };

    const repeatState = new Map<string, { count: number; lastSignature: string }>();
    let lastWorkspaceSnapshot = snapshotWorkspaceFiles();
    let lastWorkspaceFingerprint = computeWorkspaceFingerprint(lastWorkspaceSnapshot);
    let lastNonReadOnlyCmdClass = '';
    const resetLoopTracker = (refreshWorkspaceFp = true) => {
      repeatState.clear();
      lastNonReadOnlyCmdClass = '';
      if (refreshWorkspaceFp) {
        lastWorkspaceSnapshot = snapshotWorkspaceFiles();
        lastWorkspaceFingerprint = computeWorkspaceFingerprint(lastWorkspaceSnapshot);
      }
    };
    const recordRepeat = (key: string, toolLabel: string, outputSignature: string): void => {
      const sigHash = hexDigest(outputSignature);
      const prev = repeatState.get(key);
      if (prev && prev.lastSignature === sigHash) {
        const next = prev.count + 1;
        repeatState.set(key, { count: next, lastSignature: sigHash });
        if (next >= 3) {
          throw new Error(
            `Loop detected: you already ran ${toolLabel} repeatedly with no workspace changes; write/edit the required artifact, change your command, or return your summary now.`,
          );
        }
      } else {
        // First observation or external state/output changed (e.g. live status poll) — reset counter cleanly.
        repeatState.set(key, { count: 1, lastSignature: sigHash });
      }
    };

    const autoChecksByFile = new Map<string, string>();
    const autoCheckErrorsByFile = new Map<string, boolean>();
    const autoCheckBlockingByFile = new Map<string, string>();
    const bashModifiedDeliverables = new Set<string>();
    let deliverableWriteVersion = 0;
    let lastGuardedVersion = -1;
    let latestWrittenDeliverable = '';
    let codeEditVersion = 0;
    let lastBehavioralVerifyVersion = 0;
    let lastUnverifiedGuardVersion = -1;
    let latestCodeEditedFile = '';
    const CODE_VERIFY_REQUIRED_EXT_RE = /\.(?:py|js|mjs|cjs|ts|tsx|jsx|cpp|cc|cxx|c|h|hpp|rs|go|sh|rb|java)$/i;
    const BEHAVIORAL_VERIFY_CMD_RE =
      /\b(?:pytest|unittest|python3?|node|npm\s+test|pnpm\s+test|yarn\s+test|jest|vitest|ctest|cmake|make|g\+\+|clang\+\+|gcc|cargo\s+test|cargo\s+run|go\s+test|go\s+run|ruby|java|sqlite3)\b|(?:^|\s)\.\/[^\s]+/i;
    const SYNTAX_ONLY_CHECK_RE =
      /\b(?:py_compile|ast\.parse|node\s+--check|bash\s+-n|sh\s+-n|tsc\s+--noEmit|flake8|ruff|mypy)\b/i;
    // Read-only version/import probes never prove edited code behaves correctly and must not disarm the guard.
    const NON_BEHAVIORAL_PROBE_RE =
      /(?:^|\s)(?:python3?|node|ruby|java|g\+\+|clang\+\+|gcc|cmake|cargo|go|sqlite3)\s+(?:--version|-V|-v|--help|-h)\b|(?:^|\s)python3?\s+-c\s+["']\s*(?:import|from)\s+[\w.,\s*]+(?:;\s*(?:import|from)\s+[\w.,\s*]+)*\s*["']\s*$|(?:^|\s)node\s+-e\s+["']\s*(?:require\([^)]+\)|import\s+[^;]+)\s*;?\s*["']\s*$/i;
    const markWorkspaceCodeEdited = (relPath?: string): void => {
      const clean = relPath ? normalizeWorkspaceRelPath(relPath, env.workspaceRoot) || relPath : '';
      if (!clean || CODE_VERIFY_REQUIRED_EXT_RE.test(clean)) {
        codeEditVersion += 1;
        if (clean) latestCodeEditedFile = clean;
      }
    };
    const markBehavioralVerificationRun = (): void => {
      if (codeEditVersion > 0) {
        lastBehavioralVerifyVersion = codeEditVersion;
      }
    };
    const shellQuoteSingle = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;

    const parseCsvRow = (line: string): string[] => {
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
    };

    const isBashDeliverablePath = (relPath: string): boolean => {
      const norm = relPath.replace(/\\/g, '/');
      if (norm.startsWith('.scratch/') || norm.startsWith('.natlang/')) return false;
      const base = basename(norm).toLowerCase();
      if (
        base === 'answer.sql' ||
        base === 'query.sql' ||
        base === 'solution.sql' ||
        base === 'audit.json' ||
        base === 'verdicts.json' ||
        base === 'solution.py'
      ) {
        return true;
      }
      const ext = extname(base);
      return ext === '.js' || ext === '.mjs' || ext === '.cjs' || ext === '.cpp' || ext === '.cc' || ext === '.cxx' || ext === '.h' || ext === '.hpp';
    };

    const recordAutoCheckState = (
      relPath: string,
      checkResult: { summary: string; hasError: boolean; blockingReason?: string } | null,
    ): void => {
      const keyPath = normalizeWorkspaceRelPath(relPath, env.workspaceRoot) || relPath;
      deliverableWriteVersion += 1;
      latestWrittenDeliverable = keyPath;
      if (checkResult) {
        autoChecksByFile.set(keyPath, checkResult.summary);
        autoCheckErrorsByFile.set(keyPath, checkResult.hasError);
        if (checkResult.blockingReason) {
          autoCheckBlockingByFile.set(keyPath, checkResult.blockingReason);
        } else {
          autoCheckBlockingByFile.delete(keyPath);
        }
      } else {
        autoCheckBlockingByFile.delete(keyPath);
      }
    };

    const detectSqlTrapsCrisp = (sql: string): Array<{ code: string; message: string }> => {
      const warnings: Array<{ code: string; message: string }> = [];
      const trimmed = sql.trim();
      if (!trimmed) {
        warnings.push({ code: 'empty_sql', message: 'SQL query is empty.' });
        return warnings;
      }
      if (/^\s*(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|PRAGMA)\b/i.test(trimmed)) {
        warnings.push({ code: 'mutating_statement', message: 'Only read-only SELECT / WITH queries are permitted.' });
      }
      if (/\bSELECT\s+\*/i.test(trimmed)) {
        warnings.push({ code: 'select_star', message: 'Avoid SELECT *; project only the exact requested columns.' });
      }
      const noCommentsOrStrings = trimmed
        .replace(/--[^\r\n]*/g, ' ')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/'(?:''|[^'])*'/g, "''");
      // Detect implicit Cartesian comma-join in FROM clause at paren depth 0.
      let hasImplicitCrossJoin = false;
      const fromRe = /\bFROM\b/gi;
      let fromMatch: RegExpExecArray | null;
      while ((fromMatch = fromRe.exec(noCommentsOrStrings)) !== null) {
        let depth = 0;
        let idx = fromMatch.index + fromMatch[0].length;
        while (idx < noCommentsOrStrings.length) {
          const ch = noCommentsOrStrings[idx]!;
          if (ch === '(') { depth += 1; idx += 1; continue; }
          if (ch === ')') { if (depth === 0) break; depth -= 1; idx += 1; continue; }
          if (depth === 0) {
            if (ch === ';') break;
            if (ch === ',') { hasImplicitCrossJoin = true; break; }
            if (/^(?:WHERE|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|UNION|EXCEPT|INTERSECT|WINDOW|JOIN|LEFT|RIGHT|INNER|OUTER|CROSS|NATURAL)\b/i.test(noCommentsOrStrings.slice(idx))) {
              break;
            }
          }
          idx += 1;
        }
        if (hasImplicitCrossJoin) break;
      }
      if (hasImplicitCrossJoin) {
        warnings.push({
          code: 'implicit_cross_join',
          message: 'Comma-separated FROM tables detected; use explicit JOIN ... ON or independent scalar subqueries to avoid Cartesian fanout.',
        });
      }
      const hasMultiTable = /\bJOIN\b/i.test(noCommentsOrStrings) || hasImplicitCrossJoin;
      const countDivMatch =
        hasMultiTable
          ? /\bCOUNT\s*\(([^()]+)\)\s*(?:AS\s+REAL\s*\))?\s*(?:\*\s*1(?:\.0)?\s*)?\/\s*(?:NULLIF\s*\(\s*)?(?:CAST\s*\(\s*)?COUNT\s*\(([^()]+)\)/i.exec(noCommentsOrStrings)
          : null;
      if (countDivMatch && !/\bDISTINCT\b/i.test(countDivMatch[1] ?? '') && !/\bDISTINCT\b/i.test(countDivMatch[2] ?? '')) {
        warnings.push({
          code: 'cross_table_count_ratio',
          message: 'COUNT(a) / COUNT(b) without DISTINCT across joined tables counts the same joined rows (often returning 1.0); use COUNT(DISTINCT ...) or independent scalar subqueries.',
        });
      }
      if (/\/(?!\*)/.test(noCommentsOrStrings) && !/\b(CAST|1\.0|REAL|FLOAT)\b/i.test(noCommentsOrStrings)) {
        warnings.push({
          code: 'possible_integer_division',
          message: 'Division detected without CAST(... AS REAL) or 1.0 factor; SQLite truncates integer division.',
        });
      }
      if (/\/(?!\*)/.test(noCommentsOrStrings) && !/\bNULLIF\b/i.test(noCommentsOrStrings)) {
        warnings.push({
          code: 'unguarded_division',
          message: 'Division detected without NULLIF(denom, 0); verify denominator cannot be zero.',
        });
      }
      if (/\bLIMIT\b/i.test(noCommentsOrStrings) && !/\bORDER\s+BY\b/i.test(noCommentsOrStrings)) {
        warnings.push({
          code: 'limit_without_order',
          message: 'LIMIT used without ORDER BY produces non-deterministic row selection.',
        });
      }
      return warnings;
    };

    const runPostWriteAutoCheck = async (
      normRelPath: string,
      contentText: string,
    ): Promise<{ summary: string; hasError: boolean; blockingReason?: string } | null> => {
      const cleanRel = normalizeWorkspaceRelPath(normRelPath, env.workspaceRoot);
      if (!cleanRel) return null;
      const base = basename(cleanRel).toLowerCase();
      const ext = extname(cleanRel).toLowerCase();
      const mountedSet = new Set(bundle.mountedNames);

      // 1. SQL auto-check (`answer.sql` / `query.sql` / `solution.sql` or `.sql` when a SQLite DB exists in workspace)
      if (ext === '.sql' && (base === 'answer.sql' || base === 'query.sql' || base === 'solution.sql' || mountedSet.has('sql-sqlite-analytics') || mountedSet.has('sys-sql-inspect'))) {
        try {
          const files = await rawService.listFiles().catch(() => [] as string[]);
          const dbFile = files.find((f) => /\.(?:sqlite3?|db)$/i.test(f));
          if (dbFile || base === 'answer.sql' || base === 'query.sql' || base === 'solution.sql') {
            const traps = detectSqlTrapsCrisp(contentText);
            const lines: string[] = [];
            let hasError = traps.some((t) => t.code === 'empty_sql' || t.code === 'mutating_statement');
            const blockingTraps: string[] = [];
            for (const t of traps) {
              if (
                t.code === 'empty_sql' ||
                t.code === 'mutating_statement' ||
                t.code === 'possible_integer_division' ||
                t.code === 'implicit_cross_join' ||
                t.code === 'cross_table_count_ratio'
              ) {
                blockingTraps.push(`${t.code}: ${t.message}`);
              }
            }
            if (traps.length > 0) {
              lines.push(`[auto-check] SQL traps (${cleanRel}): ${traps.map((t) => `${t.code} (${t.message})`).join(' | ')}`);
            }
            if (dbFile && !hasError) {
              const qDb = shellQuoteSingle(dbFile);
              const qSql = shellQuoteSingle(cleanRel);
              let dryRun = await rawService.exec(`sqlite3 -readonly -header -csv ${qDb} < ${qSql}`, { timeoutMs: 3000 });
              if (dryRun.exitCode !== 0 && /unknown option|unrecognized option/i.test(String(dryRun.stderr ?? ''))) {
                dryRun = await rawService.exec(`sqlite3 -header -csv -cmd 'PRAGMA query_only = ON;' ${qDb} < ${qSql}`, { timeoutMs: 3000 });
              }
              if (dryRun.exitCode === 127) {
                // sqlite3 unavailable in sandbox; keep trap diagnostics only.
              } else if (dryRun.timedOut) {
                hasError = true;
                const msg = `SQLite dry-run (${dbFile}) timed out after 3s.`;
                blockingTraps.push(msg);
                lines.push(`[auto-check] ${msg}`);
              } else if (dryRun.exitCode !== 0) {
                hasError = true;
                const errLine = String(dryRun.stderr ?? '').trim().split(/\r?\n/)[0]?.slice(0, 180) || `exit ${dryRun.exitCode}`;
                blockingTraps.push(`SQLite dry-run error: ${errLine}`);
                lines.push(`[auto-check] SQLite dry-run ERROR (${dbFile}): ${errLine}`);
              } else {
                const rawOut = String(dryRun.stdout ?? '');
                const outLines = rawOut.length > 0 ? rawOut.replace(/\r\n/g, '\n').split('\n') : [];
                if (outLines.length > 0 && outLines[outLines.length - 1] === '') outLines.pop();
                const header = outLines[0] ?? '';
                const colNames = header ? parseCsvRow(header) : [];
                const cols = colNames.length;
                const rowCount = Math.max(0, outLines.length - (header ? 1 : 0));
                const firstRow = rowCount > 0 ? (outLines[1] || '(NULL)').slice(0, 140) : '(0 rows)';
                const runtimeFlags: string[] = [];
                if (rowCount === 0) {
                  runtimeFlags.push('empty_result (query returned 0 rows; verify filter literals, casing, and join keys)');
                  blockingTraps.push('empty_result: query returned 0 rows');
                } else if (cols > 0) {
                  const dataRows = outLines.slice(1, 201);
                  const allNullCols: string[] = [];
                  for (let c = 0; c < cols; c++) {
                    let nonNull = 0;
                    for (const rowLine of dataRows) {
                      const cells = parseCsvRow(rowLine);
                      const cell = (cells[c] ?? '').trim();
                      if (cell !== '' && cell.toUpperCase() !== 'NULL') {
                        nonNull += 1;
                        break;
                      }
                    }
                    if (nonNull === 0) allNullCols.push(colNames[c] || `col_${c + 1}`);
                  }
                  if (allNullCols.length > 0) {
                    const msg = `all_null_column (${allNullCols.join(', ')}: every returned row is NULL/empty)`;
                    runtimeFlags.push(msg);
                    blockingTraps.push(msg);
                  }
                }
                const flagSuffix = runtimeFlags.length ? ` | WARNING: ${runtimeFlags.join(' | ')}` : '';
                lines.push(
                  `[auto-check] SQLite dry-run OK (${dbFile}): ${rowCount} row(s), ${cols} col(s) [${header.slice(0, 100)}] | row 1: ${firstRow}${flagSuffix}`,
                );
              }
            } else if (!lines.length && !dbFile) {
              return null;
            }
            if (lines.length > 0) {
              return {
                summary: lines.slice(0, 3).join('\n'),
                hasError,
                ...(blockingTraps.length ? { blockingReason: blockingTraps.slice(0, 2).join('; ') } : {}),
              };
            }
          }
        } catch {
          return null;
        }
      }

      // 2. Legal / Evidence JSON auto-check (`audit.json` / `verdicts.json`)
      const isLegalMounted =
        mountedSet.has('legal-contract-nda') ||
        mountedSet.has('research-evidence-synthesis') ||
        task.domain === 'legal-evidence';
      if (base === 'audit.json' || base === 'verdicts.json') {
        try {
          const files = await rawService.listFiles().catch(() => [] as string[]);
          const hasLegalFixtures =
            files.includes('hypotheses.json') ||
            files.includes('spans.json') ||
            files.includes('claims.json') ||
            files.includes('corpus_subset.json');
          if (!isLegalMounted && !hasLegalFixtures) return null;
          let parsed: unknown;
          try {
            parsed = JSON.parse(contentText);
          } catch (err) {
            return {
              summary: `[auto-check] ERROR: Invalid JSON in ${cleanRel}: ${(err instanceof Error ? err.message : String(err)).slice(0, 180)}`,
              hasError: true,
              blockingReason: `Invalid JSON: ${(err instanceof Error ? err.message : String(err)).slice(0, 120)}`,
            };
          }
          const errors: string[] = [];
          if (base === 'audit.json') {
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              errors.push('audit.json must be a JSON object mapping clause_id -> { label, evidence_spans }.');
            } else {
              const verdictsObj = parsed as Record<string, { label?: unknown; evidence_spans?: unknown }>;
              const validLabels = new Set(['entailed', 'contradicted', 'not_mentioned']);
              let expectedClauseIds: string[] = [];
              if (files.includes('hypotheses.json')) {
                try {
                  const hypRaw = JSON.parse(String(await rawService.readFile('hypotheses.json')));
                  if (Array.isArray(hypRaw)) {
                    expectedClauseIds = hypRaw
                      .map((h) => String((h as Record<string, unknown>)?.clause_id ?? (h as Record<string, unknown>)?.id ?? '').trim())
                      .filter(Boolean);
                  } else if (hypRaw && typeof hypRaw === 'object') {
                    expectedClauseIds = Object.keys(hypRaw as Record<string, unknown>);
                  }
                } catch { /* ignore malformed fixture */ }
              }
              let validSpanIds: Set<number> | null = null;
              if (files.includes('spans.json')) {
                try {
                  const spansRaw = JSON.parse(String(await rawService.readFile('spans.json')));
                  if (Array.isArray(spansRaw)) {
                    validSpanIds = new Set<number>();
                    spansRaw.forEach((s, idx) => {
                      const sid = s && typeof s === 'object' && typeof (s as { span_id?: unknown }).span_id === 'number'
                        ? (s as { span_id: number }).span_id
                        : idx;
                      validSpanIds!.add(sid);
                    });
                  }
                } catch { /* ignore malformed fixture */ }
              }
              const keysToCheck = expectedClauseIds.length ? expectedClauseIds : Object.keys(verdictsObj);
              if (
                'verdicts' in verdictsObj &&
                verdictsObj.verdicts &&
                typeof verdictsObj.verdicts === 'object' &&
                !Array.isArray(verdictsObj.verdicts) &&
                keysToCheck.some((cid) => !(cid in verdictsObj))
              ) {
                errors.push(
                  'audit.json wraps entries inside a nested "verdicts" key; flatten it so each clause_id maps directly at the top level ({ "<clause_id>": { "label": ..., "evidence_spans": [...] } }).',
                );
              }
              for (const cid of keysToCheck) {
                const entry = verdictsObj[cid];
                if (!entry || typeof entry !== 'object') {
                  errors.push(`Missing verdict for clause "${cid}".`);
                  continue;
                }
                if (typeof entry.label !== 'string' || !validLabels.has(entry.label)) {
                  errors.push(`Invalid label "${String(entry.label)}" for clause "${cid}" (expected entailed|contradicted|not_mentioned).`);
                }
                if (!Array.isArray(entry.evidence_spans)) {
                  errors.push(`evidence_spans must be an integer array for clause "${cid}".`);
                } else {
                  if (entry.label === 'not_mentioned' && entry.evidence_spans.length > 0) {
                    errors.push(`Clause "${cid}" is not_mentioned so evidence_spans must be [].`);
                  }
                  if ((entry.label === 'entailed' || entry.label === 'contradicted') && entry.evidence_spans.length === 0) {
                    errors.push(`Clause "${cid}" is ${entry.label} and requires at least one span_id.`);
                  }
                  for (const sid of entry.evidence_spans) {
                    if (typeof sid !== 'number' || !Number.isInteger(sid) || (validSpanIds && !validSpanIds.has(sid))) {
                      errors.push(`Clause "${cid}" cites out-of-bounds/invalid span_id ${String(sid)}.`);
                    }
                  }
                }
              }
            }
          } else {
            // verdicts.json
            const list = Array.isArray(parsed)
              ? parsed
              : parsed && typeof parsed === 'object' && Array.isArray((parsed as { verdicts?: unknown }).verdicts)
                ? (parsed as { verdicts: unknown[] }).verdicts
                : null;
            if (!list) {
              errors.push('verdicts.json must be a JSON array of { claim_id, label, evidence } entries.');
            } else {
              const validLabels = new Set(['SUPPORT', 'CONTRADICT', 'NOT_ENOUGH_INFO']);
              let expectedClaimIds: string[] = [];
              if (files.includes('claims.json')) {
                try {
                  const claimsRaw = JSON.parse(String(await rawService.readFile('claims.json')));
                  if (Array.isArray(claimsRaw)) {
                    expectedClaimIds = claimsRaw
                      .map((c) => String((c as Record<string, unknown>)?.claim_id ?? (c as Record<string, unknown>)?.id ?? '').trim())
                      .filter(Boolean);
                  }
                } catch { /* ignore */ }
              }
              const docLengths = new Map<number, number>();
              if (files.includes('corpus_subset.json')) {
                try {
                  const docsRaw = JSON.parse(String(await rawService.readFile('corpus_subset.json')));
                  if (Array.isArray(docsRaw)) {
                    for (const d of docsRaw) {
                      if (d && typeof d === 'object' && typeof (d as { doc_id?: unknown }).doc_id === 'number') {
                        const abs = (d as { abstract?: unknown; sentences?: unknown }).abstract ?? (d as { sentences?: unknown }).sentences;
                        docLengths.set((d as { doc_id: number }).doc_id, Array.isArray(abs) ? abs.length : 0);
                      }
                    }
                  }
                } catch { /* ignore */ }
              }
              const byClaim = new Map<string, Record<string, unknown>>();
              for (const item of list) {
                if (item && typeof item === 'object') {
                  const rec = item as Record<string, unknown>;
                  if (rec.claim_id !== undefined) byClaim.set(String(rec.claim_id), rec);
                }
              }
              const idsToCheck = expectedClaimIds.length ? expectedClaimIds : [...byClaim.keys()];
              for (const cid of idsToCheck) {
                const entry = byClaim.get(cid);
                if (!entry) {
                  errors.push(`Missing verdict for claim_id=${cid}.`);
                  continue;
                }
                if (typeof entry.label !== 'string' || !validLabels.has(entry.label)) {
                  errors.push(`Invalid label "${String(entry.label)}" for claim_id=${cid} (expected SUPPORT|CONTRADICT|NOT_ENOUGH_INFO).`);
                }
                if (!Array.isArray(entry.evidence)) {
                  errors.push(`evidence must be an array for claim_id=${cid}.`);
                } else {
                  if (entry.label === 'NOT_ENOUGH_INFO' && entry.evidence.length > 0) {
                    errors.push(`claim_id=${cid} is NOT_ENOUGH_INFO so evidence must be [].`);
                  }
                  if ((entry.label === 'SUPPORT' || entry.label === 'CONTRADICT') && entry.evidence.length === 0) {
                    errors.push(`claim_id=${cid} is ${entry.label} and requires cited document sentences.`);
                  }
                  for (const ev of entry.evidence) {
                    const evObj = ev as { doc_id?: unknown; sentences?: unknown };
                    const docId = typeof evObj?.doc_id === 'number' ? evObj.doc_id : NaN;
                    if (docLengths.size > 0 && !docLengths.has(docId)) {
                      errors.push(`claim_id=${cid} cites unknown doc_id=${String(evObj?.doc_id)}.`);
                      continue;
                    }
                    const maxSent = docLengths.get(docId);
                    if (!Array.isArray(evObj?.sentences) || evObj.sentences.length === 0) {
                      errors.push(`claim_id=${cid} cites doc_id=${String(evObj?.doc_id)} with empty sentences.`);
                    } else if (maxSent !== undefined) {
                      for (const sIdx of evObj.sentences) {
                        if (typeof sIdx !== 'number' || !Number.isInteger(sIdx) || sIdx < 0 || sIdx >= maxSent) {
                          errors.push(`claim_id=${cid} cites out-of-bounds sentence ${String(sIdx)} in doc_id=${docId} (len=${maxSent}).`);
                        }
                      }
                    }
                  }
                }
              }
            }
          }
          if (errors.length > 0) {
            return {
              summary: `[auto-check] ERROR (${cleanRel}): ${errors.length} issue(s): ${errors.slice(0, 4).join(' ; ')}`,
              hasError: true,
              blockingReason: errors.slice(0, 2).join(' ; '),
            };
          }
          return {
            summary: `[auto-check] OK (${cleanRel}): valid JSON, labels, and span/sentence bounds verified.`,
            hasError: false,
          };
        } catch {
          return null;
        }
      }

      // 3. Fast code syntax check (`.py`, `.js`/`.mjs`/`.cjs`, `.cpp`/`.cc`/`.cxx`/`.h`/`.hpp`)
      try {
        const qPath = shellQuoteSingle(cleanRel);
        if (ext === '.py') {
          const check = await rawService.exec(`python3 -B -m py_compile ${qPath}`, { timeoutMs: 3000 });
          if (check.exitCode === 127 || check.timedOut) return null;
          if (check.exitCode !== 0) {
            const errLine = String(check.stderr || check.stdout || '').trim().split(/\r?\n/).slice(-2).join(' | ').slice(0, 200);
            return {
              summary: `[auto-check] ERROR (python syntax in ${cleanRel}): ${errLine}`,
              hasError: true,
              blockingReason: `Python syntax error: ${errLine.slice(0, 140)}`,
            };
          }
          return { summary: `[auto-check] OK (${cleanRel}): passed python3 py_compile.`, hasError: false };
        }
        if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
          const check = await rawService.exec(`node --check ${qPath}`, { timeoutMs: 3000 });
          if (check.exitCode === 127 || check.timedOut) return null;
          if (check.exitCode !== 0) {
            const errLine = String(check.stderr || check.stdout || '').trim().split(/\r?\n/).slice(0, 2).join(' | ').slice(0, 200);
            return {
              summary: `[auto-check] ERROR (JS syntax in ${cleanRel}): ${errLine}`,
              hasError: true,
              blockingReason: `JS syntax error: ${errLine.slice(0, 140)}`,
            };
          }
          return { summary: `[auto-check] OK (${cleanRel}): passed node --check.`, hasError: false };
        }
        if (ext === '.cpp' || ext === '.cc' || ext === '.cxx' || ext === '.h' || ext === '.hpp') {
          const isHeader = ext === '.h' || ext === '.hpp';
          const hdrFlag = isHeader ? '-x c++-header ' : '';
          const check = await rawService.exec(
            `command -v g++ >/dev/null 2>&1 || exit 127; g++ -fsyntax-only -std=c++17 ${hdrFlag}-I. -Iinclude -Isrc ${qPath}`,
            { timeoutMs: 3000 },
          );
          if (check.exitCode === 127 || check.timedOut) return null;
          if (check.exitCode !== 0) {
            const errLines = String(check.stderr || check.stdout || '').trim().split(/\r?\n/);
            const firstErr = (errLines.find((l) => /\berror:/i.test(l)) ?? errLines[0] ?? '').slice(0, 200);
            return {
              summary: `[auto-check] ERROR (C++17 syntax in ${cleanRel}): ${firstErr}`,
              hasError: true,
              blockingReason: `C++17 syntax error: ${firstErr.slice(0, 140)}`,
            };
          }
          return { summary: `[auto-check] OK (${cleanRel}): passed g++ -fsyntax-only -std=c++17.`, hasError: false };
        }
      } catch {
        return null;
      }
      return null;
    };

    const DELIVERABLE_CANDIDATES = [
      'answer.txt',
      'answer.sql',
      'query.sql',
      'audit.json',
      'verdicts.json',
      'answer.json',
      'solution.py',
      'decision.json',
      'regex.txt',
    ];
    const buildWorkspaceStateAnchor = (): string | null => {
      try {
        const writtenSet = new Set<string>([
          ...actions
            .filter((a) => a.tool === 'env.writeFile' && a.ok && typeof (a.args as { relPath?: unknown })?.relPath === 'string')
            .map((a) => normalizeWorkspaceRelPath(String((a.args as { relPath: string }).relPath), env.workspaceRoot))
            .filter(Boolean),
          ...bashModifiedDeliverables,
        ]);
        const root = env.workspaceRoot;
        const pendingDeliverables: string[] = [];
        for (const name of DELIVERABLE_CANDIDATES) {
          const mentioned = task.prompt.toLowerCase().includes(name);
          const abs = root ? join(root, name) : '';
          const existsOnDisk = Boolean(abs && existsSync(abs));
          if (!mentioned && !existsOnDisk) continue;
          if (!writtenSet.has(name)) {
            if (!existsOnDisk) {
              pendingDeliverables.push(`${name}(missing/TODO)`);
            } else {
              try {
                const raw = readFileSync(abs, 'utf8').trim();
                if (!raw || /^(?:TODO|TBD|--\s*TODO|#\s*TODO|\{\s*\}|\[\s*\])$/i.test(raw)) {
                  pendingDeliverables.push(`${name}(TODO/untouched)`);
                } else {
                  pendingDeliverables.push(`${name}(untouched)`);
                }
              } catch {
                pendingDeliverables.push(`${name}(untouched)`);
              }
            }
          }
        }
        const dirty = [...writtenSet].sort();
        const dirtyPart = dirty.length ? dirty.slice(0, 10).join(', ') : 'none';
        const pendingPart = pendingDeliverables.length
          ? `; still untouched/TODO: ${pendingDeliverables.slice(0, 6).join(', ')}`
          : '';
        return `[Workspace state: modified/written=${dirtyPart}${pendingPart}]`;
      } catch {
        return null;
      }
    };

    const offloadedOutputs = new Map<string, string>();
    let nextOutputId = 1;
    const inspectorReadOnlyStorage = new AsyncLocalStorage<boolean>();
    const assertWritable = (op: string): void => {
      if (inspectorReadOnlyStorage.getStore() === true) {
        throw new Error(`spawnInspector is strictly read-only (${op} is blocked); return findings to the parent agent to make edits.`);
      }
    };
    const storeOffloadedOutput = (text: string): string => {
      const id = `out_${nextOutputId++}`;
      offloadedOutputs.set(id, text);
      return id;
    };

    let runtimeRef: NatlangRuntime | undefined;
    let criticDriverRef: ModelDriver | undefined;
    let cachedContextTokens: number | null | undefined;
    const hasNativeCompaction = (): boolean => {
      if (process.env.NATLANG_NEURALESE_COMPACTION?.trim() === 'crisp') return false;
      const neuralese = runtimeRef?.options.neuralese;
      if (!neuralese?.capture || neuralese.compaction === 'crisp') return false;
      const modelOpt = runtimeRef?.options.model;
      const driver = typeof modelOpt === 'function' ? modelOpt : modelOpt?.driver;
      return supportsNeuralese(driver);
    };
    const resolveContextTokens = async (): Promise<number | null> => {
      if (cachedContextTokens !== undefined) return cachedContextTokens;
      const modelOpt = runtimeRef?.options.model;
      const configured =
        typeof modelOpt === 'object' && modelOpt
          ? (modelOpt as { contextWindow?: number }).contextWindow
          : undefined;
      if (typeof configured === 'number' && Number.isFinite(configured) && configured > 0) {
        cachedContextTokens = configured;
        return cachedContextTokens;
      }
      const driver = (typeof modelOpt === 'function' ? modelOpt : modelOpt?.driver) as
        | (ModelDriver & { contextWindow?: () => Promise<number | undefined> })
        | undefined;
      if (driver?.contextWindow) {
        try {
          const w = await driver.contextWindow();
          if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
            cachedContextTokens = w;
            return cachedContextTokens;
          }
        } catch { /* ignore */ }
      }
      cachedContextTokens = null;
      return null;
    };
    const willTriggerNativeCompactValue = async (charLength: number): Promise<boolean> => {
      if (!hasNativeCompaction()) return false;
      const ctxTokens = await resolveContextTokens();
      return charLength > shownCharsFor(ctxTokens);
    };

    const sliceOutputSync = (id: string, full: string, start = 0, length = 4000) => {
      const s = Math.max(0, Math.floor(Number(start) || 0));
      const len = Math.max(1, Math.min(16384, Math.floor(Number(length) || 4000)));
      return {
        id,
        start: s,
        end: Math.min(full.length, s + len),
        totalChars: full.length,
        text: full.slice(s, s + len),
      };
    };

    const searchOutputSync = (id: string, full: string, pattern: string, maxMatches = 25) => {
      let re: RegExp;
      try {
        re = new RegExp(String(pattern), 'i');
      } catch {
        const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        re = new RegExp(escaped, 'i');
      }
      const limit = Math.max(1, Math.min(100, Math.floor(Number(maxMatches) || 25)));
      const lines = full.split('\n');
      const matches: Array<{ line: number; text: string }> = [];
      for (let i = 0; i < lines.length && matches.length < limit; i++) {
        if (re.test(lines[i]!)) {
          matches.push({ line: i + 1, text: lines[i]!.slice(0, 320) });
        }
      }
      return { id, totalLines: lines.length, matchCount: matches.length, matches };
    };

    const rawExtras = rawService as Record<string, unknown>;
    const rawEditFile = typeof rawExtras.editFile === 'function'
      ? (rawExtras.editFile as (...args: unknown[]) => Promise<unknown>)
      : undefined;
    const rawPatchFile = typeof rawExtras.patchFile === 'function'
      ? (rawExtras.patchFile as (...args: unknown[]) => Promise<unknown>)
      : undefined;

    const readFileCore = async (relPath: unknown, windowForChat: boolean) => {
      const resolvedPath = containsNeuraleseRef(relPath)
        ? await resolveTextBoundaryString(relPath)
        : String(relPath ?? '');
      const key = `readFile:${resolvedPath}`;
      try {
        const res = await rawService.readFile(resolvedPath);
        const text = String(res ?? '');
        recordRepeat(key, `env.readFile(${JSON.stringify(resolvedPath)})`, `ok:${text}`);
        actions.push({ tool: 'env.readFile', args: { relPath: resolvedPath }, ok: true });
        // Detect binary files read as UTF-8 text (NUL bytes or heavy U+FFFD replacement chars in head)
        // so the model does not waste turns trying to parse corrupted binary strings in JS eval.
        const headSample = text.slice(0, 4096);
        let nulCount = 0;
        let replacementCount = 0;
        for (let i = 0; i < headSample.length; i++) {
          const code = headSample.charCodeAt(i);
          if (code === 0) nulCount++;
          else if (code === 0xfffd) replacementCount++;
        }
        if (nulCount >= 2 || replacementCount >= 8) {
          const binaryNotice = `[Binary file detected: ${resolvedPath} (${text.length} UTF-8 chars with corrupted binary bytes). read()/read_file decodes UTF-8 text and corrupts binary data; inspect binary files with Python via bash (e.g. open(${JSON.stringify(resolvedPath)}, "rb").read()).]`;
          return untrusted(binaryNotice, `env:${env.id}:file:${resolvedPath}`);
        }
        if (text.length > MAX_INLINE_TOOL_OUTPUT_CHARS) {
          const handle = storeOffloadedOutput(text);
          if (windowForChat && !(await willTriggerNativeCompactValue(text.length))) {
            return untrusted(windowOversizedOutput(text, handle).text, `env:${env.id}:file:${resolvedPath}`);
          }
        }
        return res;
      } catch (err) {
        const errMsg = String(err instanceof Error ? err.message : err);
        if (!errMsg.startsWith('Loop detected:')) {
          recordRepeat(key, `env.readFile(${JSON.stringify(resolvedPath)})`, `err:${errMsg.slice(0, 240)}`);
        }
        actions.push({
          tool: 'env.readFile',
          args: { relPath: resolvedPath, error: errMsg.slice(0, 240) },
          ok: false,
        });
        throw err;
      }
    };

    const execCore = async (
      command: unknown,
      opts: Parameters<typeof rawService.exec>[1] | undefined,
      windowForChat: boolean,
    ) => {
      assertWritable('exec');
      const resolvedCommand = await resolveTextBoundaryString(command);
      const resolvedOpts = opts && containsNeuraleseRef(opts)
        ? ((await resolveTextBoundaryArg(opts)) as Parameters<typeof rawService.exec>[1])
        : opts;
      const res = await rawService.exec(resolvedCommand, resolvedOpts);
      let stderrText = res.stderr ? String(res.stderr).trim() : '';
      // Teach immediately when an unset shell variable (${outDir}, $dest) expands to empty path in bash.
      const STANDARD_SHELL_VARS = new Set([
        'PATH', 'HOME', 'USER', 'PWD', 'OLDPWD', 'SHELL', 'TERM', 'TMPDIR', 'LANG', 'LC_ALL',
        'IFS', 'RANDOM', 'LINENO', 'SECONDS', 'PPID', 'UID', 'EUID', 'HOSTNAME',
      ]);
      if (res.exitCode !== 0 && /no such file|not found/i.test(stderrText)) {
        const varMatches = [...resolvedCommand.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g)];
        const unsetVar = varMatches
          .map((m) => m[1])
          .find((name) => name && !STANDARD_SHELL_VARS.has(name) && !new RegExp(`(?:\\b${name}=|\\bfor\\s+${name}\\b|\\bread\\b[^;|&\\n]*\\b${name}\\b)`).test(resolvedCommand));
        if (unsetVar) {
          stderrText = `${stderrText}\n[Hint: shell variable $${unsetVar} is unset in this command and expanded to empty string; use the concrete literal path or assign ${unsetVar}=... in the same command.]`;
          res.stderr = untrusted(stderrText, `env:${env.id}:stderr`);
        }
      }
      // Teach immediately when bash fails trying to `cd /app` in a non-container workspace root.
      if (
        res.exitCode !== 0 &&
        /\bcd\b[^\n;|&]*\/app\b/.test(resolvedCommand) &&
        /cd:[^\n]*\/app[^\n]*no such file or directory/i.test(stderrText)
      ) {
        const cwdHint = '[Hint: Your current working directory is already the workspace root; run commands directly with relative paths.]';
        stderrText = stderrText ? `${stderrText}\n${cwdHint}` : cwdHint;
        res.stderr = untrusted(stderrText, `env:${env.id}:stderr`);
      }
      // Teach immediately when bash references an in-memory offloaded eval handle (e.g. `out_1`) as a disk filename.
      const outHandleMatch = /\b(out_\d+)\b/.exec(resolvedCommand);
      if (
        res.exitCode !== 0 &&
        outHandleMatch &&
        (offloadedOutputs.has(outHandleMatch[1]!) || /no such file|not found|cannot open|cannot access/i.test(stderrText))
      ) {
        const handleId = outHandleMatch[1]!;
        const handleHint = `[Hint: "${handleId}" is an in-memory eval handle, not a file on disk; use eval: env.searchOutput("${handleId}", "pattern") or env.sliceOutput("${handleId}", 0, 4000).]`;
        stderrText = stderrText ? `${stderrText}\n${handleHint}` : handleHint;
        res.stderr = untrusted(stderrText, `env:${env.id}:stderr`);
      }
      const ok = res.exitCode === 0 && !res.blocked && !res.timedOut;
      const stdoutStr = res.stdout ? String(res.stdout) : '';
      const stderrFull = res.stderr ? String(res.stderr) : '';
      const stdoutTail = stdoutStr.trim().slice(-240);
      const stderrSnippet = stderrText.slice(-240);
      actions.push({
        tool: 'env.exec',
        args: {
          command: resolvedCommand,
          exitCode: res.exitCode,
          ...(stdoutTail ? { stdoutTail } : {}),
          ...(stderrSnippet ? { stderr: stderrSnippet } : {}),
          ...(res.timedOut ? { timedOut: true } : {}),
        },
        ok,
      });
      const trimmedCmd = resolvedCommand.trim();
      const execSig = `${res.exitCode}\0${stdoutStr}\0${stderrText}`;
      const bashAutoCheckSummaries: string[] = [];
      if (!ok) {
        recordRepeat(`exec:${trimmedCmd}`, `failing env.exec(${JSON.stringify(trimmedCmd.slice(0, 80))})`, execSig);
      } else {
        const prevSnapshot = lastWorkspaceSnapshot;
        const nextSnapshot = snapshotWorkspaceFiles();
        const nextFp = computeWorkspaceFingerprint(nextSnapshot);
        const workspaceChanged = nextFp !== lastWorkspaceFingerprint;
        if (workspaceChanged) {
          lastWorkspaceSnapshot = nextSnapshot;
          lastWorkspaceFingerprint = nextFp;
        }
        const { isReadOnlyOrTmpPipe, cmdClass } = classifyShellCommand(trimmedCmd);
        if (workspaceChanged) {
          resetLoopTracker(false);
          const modifiedDeliverables: string[] = [];
          for (const [rel, meta] of nextSnapshot) {
            if (prevSnapshot.get(rel) !== meta && isBashDeliverablePath(rel)) {
              modifiedDeliverables.push(rel);
              bashModifiedDeliverables.add(rel);
              markWorkspaceCodeEdited(rel);
              if (modifiedDeliverables.length >= 4) break;
            }
          }
          for (const rel of modifiedDeliverables) {
            try {
              const contentText = String((await rawService.readFile(rel)) ?? '');
              const checkResult = await runPostWriteAutoCheck(rel, contentText);
              recordAutoCheckState(rel, checkResult);
              if (checkResult) {
                bashAutoCheckSummaries.push(checkResult.summary);
              }
            } catch {
              // Ignore unreadable transient deliverable.
            }
          }
        } else {
          if (
            res.exitCode === 0 &&
            BEHAVIORAL_VERIFY_CMD_RE.test(trimmedCmd) &&
            !SYNTAX_ONLY_CHECK_RE.test(trimmedCmd) &&
            !NON_BEHAVIORAL_PROBE_RE.test(trimmedCmd)
          ) {
            markBehavioralVerificationRun();
          }
          if (isReadOnlyOrTmpPipe) {
            // Pipes (`grep ... | ...`), read-only git checks, and `/tmp` redirections (`> /tmp/...`) never defeat the loop breaker.
            recordRepeat(`exec:${trimmedCmd}`, `env.exec(${JSON.stringify(trimmedCmd.slice(0, 80))})`, execSig);
          } else if (cmdClass && cmdClass !== lastNonReadOnlyCmdClass) {
            resetLoopTracker(false);
            lastNonReadOnlyCmdClass = cmdClass;
            recordRepeat(`exec:${trimmedCmd}`, `env.exec(${JSON.stringify(trimmedCmd.slice(0, 80))})`, execSig);
          } else {
            recordRepeat(`exec:${trimmedCmd}`, `env.exec(${JSON.stringify(trimmedCmd.slice(0, 80))})`, execSig);
          }
        }
      }
      let outStdout = res.stdout;
      let outStderr = res.stderr;
      let stdoutHandle: string | undefined;
      let stderrHandle: string | undefined;
      if (stdoutStr.length > MAX_INLINE_TOOL_OUTPUT_CHARS) {
        stdoutHandle = storeOffloadedOutput(stdoutStr);
        if (windowForChat && !(await willTriggerNativeCompactValue(stdoutStr.length))) {
          outStdout = untrusted(windowOversizedOutput(stdoutStr, stdoutHandle).text, `env:${env.id}:stdout`);
        }
      }
      if (stderrFull.length > MAX_INLINE_TOOL_OUTPUT_CHARS) {
        stderrHandle = storeOffloadedOutput(stderrFull);
        if (windowForChat && !(await willTriggerNativeCompactValue(stderrFull.length))) {
          outStderr = untrusted(windowOversizedOutput(stderrFull, stderrHandle).text, `env:${env.id}:stderr`);
        }
      }
      return {
        ...res,
        stdout: outStdout,
        stderr: outStderr,
        ...(bashAutoCheckSummaries.length ? { autoCheck: bashAutoCheckSummaries.join('\n') } : {}),
        ...(stdoutHandle ? { stdoutHandle, stdoutTotalChars: stdoutStr.length } : {}),
        ...(stderrHandle ? { stderrHandle, stderrTotalChars: stderrFull.length } : {}),
      };
    };

    const auditedEnvService = {
      outputs: Object.freeze({
        list: () =>
          [...offloadedOutputs.entries()].map(([id, content]) => ({
            id,
            chars: content.length,
            lines: content.split('\n').length,
          })),
        get: (id: string) => offloadedOutputs.get(String(id)) ?? null,
      }),
      sliceOutput: (id: unknown, start = 0, length = 4000) => {
        if (containsNeuraleseRef(id)) {
          return resolveTextBoundaryString(id).then((resolved) => {
            const full = offloadedOutputs.get(resolved) ?? resolved;
            return sliceOutputSync(offloadedOutputs.has(resolved) ? resolved : 'neuralese', full, start, length);
          });
        }
        const key = String(id);
        const full = offloadedOutputs.get(key);
        if (full === undefined) {
          throw new Error(`Unknown output handle "${key}". Available: ${[...offloadedOutputs.keys()].join(', ') || 'none'}`);
        }
        return sliceOutputSync(key, full, start, length);
      },
      searchOutput: (id: unknown, pattern: unknown, maxMatches = 25) => {
        if (containsNeuraleseRef(id) || containsNeuraleseRef(pattern)) {
          return Promise.all([resolveTextBoundaryString(id), resolveTextBoundaryString(pattern)]).then(
            ([resolvedId, resolvedPattern]) => {
              const full = offloadedOutputs.get(resolvedId) ?? (containsNeuraleseRef(id) ? resolvedId : undefined);
              if (full === undefined) {
                throw new Error(`Unknown output handle "${resolvedId}". Available: ${[...offloadedOutputs.keys()].join(', ') || 'none'}`);
              }
              return searchOutputSync(
                offloadedOutputs.has(resolvedId) ? resolvedId : 'neuralese',
                full,
                resolvedPattern,
                maxMatches,
              );
            },
          );
        }
        const key = String(id);
        const full = offloadedOutputs.get(key);
        if (full === undefined) {
          throw new Error(`Unknown output handle "${key}". Available: ${[...offloadedOutputs.keys()].join(', ') || 'none'}`);
        }
        return searchOutputSync(key, full, String(pattern), maxMatches);
      },
      listFiles: (relDir?: string | { dir?: string; path?: string } | unknown) => {
        const p = (async () => {
          const resolvedDir = containsNeuraleseRef(relDir)
            ? (isNeuraleseRef(relDir)
                ? await resolveTextBoundaryString(relDir)
                : ((await resolveTextBoundaryArg(relDir)) as string | { dir?: string; path?: string }))
            : (relDir as string | { dir?: string; path?: string } | undefined);
          const key = `listFiles:${JSON.stringify(resolvedDir ?? '.')}`;
          try {
            const res = await rawService.listFiles(resolvedDir);
            recordRepeat(key, `env.listFiles(${JSON.stringify(resolvedDir ?? '.')})`, JSON.stringify(res));
            actions.push({ tool: 'env.listFiles', args: { relDir: resolvedDir }, ok: true });
            return res;
          } catch (err) {
            const errMsg = String(err instanceof Error ? err.message : err);
            if (!errMsg.startsWith('Loop detected:')) {
              recordRepeat(key, `env.listFiles(${JSON.stringify(resolvedDir ?? '.')})`, `err:${errMsg.slice(0, 240)}`);
            }
            actions.push({
              tool: 'env.listFiles',
              args: { relDir: resolvedDir, error: errMsg.slice(0, 240) },
              ok: false,
            });
            throw err;
          }
        })();
        (p as unknown as Record<symbol, unknown>)[Symbol.for('natlang.service-promise')] = true;
        return p;
      },
      readFile: async (relPath: unknown) => readFileCore(relPath, false),
      ...(rawService.chmod
        ? {
            chmod: async (relPath: unknown, mode: number | string | unknown) => {
              assertWritable('chmod');
              resetLoopTracker();
              const resolvedPath = containsNeuraleseRef(relPath) ? await resolveTextBoundaryString(relPath) : String(relPath ?? '');
              const resolvedMode = (containsNeuraleseRef(mode) ? await resolveTextBoundaryString(mode) : mode) as number | string;
              try {
                const res = await rawService.chmod!(resolvedPath, resolvedMode);
                actions.push({ tool: 'env.chmod', args: { relPath: resolvedPath, mode: resolvedMode }, ok: true });
                return res;
              } catch (err) {
                actions.push({
                  tool: 'env.chmod',
                  args: { relPath: resolvedPath, mode: resolvedMode, error: String(err instanceof Error ? err.message : err).slice(0, 240) },
                  ok: false,
                });
                throw err;
              }
            },
          }
        : {}),
      ...(rawService.mkdir
        ? {
            mkdir: async (relPath: unknown) => {
              assertWritable('mkdir');
              const resolvedPath = containsNeuraleseRef(relPath) ? await resolveTextBoundaryString(relPath) : String(relPath ?? '');
              const res = await rawService.mkdir!(resolvedPath);
              recordRepeat(`mkdir:${resolvedPath}`, `env.mkdir(${JSON.stringify(resolvedPath)})`, 'ok');
              actions.push({ tool: 'env.mkdir', args: { relPath: resolvedPath }, ok: true });
              return res;
            },
          }
        : {}),
      ...(rawService.exists
        ? {
            exists: async (relPath: unknown) => {
              const resolvedPath = containsNeuraleseRef(relPath) ? await resolveTextBoundaryString(relPath) : String(relPath ?? '');
              const res = await rawService.exists!(resolvedPath);
              actions.push({ tool: 'env.exists', args: { relPath: resolvedPath, exists: res }, ok: true });
              return res;
            },
          }
        : {}),
      ...(rawEditFile
        ? {
            editFile: async (...args: unknown[]) => {
              assertWritable('editFile');
              resetLoopTracker();
              const resolvedArgs = await Promise.all(args.map((arg) => resolveTextBoundaryArg(arg)));
              const res = await rawEditFile(...resolvedArgs);
              markWorkspaceCodeEdited(typeof resolvedArgs[0] === 'string' ? resolvedArgs[0] : undefined);
              actions.push({ tool: 'env.editFile', args: { argCount: resolvedArgs.length }, ok: true });
              return res;
            },
          }
        : {}),
      ...(rawPatchFile
        ? {
            patchFile: async (...args: unknown[]) => {
              assertWritable('patchFile');
              resetLoopTracker();
              const resolvedArgs = await Promise.all(args.map((arg) => resolveTextBoundaryArg(arg)));
              const res = await rawPatchFile(...resolvedArgs);
              markWorkspaceCodeEdited(typeof resolvedArgs[0] === 'string' ? resolvedArgs[0] : undefined);
              actions.push({ tool: 'env.patchFile', args: { argCount: resolvedArgs.length }, ok: true });
              return res;
            },
          }
        : {}),
      writeFile: async (relPath: Parameters<typeof rawService.writeFile>[0] | unknown, content?: unknown) => {
        assertWritable('writeFile');
        resetLoopTracker();
        let resolvedRelPath: Parameters<typeof rawService.writeFile>[0];
        if (isNeuraleseRef(relPath)) {
          resolvedRelPath = await resolveTextBoundaryString(relPath);
        } else if (relPath && typeof relPath === 'object' && !Array.isArray(relPath) && containsNeuraleseRef(relPath)) {
          const unpackedObj = (await resolveTextBoundaryArg(relPath)) as Record<string, unknown>;
          for (const k of ['content', 'text'] as const) {
            if (Array.isArray(unpackedObj[k])) {
              unpackedObj[k] = (unpackedObj[k] as unknown[]).map((item) => String(item ?? ''));
            }
          }
          resolvedRelPath = unpackedObj as Parameters<typeof rawService.writeFile>[0];
        } else {
          resolvedRelPath = relPath as Parameters<typeof rawService.writeFile>[0];
        }
        let resolvedContent: string | string[] | undefined;
        if (content !== undefined) {
          const unpacked = await resolveTextBoundaryArg(content);
          resolvedContent = Array.isArray(unpacked)
            ? unpacked.map((item) => String(item ?? ''))
            : typeof unpacked === 'string'
              ? unpacked
              : String(unpacked ?? '');
        }
        const normPath = typeof resolvedRelPath === 'string'
          ? resolvedRelPath
          : String(resolvedRelPath?.path ?? resolvedRelPath?.relPath ?? resolvedRelPath?.file ?? '');
        const rawText = resolvedContent ?? (typeof resolvedRelPath === 'object' && resolvedRelPath ? (resolvedRelPath.content ?? resolvedRelPath.text) : undefined);
        const contentStr = typeof rawText === 'string' ? rawText : Array.isArray(rawText) ? rawText.join('\n') : '';
        const bytes = typeof rawText === 'string' ? rawText.length : Array.isArray(rawText) ? contentStr.length : -1;
        try {
          const res = await rawService.writeFile(resolvedRelPath, resolvedContent);
          resetLoopTracker(true);
          markWorkspaceCodeEdited(normPath);
          actions.push({ tool: 'env.writeFile', args: { relPath: normPath, bytes }, ok: true });
          const checkResult = await runPostWriteAutoCheck(normPath, contentStr);
          recordAutoCheckState(normPath, checkResult);
          if (checkResult) {
            return { ...res, autoCheck: checkResult.summary };
          }
          return res;
        } catch (err) {
          actions.push({
            tool: 'env.writeFile',
            args: { relPath: normPath, bytes, error: String(err instanceof Error ? err.message : err).slice(0, 240) },
            ok: false,
          });
          throw err;
        }
      },
      exec: async (command: unknown, opts?: Parameters<typeof rawService.exec>[1]) => execCore(command, opts, false),
      snapshot: async (label?: unknown) => {
        const resolvedLabel = label === undefined ? undefined : await resolveTextBoundaryString(label);
        const res = await rawService.snapshot(resolvedLabel);
        actions.push({ tool: 'env.snapshot', args: { label: resolvedLabel }, ok: true });
        return res;
      },
      restore: async (snapshotId: unknown) => {
        assertWritable('restore');
        resetLoopTracker();
        const resolvedId = await resolveTextBoundaryString(snapshotId);
        const res = await rawService.restore(resolvedId);
        actions.push({ tool: 'env.restore', args: { snapshotId: resolvedId }, ok: true });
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

    const sandboxHostTools: NonNullable<NatlangRuntimeOptions['hostTools']> = [
      {
        name: 'bash',
        description: 'Run a shell command inside the task sandbox. Returns { exitCode, stdout, stderr }.',
        parameters: {
          command: { type: 'string', description: 'Shell command to run in the sandbox.' },
          timeout_ms: { type: 'integer', minimum: 1, description: 'Optional timeout in milliseconds.' },
        },
        required: ['command'],
        execute: async (args) =>
          execCore(
            String(args.command ?? ''),
            typeof args.timeout_ms === 'number' ? { timeoutMs: args.timeout_ms } : undefined,
            true,
          ),
      },
      {
        name: 'list_files',
        description: 'List files in the task sandbox (relative path, defaults to ".").',
        parameters: {
          path: { type: 'string', description: 'Optional relative directory path.' },
        },
        readOnly: true,
        execute: async (args) => auditedEnvService.listFiles(typeof args.path === 'string' ? args.path : '.'),
      },
      {
        name: 'read_file',
        description: 'Read a text file from the task sandbox (oversized files >8 KB are windowed and saved to an env.outputs handle).',
        parameters: {
          path: { type: 'string', description: 'Relative or /app path of the file to read.' },
        },
        required: ['path'],
        readOnly: true,
        execute: async (args) => readFileCore(String(args.path ?? ''), true),
      },
      {
        name: 'write_file',
        description: 'Create or replace a file in the task sandbox (creates parent dirs; shebang scripts starting with #! are made executable).',
        parameters: {
          path: { type: 'string', description: 'Relative or /app path of the file to write.' },
          content: { type: 'string', description: 'Full text content to write.' },
        },
        required: ['path', 'content'],
        execute: async (args) =>
          auditedEnvService.writeFile(
            args.path as Parameters<typeof rawService.writeFile>[0],
            args.content as string | string[] | undefined,
          ),
      },
    ];

    const inspectorFn = defineNatlang(INSPECTOR_NL_SOURCE, {
      name: 'evolveReadOnlyInspector',
    });

    const resolveSubagentRepresentation = (
      representation?: 'auto' | 'crisp' | 'neuralese',
    ): {
      mode: 'auto' | 'crisp' | 'neuralese';
      useNeuralese: boolean;
      repr: { kind: 'crisp' } | { kind: 'neuralese' };
    } => {
      const mode = representation ?? 'auto';
      const modelOpt = runtimeRef?.options.model;
      const driver = (typeof modelOpt === 'function' ? modelOpt : modelOpt?.driver) as
        | { nativeState?: unknown; neuralese?: unknown }
        | undefined;
      const supportsNative = Boolean(driver?.nativeState || driver?.neuralese || runtimeRef?.options.neuralese?.port);
      const useNeuralese = mode === 'neuralese' || (mode === 'auto' && supportsNative);
      const repr = useNeuralese ? ({ kind: 'neuralese' } as const) : ({ kind: 'crisp' } as const);
      return { mode, useNeuralese, repr };
    };

    const invokeGenericSubagent = async (
      fn: unknown,
      args: readonly unknown[],
      representation?: 'auto' | 'crisp' | 'neuralese',
    ): Promise<{ value: unknown; useNeuralese: boolean; repr: { kind: 'crisp' } | { kind: 'neuralese' } }> => {
      const { mode, useNeuralese, repr } = resolveSubagentRepresentation(representation);
      try {
        const value = await invokeAt(fn, args, repr);
        return { value, useNeuralese, repr };
      } catch (err) {
        if (mode === 'auto' && useNeuralese && err instanceof NeuraleseUnsupportedError) {
          const fallbackRepr = { kind: 'crisp' } as const;
          const value = await invokeAt(fn, args, fallbackRepr);
          return { value, useNeuralese: false, repr: fallbackRepr };
        }
        throw err;
      }
    };

    const askBatchHelper = async (
      prompts: readonly unknown[],
      options?: Omit<AskBatchOptions, 'onCall'> & { onCall?: AskBatchOptions['onCall'] },
    ): Promise<unknown[]> =>
      runtimeAskBatch(prompts, {
        ...options,
        onCall: (ev) => {
          actions.push({
            tool: 'askBatch',
            args: {
              count: ev.count,
              concurrency: ev.concurrency,
              representation: ev.representation,
              neuralese: ev.neuralese,
              ...(ev.error ? { error: ev.error } : {}),
            },
            ok: ev.ok,
          });
          options?.onCall?.(ev);
        },
      });

    const spawnInspectorHelper = async (
      question: unknown,
      options?: { paths?: readonly string[]; representation?: 'auto' | 'crisp' | 'neuralese' },
    ): Promise<unknown> => {
      const hintPaths = Array.isArray(options?.paths) ? options!.paths.map(String) : [];
      const questionArg = isNeuraleseRef(question) ? question : String(question ?? '');
      const invoked = await inspectorReadOnlyStorage.run(true, () =>
        invokeGenericSubagent(inspectorFn, [questionArg, hintPaths], options?.representation),
      );
      actions.push({
        tool: 'spawnInspector',
        args: {
          question: isNeuraleseRef(question) ? `[${question.$neuralese.type}]` : String(question ?? '').slice(0, 140),
          hintCount: hintPaths.length,
          representation: invoked.repr.kind,
          neuralese: invoked.useNeuralese,
        },
        ok: true,
      });
      return invoked.useNeuralese ? invoked.value : String(invoked.value ?? '');
    };

    const compressOutputHelper = async (
      handleOrText: unknown,
      query?: unknown,
      options?: Omit<CompressOutputOptions, 'resolveHandle' | 'onCall'> & {
        resolveHandle?: CompressOutputOptions['resolveHandle'];
        onCall?: CompressOutputOptions['onCall'];
      },
    ): Promise<unknown> =>
      runtimeCompressOutput(handleOrText, query, {
        ...options,
        resolveHandle: options?.resolveHandle ?? ((key) => offloadedOutputs.get(key)),
        onCall: (ev) => {
          actions.push({
            tool: 'compressOutput',
            args: {
              chars: ev.chars,
              chunks: ev.chunks,
              mode: ev.mode,
              representation: ev.representation,
              neuralese: ev.neuralese,
              query: ev.query,
              ...(ev.error ? { error: ev.error } : {}),
            },
            ok: ev.ok,
          });
          options?.onCall?.(ev);
        },
      });

    const skillDocuments: Record<string, string> = { ...(bundle.skillDisclosure?.documents ?? {}) };
    for (const pkg of bundle.mounted) {
      if (pkg.skillText && !(pkg.id in skillDocuments)) {
        skillDocuments[pkg.id] = pkg.skillText;
        skillDocuments[`skills.${pkg.id}`] = pkg.skillText;
      }
    }
    const readSkillSync = (target: string): string => {
      const rawKey = String(target ?? '').trim();
      const stripped = rawKey.startsWith('skills.') ? rawKey.slice('skills.'.length) : rawKey;
      const found = skillDocuments[rawKey] ?? skillDocuments[stripped] ?? skillDocuments[`skills.${stripped}`];
      if (found === undefined) {
        const available = Object.keys(skillDocuments).filter((k) => !k.startsWith('skills.')).sort();
        throw new Error(`Unknown skill "${rawKey}". Available mounted skills: ${available.join(', ') || 'none'}`);
      }
      actions.push({ tool: 'readSkill', args: { target: rawKey }, ok: true });
      return found;
    };
    const readSkillHelper = (target: unknown): string | Promise<string> => {
      if (containsNeuraleseRef(target)) {
        return resolveTextBoundaryString(target).then((resolved) => readSkillSync(resolved));
      }
      return readSkillSync(String(target ?? ''));
    };

    const readHelper = async (target: unknown): Promise<unknown> => {
      if (isNeuraleseRef(target)) {
        return readNeuraleseForCurrentTask(target);
      }
      if (Array.isArray(target) && containsNeuraleseRef(target)) {
        return resolveTextBoundaryArg(target);
      }
      return auditedEnvService.readFile(typeof target === 'string' ? target : String(target ?? ''));
    };

    const executorPhase: 'initial_executor' | 'retry_executor' =
      (attemptIndex ?? 0) > 0 ? 'retry_executor' : 'initial_executor';

    const simHost: SimulatedEnterpriseToolHost | undefined = task.simulatedServices
      ? createSimulatedEnterpriseToolHost(task.simulatedServices, {
          workspaceRoot: env.workspaceRoot,
          modelDriver: config.driver,
          onAction: (entry) => {
            actions.push({
              tool: `sim:${entry.service}.${entry.operation}`,
              args: {
                ...(entry.collection ? { collection: entry.collection } : {}),
                ...(entry.targetId ? { targetId: entry.targetId } : {}),
                ...entry.args,
                ...(entry.error ? { error: entry.error.slice(0, 240) } : {}),
              },
              ok: entry.ok,
            });
          },
        })
      : undefined;

    const reconcileBorderlineConsensusHelper = async <L extends string = string>(
      items: readonly ConsensusItemInput<L>[],
      options: Omit<BorderlineConsensusOptions<L>, 'driver' | 'runtime'> & {
        driver?: ModelDriver;
        runtime?: NatlangRuntime;
      },
    ) => {
      const res = await reconcileBorderlineConsensus(items, {
        ...options,
        driver: options?.driver ?? criticDriverRef,
        runtime: options?.runtime ?? runtimeRef,
      });
      actions.push({
        tool: 'reconcileBorderlineConsensus',
        args: {
          total: items.length,
          agreedCount: res.agreedCount,
          flippedCount: res.flippedCount,
          tieBreakerTurns: res.tieBreakerTurns,
        },
        ok: true,
      });
      return res;
    };

    const coreServices: Record<string, object> = {
      env: {
        ...auditedEnvService,
        askBatch: askBatchHelper,
        spawnInspector: spawnInspectorHelper,
        compressOutput: compressOutputHelper,
        readSkill: readSkillHelper,
        reconcileBorderlineConsensus: reconcileBorderlineConsensusHelper,
      },
      milestones: milestonesService,
      sh: auditedEnvService.exec,
      read: readHelper,
      write: auditedEnvService.writeFile,
      ls: auditedEnvService.listFiles,
      ...('editFile' in auditedEnvService ? { editFile: auditedEnvService.editFile } : {}),
      ...('patchFile' in auditedEnvService ? { patchFile: auditedEnvService.patchFile } : {}),
      spawnInspector: spawnInspectorHelper,
      readSkill: readSkillHelper,
      reconcileBorderlineConsensus: reconcileBorderlineConsensusHelper,
    };

    const verboseSystemPrompt = process.env.NATLANG_VERBOSE_SYSTEM_PROMPT === '1';
    const simBanner = simHost
      ? `## Mounted Simulated Enterprise Services (ready to call directly inside \`eval\` or via \`enterprise.<name>\`)\n${simHost.formatPlaybookSummary()}\n\n`
      : '';
    const rawPlaybooks = `${simBanner}${bundle.combinedSkillText}`.trim();
    const compactPlaybookBudget = verboseSystemPrompt ? Infinity : 2600;
    const enrichedPlaybooks =
      rawPlaybooks.length > compactPlaybookBudget
        ? `${rawPlaybooks.slice(0, compactPlaybookBudget).trimEnd()}\n... [truncated; call \`readSkill(pkg)\` for full playbook details]`
        : rawPlaybooks;
    const formatCompactHelperIndex = (sigs: readonly string[]): string => {
      if (verboseSystemPrompt) {
        return `## Mounted Domain Helpers & Procedures (call directly inside \`eval\`)\n${sigs.slice(0, 48).map((s) => `- ${s}`).join('\n')}`;
      }
      // Progressive-disclosure Turn-0 diet: keep Turn-0 context crisp (~1-2 KB instead of ~14 KB)
      // while exposing every mounted symbol name and 1-line summary; full signatures remain inspectable via readSkill/eval.
      const lines: string[] = [];
      let used = 0;
      const budget = 2200;
      for (const sig of sigs.slice(0, 48)) {
        const oneLine = sig.replace(/\s+/g, ' ').trim();
        const clipped = oneLine.length > 110 ? `${oneLine.slice(0, 107)}...` : oneLine;
        const entry = `- ${clipped}`;
        if (used + entry.length + 1 > budget) {
          lines.push(`- ... (+${sigs.length - lines.length} more mounted helpers; call \`readSkill(pkg)\` or inspect inside \`eval\`)`);
          break;
        }
        lines.push(entry);
        used += entry.length + 1;
      }
      return `## Mounted Domain Helpers & Procedures (call directly inside \`eval\`)\n${lines.join('\n')}`;
    };
    const helperRecipeSection = procedureNames.length ? formatCompactHelperIndex(procedureNames) : '';
    const retrievedExemplars = selectDiverseExemplars({
      domainRoot,
      mountedPackages: bundle.mountedNames,
      queryPrompt: task.prompt,
      taskFamily: task.taskFamily,
      excludeTaskId: task.id,
      excludeSourceGroup: task.sourceGroup,
      topK: verboseSystemPrompt ? 3 : 2,
    });
    const exemplarSection = formatExemplarsSection(retrievedExemplars, verboseSystemPrompt ? 2200 : 1200);
    const executorSystemAddendum = [
      helperRecipeSection,
      enrichedPlaybooks ? `## Mounted Package Playbooks\n${enrichedPlaybooks}` : '',
      exemplarSection,
    ]
      .filter(Boolean)
      .join('\n\n');

    if (simHost) {
      const mountedSimServices = simHost.asNatlangServices();
      coreServices.enterprise = mountedSimServices;
      for (const [serviceName, client] of Object.entries(mountedSimServices)) {
        if (!(serviceName in coreServices)) {
          coreServices[serviceName] = client;
        }
      }
    }

    const compileSiteScopes = [
      ...new Set([
        ...bundle.mountedNames.map((p) => `pkg:${p}`),
        `domain:${task.domain}`,
        'natlang:global',
      ]),
    ];
    const compileSiteExcludeTasks = [
      ...new Set([task.id, ...(task.sourceGroup ? [task.sourceGroup] : [])].filter(Boolean)),
    ];

    const effectiveConfig: ModelRunnerConfig = {
      ...config,
      ...(config.maxTurns !== undefined ? { maxTurns: config.maxTurns } : !config.driver ? { maxTurns: 50 } : {}),
    };
    const suppressedKbSet = suppressKbIds?.length ? new Set(suppressKbIds.filter(Boolean)) : null;
    const effectiveExperienceKb =
      bundle.compiled.experienceKb && suppressedKbSet
        ? {
            retrieve: async (query: Parameters<NonNullable<typeof bundle.compiled.experienceKb>['retrieve']>[0]) => {
              const hits = await bundle.compiled.experienceKb!.retrieve(query);
              return hits.filter((h) => !suppressedKbSet.has(h.recordId));
            },
          }
        : bundle.compiled.experienceKb;

    const acquired = await acquireRuntime(effectiveConfig, {
      programRoot: domainRoot,
      mountedPackages: bundle.mountedNames,
      codebase,
      packageSites,
      compileSiteScopes,
      compileSiteExcludeTasks,
      phase: executorPhase,
      services: coreServices,
      serviceDeclarations: EXECUTOR_SERVICE_DECLARATIONS,
      ...(executorSystemAddendum ? { systemAddendum: executorSystemAddendum } : {}),
      hostTools: sandboxHostTools,
      compiler: {
        ...(bundle.compiled.compiledDecisions.size ? { compiledDecisions: bundle.compiled.compiledDecisions } : {}),
        ...(bundle.compiled.crispFastPaths.size ? { crispFastPaths: bundle.compiled.crispFastPaths } : {}),
        ...(effectiveExperienceKb ? { experienceKb: effectiveExperienceKb } : {}),
      },
      trace: (tr) => {
        traces.push(tr);
        if (tr.events.some((ev) => ev.kind === 'compaction')) {
          resetLoopTracker(true);
        }
      },
      onCompaction: () => resetLoopTracker(true),
      buildCompactionAnchor: buildWorkspaceStateAnchor,
      capturedTurns,
    });
    runtimeRef = acquired.runtime;
    criticDriverRef = acquired.criticDriver;
    registerNativeAgentHooks(acquired.runtime, {
      buildCompactionAnchor: ({ isRootCall }) => (isRootCall ? buildWorkspaceStateAnchor() : null),
      onCompaction: () => resetLoopTracker(true),
      returnResultGuard: (_args, { isRootCall }) => {
        if (!isRootCall) return null;
        if (autoCheckBlockingByFile.size > 0 && lastGuardedVersion !== deliverableWriteVersion) {
          const targetFile =
            latestWrittenDeliverable && autoCheckBlockingByFile.has(latestWrittenDeliverable)
              ? latestWrittenDeliverable
              : [...autoCheckBlockingByFile.keys()][0]!;
          const reason = autoCheckBlockingByFile.get(targetFile);
          if (reason) {
            lastGuardedVersion = deliverableWriteVersion;
            return `Unresolved [auto-check] issue in ${targetFile} (${reason}); fix it before finishing or call return_result again if you verified it is intentional.`;
          }
        }
        if (
          codeEditVersion > 0 &&
          lastBehavioralVerifyVersion < codeEditVersion &&
          lastUnverifiedGuardVersion !== codeEditVersion
        ) {
          lastUnverifiedGuardVersion = codeEditVersion;
          milestone('post_edit_verification_guard', {
            editVersion: codeEditVersion,
            file: latestCodeEditedFile || null,
          });
          actions.push({
            tool: 'guard.postEditVerification',
            args: { file: latestCodeEditedFile || null, editVersion: codeEditVersion },
            ok: false,
          });
          return `Verification guard: ${latestCodeEditedFile || 'workspace code'} was modified since your last verification step. Run a real behavioral check (test suite, runtime assertions, or build/execute test) before calling return_result.`;
        }
        return null;
      },
    });
    registerContextHelperHooks(acquired.runtime, {
      resolveHandle: (key) => offloadedOutputs.get(key),
      onAskBatchCall: (ev) => {
        actions.push({
          tool: 'askBatch',
          args: {
            count: ev.count,
            concurrency: ev.concurrency,
            representation: ev.representation,
            neuralese: ev.neuralese,
            ...(ev.error ? { error: ev.error } : {}),
          },
          ok: ev.ok,
        });
      },
      onCompressOutputCall: (ev) => {
        actions.push({
          tool: 'compressOutput',
          args: {
            chars: ev.chars,
            chunks: ev.chunks,
            mode: ev.mode,
            representation: ev.representation,
            neuralese: ev.neuralese,
            query: ev.query,
            ...(ev.error ? { error: ev.error } : {}),
          },
          ok: ev.ok,
        });
      },
    });
    if (simHost && !config.driver) {
      const modelOpt = acquired.runtime.options.model;
      const runtimeDriver = typeof modelOpt === 'function' ? modelOpt : modelOpt?.driver;
      if (runtimeDriver) {
        simHost.setModelDriver(runtimeDriver);
      }
    }

    let runtimeClosed = false;
    let deferredCloseTimer: ReturnType<typeof setTimeout> | undefined;
    const closeRuntimeOnce = async (): Promise<void> => {
      if (runtimeClosed) return;
      runtimeClosed = true;
      if (deferredCloseTimer) {
        clearTimeout(deferredCloseTimer);
        deferredCloseTimer = undefined;
      }
      await acquired.close();
    };
    let deferCloseToOracle = false;

    try {
      const workspaceFiles = await env.listFiles();
      const preFlightResult = await runMountedPackagePreFlightHooks(bundle, {
        sh: (cmd, opts) => rawService.exec(cmd, opts),
        read: async (relPath) => String((await rawService.readFile(relPath)) ?? ''),
        listFiles: (relDir) => rawService.listFiles(relDir),
        workspaceFiles: workspaceFiles.slice(0, 300),
        taskPrompt: task.prompt,
        domainId: task.domain,
      });
      if (preFlightResult.executedHooks.length > 0) {
        milestone('preflight_hooks_run', {
          hooks: preFlightResult.executedHooks,
          chars: preFlightResult.digest.length,
        });
        actions.push({
          tool: 'domain.preFlight',
          args: { hooks: preFlightResult.executedHooks, chars: preFlightResult.digest.length },
          ok: true,
        });
      }
      const effectiveTaskPrompt = preFlightResult.digest
        ? `${task.prompt}\n\n--- [Deterministic Package Pre-Flight Digest (already executed before Turn 1)] ---\n${preFlightResult.digest}`
        : task.prompt;
      const specCriticEnabled = resolveSpecCriticEnabled(config.specCritic);
      const specCriticMaxRepairs = Math.max(0, Math.min(2, Math.floor(config.specCriticMaxRepairs ?? 1)));
      const runStartedMs = Date.now();
      let rawOutput: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] } | undefined;
      let failureMode: string | undefined;
      const baseMaxSeconds = config.maxSeconds ?? (config.driver ? undefined : 180);
      const maxSeconds =
        typeof remainingSeconds === 'number' && Number.isFinite(remainingSeconds) && remainingSeconds > 0
          ? (baseMaxSeconds !== undefined ? Math.min(baseMaxSeconds, remainingSeconds) : remainingSeconds)
          : baseMaxSeconds;
      const initialSolveSeconds =
        specCriticEnabled && maxSeconds !== undefined
          ? (maxSeconds <= 30
              ? Math.max(1, Math.floor(maxSeconds * 0.75))
              : Math.max(30, maxSeconds - Math.min(35, Math.max(20, Math.floor(maxSeconds * 0.12)))))
          : maxSeconds;
      const signal = initialSolveSeconds ? AbortSignal.timeout(initialSolveSeconds * 1000) : undefined;
      try {
        rawOutput = await acquired.runtime.run(
          () =>
            solveTask(
              effectiveTaskPrompt,
              task.domain,
              bundle.mountedNames,
              workspaceFiles.slice(0, 200),
            ),
          signal ? { signal } : undefined,
        );
      } catch (err) {
        failureMode = err instanceof Error ? err.message : String(err);
      }
      const collectWrittenFiles = (): string[] => [
        ...new Set(
          actions
            .filter((a) => a.tool === 'env.writeFile' && a.ok && typeof (a.args as { relPath?: unknown })?.relPath === 'string')
            .map((a) => String((a.args as { relPath: string }).relPath)),
        ),
      ];
      let writtenFiles = collectWrittenFiles();
      let specCriticRan = false;
      let specCriticViolations: SpecViolation[] = [];
      let specCriticRepaired = false;
      let specCriticTokens = 0;
      let specCriticTurns = 0;

      const isTimeoutFailure = Boolean(failureMode && /abort|timeout|timed out/i.test(failureMode));
      const canAuditAfterTimeout = isTimeoutFailure && (writtenFiles.length > 0 || hasWorkspaceChanges(env));

      if (specCriticEnabled && (!failureMode || canAuditAfterTimeout)) {
        const remainingMs = maxSeconds
          ? Math.max(5_000, maxSeconds * 1000 - (Date.now() - runStartedMs))
          : undefined;
        const initialCritic = await runAdversarialSpecCritic({
          driver: acquired.criticDriver,
          taskPrompt: task.prompt,
          env,
          candidateOutput: rawOutput,
          editedFiles: writtenFiles,
          actions,
          ...(autoChecksByFile.size ? { autoChecks: Object.fromEntries(autoChecksByFile) } : {}),
          options: remainingMs !== undefined ? { timeoutMs: Math.min(remainingMs, 45_000) } : undefined,
        });
        specCriticRan = true;
        specCriticTokens += initialCritic.tokens;
        specCriticTurns += initialCritic.turns;
        specCriticViolations = initialCritic.verdict.violations;
        actions.push({
          tool: 'specCritic.audit',
          args: {
            passed: initialCritic.verdict.passed,
            violationCount: initialCritic.verdict.violations.length,
            ...(initialCritic.skipped ? { skipped: true } : {}),
            ...(initialCritic.error ? { error: initialCritic.error.slice(0, 180) } : {}),
          },
          ok: initialCritic.verdict.passed,
        });

        if (canAuditAfterTimeout && !initialCritic.skipped && initialCritic.verdict.passed) {
          failureMode = undefined;
          rawOutput ??= initialCritic.verdict.summary;
        }

        let currentVerdict = initialCritic.verdict;
        let currentSkipped = Boolean(initialCritic.skipped);
        for (
          let repairRound = 1;
          repairRound <= specCriticMaxRepairs && !currentSkipped && !currentVerdict.passed && currentVerdict.violations.length > 0;
          repairRound++
        ) {
          const feedback = formatCriticFeedbackForRepair(currentVerdict);
          if (!feedback) break;
          const preRepairSnapId = await env.snapshot(`pre-critic-repair-r${repairRound}`).catch(() => undefined);
          const preRepairOutput = rawOutput;
          const preRepairWrittenFiles = [...writtenFiles];
          const preRepairAutoChecks = new Map(autoChecksByFile);
          const preRepairAutoCheckErrors = new Map(autoCheckErrorsByFile);
          const preRepairActionsLen = actions.length;
          const preRepairSignals = evaluateCandidateActionSignals(actions, failureMode);
          const preRepairErrorCount = [...autoCheckErrorsByFile.values()].filter(Boolean).length;
          const preRepairViolationsCount = currentVerdict.violations.length;
          const restorePreRepair = async (reason: string): Promise<void> => {
            if (preRepairSnapId) {
              await env.restore(preRepairSnapId).catch(() => undefined);
            }
            rawOutput = preRepairOutput;
            writtenFiles = preRepairWrittenFiles;
            autoChecksByFile.clear();
            for (const [k, v] of preRepairAutoChecks) autoChecksByFile.set(k, v);
            autoCheckErrorsByFile.clear();
            for (const [k, v] of preRepairAutoCheckErrors) autoCheckErrorsByFile.set(k, v);
            actions.push({
              tool: 'specCritic.rollback',
              args: { round: repairRound, ...(preRepairSnapId ? { snapshotId: preRepairSnapId } : {}), reason },
              ok: true,
            });
          };

          resetLoopTracker(true);
          const repairPrompt = `${task.prompt}\n\n${feedback}`;
          const latestFiles = await env.listFiles().catch(() => workspaceFiles);
          const repairRemainingMs = maxSeconds
            ? Math.max(5_000, maxSeconds * 1000 - (Date.now() - runStartedMs))
            : undefined;
          const repairSignal = repairRemainingMs !== undefined ? AbortSignal.timeout(repairRemainingMs) : undefined;
          try {
            const repairedOutput = await acquired.runtime.run(
              () =>
                solveTask(
                  repairPrompt,
                  task.domain,
                  bundle.mountedNames,
                  latestFiles.slice(0, 200),
                ),
              repairSignal ? { signal: repairSignal } : undefined,
            );
            rawOutput = repairedOutput;
            writtenFiles = collectWrittenFiles();
          } catch (err) {
            const errMsg = (err instanceof Error ? err.message : String(err)).slice(0, 200);
            actions.push({
              tool: 'specCritic.repair',
              args: { round: repairRound, error: errMsg },
              ok: false,
            });
            await restorePreRepair(`repair_error:${errMsg.slice(0, 120)}`);
            break;
          }

          const postRepairRoundSignals = evaluateCandidateActionSignals(actions.slice(preRepairActionsLen));
          const postRepairErrorCount = [...autoCheckErrorsByFile.values()].filter(Boolean).length;
          const worsenedTestsOrChecks =
            (!preRepairSignals.hasFailingTestOrBuild && postRepairRoundSignals.hasFailingTestOrBuild) ||
            postRepairErrorCount > preRepairErrorCount;

          const postRemainingMs = maxSeconds
            ? Math.max(5_000, maxSeconds * 1000 - (Date.now() - runStartedMs))
            : undefined;
          const postCritic = await runAdversarialSpecCritic({
            driver: acquired.criticDriver,
            taskPrompt: task.prompt,
            env,
            candidateOutput: rawOutput,
            editedFiles: writtenFiles,
            actions,
            ...(autoChecksByFile.size ? { autoChecks: Object.fromEntries(autoChecksByFile) } : {}),
            options: postRemainingMs !== undefined ? { timeoutMs: Math.min(postRemainingMs, 45_000) } : undefined,
          });
          specCriticTokens += postCritic.tokens;
          specCriticTurns += postCritic.turns;
          const worsenedViolations =
            !postCritic.skipped &&
            !postCritic.verdict.passed &&
            postCritic.verdict.violations.length > preRepairViolationsCount;
          actions.push({
            tool: 'specCritic.postRepairAudit',
            args: {
              round: repairRound,
              passed: postCritic.verdict.passed,
              violationCount: postCritic.verdict.violations.length,
              ...(postCritic.skipped ? { skipped: true } : {}),
            },
            ok: postCritic.verdict.passed,
          });
          if (worsenedTestsOrChecks || worsenedViolations) {
            await restorePreRepair(
              worsenedTestsOrChecks ? 'worsened_local_tests_or_autocheck' : 'worsened_critic_violations',
            );
            break;
          }
          currentVerdict = postCritic.verdict;
          currentSkipped = Boolean(postCritic.skipped);
          if (!postCritic.skipped) {
            specCriticViolations = postCritic.verdict.violations;
          }
          if (!postCritic.skipped && postCritic.verdict.passed) {
            specCriticRepaired = true;
            failureMode = undefined;
            break;
          }
        }
      }
      const output =
        typeof rawOutput === 'string'
          ? { summary: rawOutput, editedFiles: writtenFiles, capabilitiesUsed: [] as string[] }
          : rawOutput
            ? {
                summary: rawOutput.summary,
                editedFiles: Array.isArray(rawOutput.editedFiles) ? rawOutput.editedFiles : writtenFiles,
                capabilitiesUsed: Array.isArray(rawOutput.capabilitiesUsed) ? rawOutput.capabilitiesUsed : [],
              }
            : undefined;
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
      const crispHelperNames = new Set(
        procedureNames
          .filter((sig) => sig.includes('[crisp TS]'))
          .map((sig) => sig.split('(')[0]?.split(':')[0]?.trim() ?? '')
          .filter(Boolean),
      );
      for (const [nsKey, nsVal] of Object.entries(codebase)) {
        if (nsVal.kind !== 'namespace') continue;
        const qualifiedSigs: string[] = [];
        formatItemSignatures(nsKey, nsVal.codebase, qualifiedSigs);
        for (const sig of qualifiedSigs) {
          if (!sig.includes('[crisp TS]')) continue;
          const name = sig.split('(')[0]?.split(':')[0]?.trim() ?? '';
          if (name) crispHelperNames.add(name);
        }
      }
      const calledCrispHelpers = new Set<string>();
      if (crispHelperNames.size > 0) {
        const helperPatterns = [...crispHelperNames].map((helper) => {
          const escaped = helper.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const prefix = helper.includes('.') ? '(?<![\\w$])' : '(?<![.\\w$])';
          return [helper, new RegExp(`${prefix}${escaped}\\s*\\(`)] as const;
        });
        for (const turn of trajectory) {
          const calls = ((turn.assistant as { calls?: Array<{ tool?: string; arguments?: unknown }> } | undefined)?.calls) ?? [];
          for (const c of calls) {
            if (c?.tool !== 'eval') continue;
            const code = typeof c.arguments === 'string'
              ? c.arguments
              : typeof (c.arguments as { code?: unknown } | undefined)?.code === 'string'
                ? String((c.arguments as { code: string }).code)
                : '';
            if (!code) continue;
            for (const [helper, pattern] of helperPatterns) {
              if (pattern.test(code)) {
                calledCrispHelpers.add(helper);
              }
            }
          }
        }
      }
      const evalErrorDigest = seenEvalErrors.size ? ` | evalErrors: ${[...seenEvalErrors].join(' ; ')}` : '';
      const exercised = [
        ...new Set([
          ...(Array.isArray(output?.capabilitiesUsed) ? output.capabilitiesUsed.map(String) : []),
          ...stats.calledProcedures,
          ...calledCrispHelpers,
        ]),
      ];

      const allCalledProcedures = [...new Set([...stats.calledProcedures, ...calledCrispHelpers])];
      const activeJit = acquired.runtime.options.compiler?.jit;
      const hasActiveJit = Boolean(activeJit);
      const primaryPkg = bundle.mountedNames.find((p) => p !== 'platform-linux-docker') ?? bundle.mountedNames[0];
      const primaryScope = primaryPkg ? `pkg:${primaryPkg}` : `domain:${task.domain}`;
      const jitBoundEvents: Array<{
        callId?: string;
        siteId?: string;
        cacheKey?: string;
        rolloutId?: string;
        variationalRollout?: import('../runtime/jit.js').VariationalRolloutRecord;
      }> = [];
      for (const tr of traces) {
        for (const ev of tr.events) {
          if (ev.kind !== 'jit_compile_bound') continue;
          jitBoundEvents.push({
            callId: typeof ev.call_id === 'string' ? ev.call_id : tr.callId,
            siteId: typeof ev.site_id === 'string' ? ev.site_id : tr.definitionId,
            cacheKey: typeof ev.cache_key === 'string' ? ev.cache_key : undefined,
            rolloutId: typeof ev.rollout_id === 'string' ? ev.rollout_id : undefined,
            variationalRollout: ev.variational_rollout && typeof ev.variational_rollout === 'object'
              ? (ev.variational_rollout as import('../runtime/jit.js').VariationalRolloutRecord)
              : undefined,
          });
        }
      }
      const recordOracleOutcome = hasActiveJit
        ? async (verdict: {
            passed: boolean;
            score: number;
            criticalFailure?: boolean;
            summary?: string;
            taskId?: string;
            sourceGroup?: string;
          }): Promise<number> => {
            try {
              const verified = Boolean(verdict.passed && !verdict.criticalFailure);
              const taskId = verdict.taskId ?? task.id;
              const sourceGroup = verdict.sourceGroup ?? task.sourceGroup;
              const lessonSummary = [
                output?.summary ? output.summary.slice(0, 260) : '',
                verdict.summary ? `Verifier: ${verdict.summary.slice(0, 180)}` : '',
              ]
                .filter(Boolean)
                .join(' | ');
              let recorded = 0;
              const seenCallIds = new Set<string>();
              const reportedOutcomeKeys = new Set<string>();
              for (const tr of traces) {
                if (!tr.callId || seenCallIds.has(tr.callId)) continue;
                seenCallIds.add(tr.callId);
                const bound = jitBoundEvents.find((b) => b.callId === tr.callId);
                const rec = await recordDelayedOutcome(acquired.runtime, tr.callId, {
                  verified,
                  reward: verdict.score,
                  verificationOutcome: verified ? 'passed' : 'failed_negative',
                  evidenceSource: 'oracle_verified',
                  taskId,
                  ...(sourceGroup ? { sourceGroup } : {}),
                  scope: primaryScope,
                  ...(bound?.cacheKey ? { cacheKey: bound.cacheKey } : {}),
                  ...(bound?.rolloutId ? { rolloutId: bound.rolloutId } : {}),
                  ...(verified && lessonSummary ? { verifiedResult: lessonSummary } : {}),
                });
                if (rec) {
                  recorded += 1;
                  if (bound?.cacheKey || bound?.rolloutId) {
                    reportedOutcomeKeys.add(bound.rolloutId ?? bound.cacheKey!);
                  }
                }
              }
              if (activeJit?.recordOutcomeRemote) {
                for (const bound of jitBoundEvents) {
                  const key = bound.rolloutId ?? bound.cacheKey ?? bound.siteId ?? '';
                  if (!key || reportedOutcomeKeys.has(key)) continue;
                  reportedOutcomeKeys.add(key);
                  try {
                    await activeJit.recordOutcomeRemote({
                      reward: verdict.score,
                      passed: verified,
                      ...(bound.cacheKey ? { cacheKey: bound.cacheKey } : {}),
                      ...(bound.rolloutId ? { rolloutId: bound.rolloutId } : {}),
                      ...(bound.siteId ? { siteId: bound.siteId } : {}),
                      taskId,
                      group: sourceGroup ?? taskId,
                      ...(bound.variationalRollout ? { variationalRollout: bound.variationalRollout } : {}),
                    });
                  } catch {
                    // Best-effort outcome reporting never fails verification.
                  }
                }
              }
              if (verified && recorded === 0) {
                const rootTrace = traces.find((t) => t.parentCallId === null) ?? traces[traces.length - 1];
                const siteId = rootTrace?.definitionId || 'evolveDomainExecutor';
                const fallbackSummary = lessonSummary || `Verified oracle pass on ${taskId}`;
                const rec = recordVerifiedJitSupport(acquired.runtime, siteId, fallbackSummary, {
                  ...(stats.rootCallId ? { traceId: stats.rootCallId } : {}),
                  evidenceSource: 'oracle_verified',
                  verificationOutcome: 'passed',
                  taskId,
                  ...(sourceGroup ? { sourceGroup } : {}),
                  scope: primaryScope,
                  verifiedResult: fallbackSummary,
                  pushToKb: true,
                });
                if (rec) recorded += 1;
              }
              return recorded;
            } finally {
              await closeRuntimeOnce();
            }
          }
        : undefined;
      if (recordOracleOutcome) {
        // Keep the runtime/session open until the caller's post-verification `recordOracleOutcome` completes,
        // with an unref'd safety timer so unused hooks (e.g. held-out tasks) never leak or block process exit.
        deferCloseToOracle = true;
        const safetyMs = Math.max(120_000, (maxSeconds ?? 60) * 2000);
        deferredCloseTimer = setTimeout(() => {
          void closeRuntimeOnce().catch(() => undefined);
        }, safetyMs);
        deferredCloseTimer.unref?.();
      }
      if (simHost?.stateSnapshotPath) {
        simHost.writeStateSnapshot();
      }
      const simulatedToolState = simHost?.getFinalState();
      const simulatedToolAuditLog = simHost?.getAuditLog();
      return {
        output: output ?? null,
        modelId: acquired.modelId,
        ...(stats.rootCallId ? { callId: stats.rootCallId } : {}),
        ...(config.callStoreDir ? { callStoreDir: resolve(config.callStoreDir) } : {}),
        turns: stats.turns + specCriticTurns,
        tokens: stats.tokens + specCriticTokens,
        compiledHit: stats.compiledHit || calledCrispHelpers.size > 0,
        exercisedCapabilities: exercised,
        ...(allCalledProcedures.length ? { calledProcedures: allCalledProcedures } : {}),
        ...(stats.nestedChildCalls > 0 ? { nestedChildCalls: stats.nestedChildCalls } : {}),
        ...(stats.activeWeightAdapters.length ? { activeWeightAdapters: stats.activeWeightAdapters } : {}),
        ...(stats.activeSoftStates.length ? { activeSoftStates: stats.activeSoftStates } : {}),
        ...(stats.retrievedKbIds.length ? { retrievedKbIds: stats.retrievedKbIds } : {}),
        ...(stats.appliedKbIds.length ? { appliedKbIds: stats.appliedKbIds } : {}),
        ...(specCriticRan
          ? {
              specCriticRan: true,
              specCriticViolations,
              specCriticRepaired,
            }
          : {}),
        ...(autoChecksByFile.size ? { autoChecks: Object.fromEntries(autoChecksByFile) } : {}),
        actions,
        ...(trajectory.length ? { trajectory } : {}),
        ...(executionGraph.length ? { executionGraph } : {}),
        traceSummary: `${output?.summary ?? (failureMode ? `executor error: ${failureMode}` : 'executor completed')}${evalErrorDigest}`,
        ...(failureMode ? { failureMode } : {}),
        ...(simulatedToolState ? { simulatedToolState } : {}),
        ...(simulatedToolAuditLog ? { simulatedToolAuditLog } : {}),
        ...(recordOracleOutcome ? { recordOracleOutcome } : {}),
      };
    } finally {
      if (!deferCloseToOracle) {
        await closeRuntimeOnce();
      }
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

const MAX_SKILL_CHARS = 4500;
const MAX_KB_ENTRY_CHARS = 750;

const BACKSLASH_ESCAPE_HINT =
  'Hint: when passing TypeScript code inside a JS string to domainFs.writeFile(...), use String.raw`...` or double backslashes (\\\\s, \\\\d, \\\\w, \\\\n, \\\\r) so regexes and newlines are not stripped by JS string parsing.';

const SINGLE_PUZZLE_SOLVER_NAME_RE =
  /^(?:find(?:Smallest|Largest|Min|Max|Kth|Nth|Shortest|Longest|All|Missing|Unique)[A-Z]|solve[A-Z]\w*(?:Number|Array|Grid|Matrix|Graph|Tree|String|Subarray|Subsequence|Path|Game|Puzzle|Contest|Board|Sum|Product|Pair|Triple)|min(?:Operations|Steps|Moves|Cost|Swaps|Deletions|Insertions|Jumps|Coins|Cuts|Flips)|max(?:Subarray|Subsequence|Profit|PathSum|Score|Product|Length)|cyc(?:Pattern|lic)|count(?:Ways|Subarrays|Subsequences|Pairs|Triples|Permutations|Combinations|Inversions)|can(?:Partition|Reach|Jump|Split|Form)|is(?:Palindrome|Anagram|Isomorphic|Bipartite|ValidParentheses|HappyNumber|UglyNumber|Prime|Armstrong))/i;

const DOMAIN_PRIMITIVE_TOUCH_RE =
  /\b(?:from\s+['"]@natlang\/|askBatch|compressOutput|iterateOn|spawnInspector|readFile|writeFile|listFiles|sqlite3?|SELECT\s+|CREATE\s+TABLE|PRAGMA\s+|span_id|evidence_spans|doc_id|claim_id|clause_id|shellQuote|shellArgument|exitCode|stdout|stderr|cmake|pytest|cargo|crontab|tar\b|git\s+|dockerfile|nginx|haproxy|invoice|reconcil|policy|verdict|citation|batchRecords|parsePipeRecords|chunk)/i;

/**
 * Validate a living-domain TypeScript helper before writing or promoting it.
 * Catches both TypeScript syntax errors (e.g. raw newlines inside regex/string literals),
 * common JS-string double-unescaping bugs in regex literals (e.g. `/s+/` instead of `/\\s+/`),
 * and task-overfit single-puzzle algorithmic solvers touching zero domain primitives.
 */
export function validateDomainTypeScriptSource(
  relPath: string,
  content: string,
  options: { provenSourceGroups?: readonly string[] } = {},
): { ok: true; errors: [] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const hasMultiGroupProof = new Set((options.provenSourceGroups ?? []).filter(Boolean)).size >= 2;
  const touchesDomainPrimitives = DOMAIN_PRIMITIVE_TOUCH_RE.test(content);
  const fileStem = basename(relPath, extname(relPath));
  if (!hasMultiGroupProof && !touchesDomainPrimitives && SINGLE_PUZZLE_SOLVER_NAME_RE.test(fileStem)) {
    errors.push(
      `Helper file "${relPath}" looks like a single-puzzle algorithmic solver touching zero domain primitives (files, SQL, spans, commands, or NatLang primitives); write a reusable domain utility or prove transfer across >=2 distinct sourceGroups.`,
    );
  }
  // Detect raw ASCII control characters produced when JS string parsing eats `\b` (\x08), `\f` (\x0c), `\v` (\x0b), or `\0` (\x00).
  const ctrlMatch = /[\x00-\x08\x0b\x0c\x0e-\x1f]/.exec(content);
  if (ctrlMatch) {
    const codeHex = '0x' + ctrlMatch[0].charCodeAt(0).toString(16).padStart(2, '0');
    const lineNum = content.slice(0, ctrlMatch.index).split('\n').length;
    errors.push(
      `Raw ASCII control character (${codeHex}) in "${relPath}" (line ${lineNum}): likely an unescaped \\b, \\f, \\v, or \\0 inside a JS string literal.`,
    );
  }
  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const parseDiags = (sf as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];
  for (const d of parseDiags.slice(0, 5)) {
    const pos = typeof d.start === 'number' ? sf.getLineAndCharacterOfPosition(d.start) : undefined;
    const loc = pos ? ` (line ${pos.line + 1}, col ${pos.character + 1})` : '';
    errors.push(`TypeScript syntax error in "${relPath}"${loc}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
  }

  // Detect common stripped-backslash regex literals produced when JS string parsing eats `\s`, `\d`, `\w`,
  // and reject zero-parameter exported helpers that merely emit a hardcoded single-task program/test script.
  let hasSyntaxOrEscapeError = errors.length > 0;
  if (!hasSyntaxOrEscapeError) {
    const visit = (node: ts.Node) => {
      if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        const text = node.getText(sf);
        const strippedMatch =
          /^\/(?:s\+|d\+|w\+|\^d\{\d+(?:,\d*)?\}\$|\(\?<=[^)]+\)s\+)\/[gimsuvy]*$/.test(text) ||
          /\[\^?(?:a-z0-9|0-9a-z|a-z|A-Za-z0-9)?s\]/.test(text) ||
          /\[\^ws\]|\[\^sw\]/.test(text);
        if (strippedMatch) {
          const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          errors.push(
            `Suspicious stripped-backslash regex literal ${text} in "${relPath}" (line ${pos.line + 1}): expected escaped shorthand (\\s, \\d, \\w).`,
          );
          hasSyntaxOrEscapeError = true;
        }
      }
      if (
        ts.isFunctionDeclaration(node) &&
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
        node.body
      ) {
        const fnName = node.name?.getText(sf) || 'anonymous';
        const bodyText = node.body.getText(sf);
        if (node.parameters.length === 0) {
          const isHardcodedForeignProgram =
            (/(?:#include\s*<[\w./]+>[\s\S]*\bint\s+main\s*\()/.test(bodyText) ||
              /\bif\s+__name__\s*==\s*['"]__main__['"]/.test(bodyText) ||
              /\bTest\s*1\b[\s\S]{0,240}\bTest\s*2\b/.test(bodyText));
          if (isHardcodedForeignProgram) {
            errors.push(
              `Exported helper "${fnName}()" in "${relPath}" takes no parameters and returns a hardcoded single-task program or test fixture; write a parameterized, reusable helper instead.`,
            );
          }
        }
        const isPuzzleWinnerName =
          /^(?:determine|find|get|compute|check|solve)?(?:game)?winner$|^whoWins$|^solve(?:Problem|Task|Puzzle|Game|Case|Test)$/i.test(fnName);
        const hasContestantPair =
          /(['"`])(?:Akash|Chef|Chefina|Alice|Bob|First|Second|Player\s*1|Player\s*2)\1[\s\S]{0,80}(['"`])(?:Friend|Chef|Chefina|Alice|Bob|First|Second|Player\s*1|Player\s*2)\2/.test(
            bodyText,
          );
        const hasTernaryStringReturn =
          /\breturn\b[^;\n]*\?\s*['"`][A-Z][a-zA-Z0-9 _-]{1,24}['"`]\s*:\s*['"`][A-Z][a-zA-Z0-9 _-]{1,24}['"`]/.test(
            bodyText,
          );
        if (hasContestantPair || (isPuzzleWinnerName && hasTernaryStringReturn)) {
          errors.push(
            `Exported helper "${fnName}" in "${relPath}" hardcodes single-task puzzle/contest contestant labels; write a reusable domain utility parameterized over its outputs instead.`,
          );
        }
        if (!hasMultiGroupProof && !touchesDomainPrimitives && SINGLE_PUZZLE_SOLVER_NAME_RE.test(fnName)) {
          errors.push(
            `Exported helper "${fnName}" in "${relPath}" looks like a single-puzzle algorithmic solver touching zero domain primitives (files, SQL, spans, commands, or NatLang primitives); write a reusable domain utility or prove transfer across >=2 distinct sourceGroups.`,
          );
        }
      }
      if (
        ts.isVariableStatement(node) &&
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        for (const decl of node.declarationList.declarations) {
          const varName = ts.isIdentifier(decl.name) ? decl.name.text : '';
          if (varName && !hasMultiGroupProof && !touchesDomainPrimitives && SINGLE_PUZZLE_SOLVER_NAME_RE.test(varName)) {
            errors.push(
              `Exported helper "${varName}" in "${relPath}" looks like a single-puzzle algorithmic solver touching zero domain primitives (files, SQL, spans, commands, or NatLang primitives); write a reusable domain utility or prove transfer across >=2 distinct sourceGroups.`,
            );
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  if (errors.length > 0) {
    if (hasSyntaxOrEscapeError) errors.push(BACKSLASH_ESCAPE_HINT);
    return { ok: false, errors };
  }
  return { ok: true, errors: [] };
}

function createCandidateDomainFs(candidateDomainRoot: string, defaultDomain: string) {
  const safeResolve = (relPath: string): string => {
    const abs = resolve(candidateDomainRoot, relPath);
    const rel = relative(candidateDomainRoot, abs);
    if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) {
      throw new Error(`Architect path "${relPath}" escapes candidate domain root.`);
    }
    return abs;
  };

  const syncPackageInclude = (relPath: string): void => {
    const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const match = /^packages\/([^/]+)\/(.+)$/.exec(norm);
    if (!match) return;
    const [, pkgId, innerRel] = match;
    if (!innerRel || innerRel === 'natlang.json' || innerRel.startsWith('.')) return;
    if (!innerRel.endsWith('.nl') && !innerRel.endsWith('.ts') && innerRel !== 'SKILL.md') return;
    const manifestPath = join(candidateDomainRoot, 'packages', pkgId!, 'natlang.json');
    if (!existsSync(manifestPath)) return;
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { include?: string[] };
      const inc = Array.isArray(parsed.include) ? [...parsed.include] : [];
      if (!inc.includes(innerRel)) {
        inc.push(innerRel);
        parsed.include = inc;
        writeFileSync(manifestPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
      }
    } catch {
      // Leave malformed manifests for checkDomain() to report.
    }
  };

  const domainFs = {
    listFiles: () => listCandidateFiles(candidateDomainRoot),
    readFile: (relPath: string) => readFileSync(safeResolve(relPath), 'utf8'),
    writeFile: (relPath: string, content: string) => {
      if (typeof content !== 'string') {
        throw new TypeError(`domainFs.writeFile(path, content) requires a string (received ${typeof content}).`);
      }
      if (basename(relPath) === 'SKILL.md' && content.length > MAX_SKILL_CHARS) {
        throw new Error(
          `SKILL.md is ${content.length} chars (max ${MAX_SKILL_CHARS}); keep SKILL.md concise with universal rules and move topic-specific details into a crisp .ts helper, a sub-package, or kb.add(...) instead.`,
        );
      }
      if (relPath.endsWith('.ts') && !relPath.endsWith('.d.ts')) {
        const check = validateDomainTypeScriptSource(relPath, content);
        if (!check.ok) {
          throw new Error(check.errors.join(' '));
        }
      }
      const abs = safeResolve(relPath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, 'utf8');
      syncPackageInclude(relPath);
      return { ok: true, path: relPath };
    },
    scaffoldPackage: (spec: {
      id: string;
      description: string;
      tags: string[];
      files?: string[];
      provides?: string[];
      priority?: number;
      skill?: string;
    }) => {
      const id = String(spec?.id ?? '').trim();
      if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) {
        throw new Error(`Invalid package id "${id}"; use lowercase letters, digits, and hyphens (e.g. "sys-archives").`);
      }
      const tags = Array.isArray(spec.tags) ? spec.tags.map((t) => String(t).trim()).filter(Boolean) : [];
      const files = Array.isArray(spec.files) ? spec.files.map((f) => String(f).trim()).filter(Boolean) : [];
      if (!tags.length && !files.length) {
        throw new Error(`scaffoldPackage("${id}") requires at least one matching tag or filename so it mounts only on relevant tasks.`);
      }
      const pkgDir = safeResolve(join('packages', id));
      mkdirSync(pkgDir, { recursive: true });
      const skillText =
        typeof spec.skill === 'string' && spec.skill.trim()
          ? spec.skill.trim()
          : `# ${id}\n\n${spec.description.trim()}\n`;
      if (skillText.length > MAX_SKILL_CHARS) {
        throw new Error(`Package SKILL.md exceeds max ${MAX_SKILL_CHARS} chars.`);
      }
      const manifest = {
        schema: 'natlang.package/v2',
        name: `${defaultDomain.slice(0, 8)}-${id}`,
        version: '0.1.0',
        description: String(spec.description ?? id).trim(),
        include: ['SKILL.md'],
        domainPackage: {
          domain: defaultDomain,
          provides: Array.isArray(spec.provides) && spec.provides.length ? spec.provides.map(String) : [id],
          matches: {
            ...(files.length ? { files } : {}),
            ...(tags.length ? { tags } : {}),
          },
          skill: 'SKILL.md',
          priority: typeof spec.priority === 'number' && Number.isFinite(spec.priority) ? spec.priority : 10,
        },
      };
      writeFileSync(join(pkgDir, 'natlang.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      writeFileSync(join(pkgDir, 'SKILL.md'), `${skillText}\n`, 'utf8');
      return { ok: true, packageId: id, root: `packages/${id}` };
    },
    checkDomain: () => {
      const res = checkProject(candidateDomainRoot);
      const diagnostics: Array<{ severity: string; file?: string; message: string }> = [];
      const seenDiags = new Set<string>();
      const pushDiag = (diag: { severity: string; file?: string; message: string }) => {
        const key = `${diag.severity}\0${diag.file ?? ''}\0${diag.message}`;
        if (seenDiags.has(key)) return;
        seenDiags.add(key);
        diagnostics.push(diag);
      };
      for (const d of res.diagnostics) {
        pushDiag({
          severity: d.severity,
          file: d.file ? relative(candidateDomainRoot, d.file).split(sep).join('/') : undefined,
          message: d.message,
        });
      }
      const files = nodeSourceFiles(candidateDomainRoot);
      const kernelDir = join(candidateDomainRoot, 'kernel');
      if (existsSync(kernelDir)) {
        try {
          loadCallableFolder(kernelDir, files);
        } catch (err) {
          pushDiag({
            severity: 'error',
            file: 'kernel',
            message: `loadCallableFolder failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
      for (const pkg of discoverDomainPackages(candidateDomainRoot)) {
        const pkgRel = relative(candidateDomainRoot, pkg.root).split(sep).join('/');
        try {
          const pkgRes = checkProject(pkg.root);
          for (const d of pkgRes.diagnostics) {
            pushDiag({
              severity: d.severity,
              file: d.file ? relative(candidateDomainRoot, d.file).split(sep).join('/') : pkgRel,
              message: d.message,
            });
          }
        } catch (err) {
          pushDiag({
            severity: 'error',
            file: pkgRel,
            message: `checkProject failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
        try {
          loadCallableFolder(pkg.root, files);
        } catch (err) {
          pushDiag({
            severity: 'error',
            file: pkgRel,
            message: `loadCallableFolder failed: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
      for (const rel of listCandidateFiles(candidateDomainRoot)) {
        if (!rel.endsWith('.ts') || rel.endsWith('.d.ts')) continue;
        if (!rel.startsWith('packages/') && !rel.startsWith('kernel/')) continue;
        try {
          const check = validateDomainTypeScriptSource(rel, readFileSync(join(candidateDomainRoot, rel), 'utf8'));
          if (!check.ok) {
            for (const msg of check.errors) {
              pushDiag({ severity: 'error', file: rel, message: msg });
            }
          }
        } catch (err) {
          pushDiag({ severity: 'error', file: rel, message: err instanceof Error ? err.message : String(err) });
        }
      }
      return {
        ok: diagnostics.filter((d) => d.severity === 'error').length === 0,
        diagnostics,
      };
    },
  };

  return { safeResolve, domainFs };
}

/**
 * Create a real NatLang model-driven Architect that inspects a failed attempt and edits the isolated
 * `candidateDomainRoot` copy (playbooks, crisp `.ts` helpers, callable `.nl` folders, sub-packages,
 * or scoped KB lessons) with built-in `checkDomain()` verification before returning.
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
    previousRoundFeedback: string,
  ) => Promise<{
    actionKind: 'shared_package_edit' | 'refactor' | 'compile' | 'retire';
    decisionSummary: string;
  }>;

  return async ({
    task,
    env,
    candidateDomainRoot,
    bundle,
    initialRun,
    initialVerification,
    previousRoundFeedback,
    causalSummary,
    triggerReason,
    initialTurns,
    initialTokens,
  }) => {
    const traces: InvocationTrace[] = [];
    const capturedTurns: Record<string, unknown>[] = [];
    const { safeResolve, domainFs } = createCandidateDomainFs(candidateDomainRoot, task.domain);

    const rawWorkspace = env.asNatlangService();
    const workspace = {
      listFiles: (relDir?: string | { dir?: string; path?: string }) => rawWorkspace.listFiles(relDir),
      readFile: async (relPath: string) => {
        const text = String(await rawWorkspace.readFile(relPath));
        return text.length > 6000 ? `${text.slice(0, 6000)}\n... [truncated ${text.length - 6000} chars]` : text;
      },
      exists: rawWorkspace.exists
        ? (relPath: string) => rawWorkspace.exists!(relPath)
        : async (relPath: string) => {
            try {
              await rawWorkspace.readFile(relPath);
              return true;
            } catch {
              return false;
            }
          },
    };

    const kbTargetRoot = (pkg?: string): string => {
      if (!pkg) return candidateDomainRoot;
      const pkgDir = safeResolve(join('packages', pkg));
      if (!existsSync(pkgDir)) throw new Error(`Unknown package "${pkg}" in candidate domain.`);
      return pkgDir;
    };

    const candidateMemory = openUnifiedMemory(candidateDomainRoot);
    const kbTargetMemory = (pkg?: string) => candidateMemory.forSubRoot(kbTargetRoot(pkg));
    const normalizePkgArg = (arg?: string | { pkg?: string; package?: string }): string | undefined => {
      if (typeof arg === 'string') return arg.trim() || undefined;
      if (arg && typeof arg === 'object') {
        const raw = arg.pkg ?? arg.package;
        return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
      }
      return undefined;
    };
    const normalizeRemoveArgs = (
      recordIdOrReq: string | { recordId?: string; id?: string; pkg?: string; package?: string },
      pkg?: string,
    ): { recordId: string; pkg?: string } => {
      if (typeof recordIdOrReq === 'string') {
        const id = recordIdOrReq.trim();
        if (!id) throw new Error('kb.remove requires a non-empty recordId string.');
        return { recordId: id, pkg: normalizePkgArg(pkg) };
      }
      if (recordIdOrReq && typeof recordIdOrReq === 'object') {
        const rawId = recordIdOrReq.recordId ?? recordIdOrReq.id;
        const id = typeof rawId === 'string' ? rawId.trim() : '';
        if (!id) throw new Error('kb.remove({ recordId }) requires a non-empty string recordId.');
        return { recordId: id, pkg: normalizePkgArg(pkg) ?? normalizePkgArg(recordIdOrReq) };
      }
      throw new Error('kb.remove expects a recordId string or { recordId, pkg? } object.');
    };

    const kb = {
      list: (pkg?: string | { pkg?: string; package?: string }) => kbTargetMemory(normalizePkgArg(pkg)).listLessons(),
      remove: (
        recordIdOrReq: string | { recordId?: string; id?: string; pkg?: string; package?: string },
        pkg?: string,
      ) => {
        const norm = normalizeRemoveArgs(recordIdOrReq, pkg);
        return kbTargetMemory(norm.pkg).retireLesson(norm.recordId);
      },
      add: (req: {
        scope?: string;
        text?: string;
        lesson?: string;
        content?: string;
        kind?: 'success' | 'repair' | 'doc' | 'guidance';
        pkg?: string;
        package?: string;
        action?: 'ADD_NEW' | 'REPLACE' | 'MERGE';
        targetRecordId?: string;
      }) => {
        const pkgName = normalizePkgArg(req);
        const text = String(req.text ?? req.lesson ?? req.content ?? '').trim();
        if (text.length > MAX_KB_ENTRY_CHARS) {
          throw new Error(
            `KB entry is ${text.length} chars (max ${MAX_KB_ENTRY_CHARS}); keep each lesson concise (~250-550 chars) and dense with exact tool/topic keywords.`,
          );
        }
        const scopeRaw = req.scope ?? (pkgName ? `pkg:${pkgName}` : `domain:${task.domain}`);
        if (!isExperienceScope(scopeRaw)) {
          throw new Error(`Invalid KB scope "${scopeRaw}".`);
        }
        const memory = kbTargetMemory(pkgName);
        const res = memory.addLesson({
          action: req.action ?? 'ADD_NEW',
          ...(req.targetRecordId ? { targetRecordId: req.targetRecordId } : {}),
          scope: scopeRaw as ExperienceScope,
          kind: req.kind ?? 'repair',
          text,
          taskIds: [task.id],
          ...(task.sourceGroup ? { sourceGroups: [task.sourceGroup] } : {}),
        });
        // Immediately tell the Architect whether the newly added KB lesson will actually be retrieved
        // for this task under the live IDF-weighted broad-scope similarity gate (minSimilarity=0.14),
        // including any sub-packages newly scaffolded in candidateDomainRoot.
        const candidatePkgs = discoverDomainPackages(candidateDomainRoot);
        const candidateMatched = matchDomainPackages(candidatePkgs, {
          domain: task.domain,
          tags: task.tags,
          taskText: task.prompt,
        });
        const activePackages = [
          ...new Set([
            ...bundle.mountedNames,
            ...candidateMatched.map((m) => m.pkg.id),
            ...(pkgName ? [pkgName] : []),
          ]),
        ];
        const allEntries = memory.listLessons();
        const saved = allEntries.find((e) => e.recordId === res.recordId);
        const hits = saved
          ? retrieveFromProjectKbEntries(allEntries, {
              query: task.prompt.slice(0, 1200),
              domain: task.domain,
              activePackages,
              topK: 8,
            })
          : [];
        const rawHits = saved
          ? retrieveFromProjectKbEntries(allEntries, {
              query: task.prompt.slice(0, 1200),
              domain: task.domain,
              activePackages,
              topK: Math.max(8, allEntries.length),
              minSimilarity: 0,
            })
          : [];
        const matchedHit = hits.find((h) => h.recordId === res.recordId);
        const matchedRaw = rawHits.find((h) => h.recordId === res.recordId);
        const similarityToTask = matchedRaw?.similarity ?? 0;
        const willRetrieveOnTask = Boolean(matchedHit);
        return {
          ...res,
          similarityToTask,
          willRetrieveOnTask,
          ...(!willRetrieveOnTask
            ? {
                hint: `Similarity ${similarityToTask} is below the 0.14 retrieval gate for this task; call kb.add({ action: "REPLACE", targetRecordId: "${res.recordId}", scope: "${scopeRaw}", text: ... }) with exact tool/concept keywords from taskPrompt so the student actually receives this lesson on retry.`,
              }
            : {}),
        };
      },
    };

    const acquired = await acquireRuntime(config, {
      programRoot: candidateDomainRoot,
      phase: 'architect',
      services: { domainFs, kb, workspace },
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
      const executorActions = JSON.stringify((initialRun.actions ?? []).slice(0, 30), null, 2).slice(0, 2400);
      let out:
        | { actionKind: 'shared_package_edit' | 'refactor' | 'compile' | 'retire'; decisionSummary: string }
        | undefined;
      const maxSeconds = config.maxSeconds ?? (config.driver ? undefined : 180);
      const signal = maxSeconds ? AbortSignal.timeout(maxSeconds * 1000) : undefined;
      const priorsPath = join(candidateDomainRoot, '.natlang', 'adaptation-priors.json');
      let priorsBlock = '';
      if (existsSync(priorsPath)) {
        try {
          const priors = JSON.parse(readFileSync(priorsPath, 'utf8')) as {
            summary?: string;
            methods?: Record<string, { admitted?: number; total?: number; admissionRate?: number; liftPer1kTokens?: number }>;
            byTaskFamily?: Record<string, Record<string, { admitted?: number; total?: number; admissionRate?: number; liftPer1kTokens?: number }>>;
            causalKb?: { total?: number; helped?: number; hurt?: number; neutral?: number; meanDelta?: number };
          };
          const blocks: string[] = [];
          if (priors.summary) {
            blocks.push(`Empirical adaptation priors: ${priors.summary}`);
          } else if (priors.methods) {
            const parts = Object.entries(priors.methods).map(
              ([m, s]) => `${m}: ${s.admitted ?? 0}/${s.total ?? 0} admitted (${Math.round((s.admissionRate ?? 0) * 100)}%)`,
            );
            if (parts.length) blocks.push(`Empirical adaptation priors: ${parts.join(' | ')}`);
          }
          const famStats = task.taskFamily ? priors.byTaskFamily?.[task.taskFamily] : undefined;
          if (famStats && Object.keys(famStats).length > 0) {
            const fparts = Object.entries(famStats)
              .filter(([, s]) => (s.total ?? 0) > 0)
              .map(([m, s]) => `${m}: ${s.admitted ?? 0}/${s.total ?? 0} (${Math.round((s.admissionRate ?? 0) * 100)}%)`);
            if (fparts.length) {
              blocks.push(`Task-family (${task.taskFamily}) method ROI: ${fparts.join(' | ')}`);
            }
          }
          if (priors.causalKb && ((priors.causalKb.helped ?? 0) + (priors.causalKb.hurt ?? 0)) > 0) {
            blocks.push(
              `Paired counterfactual KB telemetry: helped=${priors.causalKb.helped ?? 0}, hurt=${priors.causalKb.hurt ?? 0}, meanDelta=${Number(priors.causalKb.meanDelta ?? 0).toFixed(3)}`,
            );
          }
          priorsBlock = blocks.join('\n');
        } catch { /* ignore malformed priors */ }
      }
      const expensivePassBlock =
        triggerReason === 'expensive_pass'
          ? `EXPENSIVE PASS REFACTORING: The student PASSED this task, but spent ${initialTurns ?? initialRun.turns ?? 0} turns / ${initialTokens ?? initialRun.tokens ?? 0} tokens. Extract the recurring deterministic mechanics (parsing, batching, validation, command/SQL builders) into a crisp TypeScript helper (\`packages/<pkg>/<name>.ts\`) or callable \`.nl\` workflow plus a 1-sentence scoped KB pointer so future runs solve this class of task in 1-3 turns with much lower token cost. Return actionKind "refactor" or "compile".`
          : '';
      const appliedKbBlock = initialRun.appliedKbIds?.length
        ? `KB records injected during ${triggerReason === 'expensive_pass' ? 'expensive passing' : 'failed'} attempt: ${initialRun.appliedKbIds.join(', ')} (inspect with kb.list() and REPLACE/MERGE if incomplete or misleading)`
        : '';
      const enrichedFeedback = [expensivePassBlock, previousRoundFeedback ?? '', causalSummary ?? '', appliedKbBlock, priorsBlock].filter(Boolean).join('\n');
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
              enrichedFeedback,
            ),
          signal ? { signal } : undefined,
        );
      } catch (err) {
        // Architect quiesced or failed: surface burned tokens and failure reason while discarding candidate edits.
        const failedStats = summarizeTraces(traces);
        const failureReason = err instanceof Error ? err.message : String(err);
        return {
          actionKind: 'shared_package_edit',
          architectModelId: acquired.modelId,
          usedStrongerModel: config.isStrongerModel,
          ...(failedStats.rootCallId ? { callId: failedStats.rootCallId } : {}),
          ...(config.callStoreDir ? { callStoreDir: resolve(config.callStoreDir) } : {}),
          architectTokens: failedStats.tokens,
          failed: true,
          failureReason,
        };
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

/**
 * Create a real NatLang model-driven Consolidator ("sleep/refactor" Architect) that refactors
 * accumulated flat KB entries into modular sub-packages, crisp `.ts` helpers, and callable `.nl`
 * folders inside an isolated `candidateDomainRoot`, retiring redundant raw KB notes.
 */
export function createNatlangDomainConsolidator(
  config: ModelRunnerConfig & { isStrongerModel?: boolean } = {},
): DomainConsolidatorFn {
  const consolidateCandidate = defineNatlang(CONSOLIDATOR_NL_SOURCE, { name: 'evolveDomainConsolidator' }) as (
    domain: string,
    candidateFiles: string[],
    kbSummary: string,
    weakCapabilities: string,
  ) => Promise<{
    refactored: boolean;
    summary: string;
    retiredRecordIds: string[];
    createdFiles: string[];
  }>;

  return async ({ domain, candidateDomainRoot, kbEntries, weakCapabilities }) => {
    const traces: InvocationTrace[] = [];
    const capturedTurns: Record<string, unknown>[] = [];
    const { safeResolve, domainFs } = createCandidateDomainFs(candidateDomainRoot, domain);

    const kbTargetRoot = (pkg?: string): string => {
      if (!pkg) return candidateDomainRoot;
      const pkgDir = safeResolve(join('packages', pkg));
      if (!existsSync(pkgDir)) throw new Error(`Unknown package "${pkg}" in candidate domain.`);
      return pkgDir;
    };

    const candidateMemory = openUnifiedMemory(candidateDomainRoot);
    const kbTargetMemory = (pkg?: string) => candidateMemory.forSubRoot(kbTargetRoot(pkg));
    const normalizePkgArg = (arg?: string | { pkg?: string; package?: string }): string | undefined => {
      if (typeof arg === 'string') return arg.trim() || undefined;
      if (arg && typeof arg === 'object') {
        const raw = arg.pkg ?? arg.package;
        return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
      }
      return undefined;
    };
    const normalizeRemoveArgs = (
      recordIdOrReq: string | { recordId?: string; id?: string; pkg?: string; package?: string },
      pkg?: string,
    ): { recordId: string; pkg?: string } => {
      if (typeof recordIdOrReq === 'string') {
        const id = recordIdOrReq.trim();
        if (!id) throw new Error('kb.remove requires a non-empty recordId string.');
        return { recordId: id, pkg: normalizePkgArg(pkg) };
      }
      if (recordIdOrReq && typeof recordIdOrReq === 'object') {
        const rawId = recordIdOrReq.recordId ?? recordIdOrReq.id;
        const id = typeof rawId === 'string' ? rawId.trim() : '';
        if (!id) throw new Error('kb.remove({ recordId }) requires a non-empty string recordId.');
        return { recordId: id, pkg: normalizePkgArg(pkg) ?? normalizePkgArg(recordIdOrReq) };
      }
      throw new Error('kb.remove expects a recordId string or { recordId, pkg? } object.');
    };

    const kb = {
      list: (pkg?: string | { pkg?: string; package?: string }) => kbTargetMemory(normalizePkgArg(pkg)).listLessons(),
      remove: (
        recordIdOrReq: string | { recordId?: string; id?: string; pkg?: string; package?: string },
        pkg?: string,
      ) => {
        const norm = normalizeRemoveArgs(recordIdOrReq, pkg);
        return kbTargetMemory(norm.pkg).retireLesson(norm.recordId);
      },
      add: (req: {
        scope?: string;
        text?: string;
        lesson?: string;
        content?: string;
        kind?: 'success' | 'repair' | 'doc' | 'guidance';
        pkg?: string;
        package?: string;
        action?: 'ADD_NEW' | 'REPLACE' | 'MERGE';
        targetRecordId?: string;
      }) => {
        const pkgName = normalizePkgArg(req);
        const text = String(req.text ?? req.lesson ?? req.content ?? '').trim();
        if (text.length > MAX_KB_ENTRY_CHARS) {
          throw new Error(`KB entry is ${text.length} chars (max ${MAX_KB_ENTRY_CHARS}).`);
        }
        const scopeRaw = req.scope ?? (pkgName ? `pkg:${pkgName}` : `domain:${domain}`);
        if (!isExperienceScope(scopeRaw)) throw new Error(`Invalid KB scope "${scopeRaw}".`);
        return kbTargetMemory(pkgName).addLesson({
          action: req.action ?? 'ADD_NEW',
          ...(req.targetRecordId ? { targetRecordId: req.targetRecordId } : {}),
          scope: scopeRaw as ExperienceScope,
          kind: req.kind ?? 'guidance',
          text,
        });
      },
    };

    const acquired = await acquireRuntime(config, {
      programRoot: candidateDomainRoot,
      phase: 'architect',
      services: { domainFs, kb },
      trace: (tr) => {
        traces.push(tr);
      },
      capturedTurns,
    });

    try {
      const files = listCandidateFiles(candidateDomainRoot);
      const kbSummary = kbEntries
        .map((e) => `- [${e.recordId}] (${e.scope} | tasks=${e.taskIds.join(',') || 'none'}): ${e.text}`)
        .join('\n')
        .slice(0, 12_000);
      const weakSummary = JSON.stringify(weakCapabilities.slice(0, 12), null, 2).slice(0, 2000);
      const maxSeconds = config.maxSeconds ?? (config.driver ? undefined : 180);
      const signal = maxSeconds ? AbortSignal.timeout(maxSeconds * 1000) : undefined;
      const out = await acquired.runtime.run(
        () => consolidateCandidate(domain, files, kbSummary, weakSummary),
        signal ? { signal } : undefined,
      );
      const stats = summarizeTraces(traces);
      return {
        refactored: Boolean(out?.refactored),
        summary: out?.summary ?? 'Consolidation pass completed',
        retiredRecordIds: Array.isArray(out?.retiredRecordIds) ? out.retiredRecordIds.map(String) : [],
        createdFiles: Array.isArray(out?.createdFiles) ? out.createdFiles.map(String) : [],
        architectModelId: acquired.modelId,
        tokens: stats.tokens,
        ...(stats.rootCallId ? { callId: stats.rootCallId } : {}),
      };
    } catch (err) {
      const failedStats = summarizeTraces(traces);
      const failureReason = err instanceof Error ? err.message : String(err);
      return {
        refactored: false,
        summary: `Consolidator failed: ${failureReason.slice(0, 240)}`,
        retiredRecordIds: [],
        createdFiles: [],
        architectModelId: acquired.modelId,
        tokens: failedStats.tokens,
        ...(failedStats.rootCallId ? { callId: failedStats.rootCallId } : {}),
        failed: true,
        failureReason,
      };
    } finally {
      await acquired.close();
    }
  };
}
