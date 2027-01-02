/**
 * `natlang evolve`: inspect, route, preflight, consolidate, and run living domain-expert NatLang codebases.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { output, usageError } from './args.js';
import { checkProject, nodeProjectFiles } from '../compiler/node-project.js';
import { checkDomainAndPackages } from '../compiler/project.js';
import {
  candidatesTieOnRank,
  checkLessonGraduationHygiene,
  checkSkillGraduationPolicy,
  collectDomainPackageExportSets,
  consolidateDomainWorkspace,
  createNatlangDomainArchitect,
  createNatlangDomainConsolidator,
  createNatlangDomainExecutor,
  FourChannelExporter,
  HorizonSettlementLedger,
  computeHorizonStratifiedDrGrpo,
  detectSettledFailureClusters,
  loadExclusionIds,
  preflightDomainTask,
  resolveSpecCriticEnabled,
  resolveTaskEligibility,
  runArchitecturalConsolidation,
  runFailureClusterEvolution,
  runLivingEvolutionStep,
  salvageRejectedArchitectRuns,
  selectBestCandidateWithCritic,
  type ClusterEvolutionReport,
  type DomainTaskSpec,
  type EvolutionSelectionStrategy,
  type FailureClusterItem,
  type QuickSanityCheckContext,
} from '../evolution/index.js';
import { natlangRuntime } from '../configured-runtime.js';
import { namedModelEnvironment } from '../model/config.js';
import {
  DEFAULT_MAX_UNUSED_PER_SCOPE,
  openProjectKb,
  retrieveFromProjectKbEntries,
  syncProjectKbEmbeddings,
  type ProjectKbEntry,
} from '../memory/project-kb.js';
import {
  validatePromotedDomainPackages,
  validatePromotedDomainTypeScript,
} from '../evolution/promotion-hygiene.js';
import { isStrayScratchFilename } from '../evolution/domain-copy.js';
import {
  mergeArenaLattices,
  type ArenaLatticeMergeReport,
} from '../memory/lattice-sidecar-client.js';
import { openUnifiedMemory } from '../memory/unified-store.js';
import {
  discoverDomainPackages,
  matchDomainPackages,
  mountDomainPackages,
} from '../package/domain-packages.js';

export const EVOLVE_HELP = `Living domain-expert evolution commands:
  natlang evolve inspect [DOMAIN_DIR] [--json]
  natlang evolve route [DOMAIN_DIR] [--workspace DIR] [--domain NAME] [--tag TAG] [--text PROMPT] [--json]
  natlang evolve preflight [DOMAIN_DIR] --tasks FILE.json [--sandbox git|docker] [--image IMG] [--exclusions FILE] [--json]
  natlang evolve consolidate [DOMAIN_DIR] [--min-uses N] [--min-lift X] [--max-unused-per-scope N] [--prune|--no-prune] [--exclusions FILE] [--out DIR] [--json]
  natlang evolve promote SOURCE_DOMAIN_DIR [--into] TARGET_DOMAIN_DIR [--max-unused-per-scope N] [--exclusions FILE] [--json]
  natlang evolve settle --ledger FILE.jsonl [--policy-version N] [--max-lag N] [--min-cluster-samples N] [--out DIR] [--exclusions FILE] [--json]
  natlang evolve soft-tune [DOMAIN_DIR] [--package PKG] [--run-dir DIR ...] [--checkpoint CKPT.pt] [--work DIR] [--lora-rank N] [--prox-lambda F] [--rl-mode grpo|rft] [--steps N] [--dry-run] [--json]
  natlang evolve run [DOMAIN_DIR] --tasks FILE.json [--profile NAME] [--provider ID] [--model ID] [--max-turns N] [--concurrency N] [--architect|--no-architect] [--in-place|--staging-dir DIR] [--causal-note-probe-rate F] [--require-unseen-family-gain|--no-require-unseen-family-gain] [--architect-profile NAME] [--strategy pareto|greedy] [--spec-critic] [--best-of-n N] [--sandbox git|docker] [--image IMG] [--exclusions FILE] [--call-store DIR] [--out DIR] [--json]`;

function listRelativeFiles(rootDir: string, maxFiles = 500): string[] {
  const root = resolve(rootDir);
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    if (out.length >= maxFiles) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= maxFiles) return;
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(relative(root, full).split(sep).join('/'));
    }
  };
  walk(root);
  return out;
}

function takeFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx < 0) return undefined;
  const val = args[idx + 1];
  if (!val || val.startsWith('--')) throw usageError(`${flag} requires a value`);
  args.splice(idx, 2);
  return val;
}

function takeMultiFlag(args: string[], flag: string): string[] {
  const values: string[] = [];
  let idx = args.indexOf(flag);
  while (idx >= 0) {
    const val = args[idx + 1];
    if (!val || val.startsWith('--')) throw usageError(`${flag} requires a value`);
    values.push(val);
    args.splice(idx, 2);
    idx = args.indexOf(flag);
  }
  return values;
}

function takeBool(args: string[], flag: string): boolean {
  const idx = args.indexOf(flag);
  if (idx < 0) return false;
  args.splice(idx, 1);
  return true;
}

function assertNoUnknownFlags(args: string[], sub: string): void {
  const unknown = args.find((arg) => arg.startsWith('-'));
  if (!unknown) return;
  const hint = unknown === '--executor-profile' ? '; use --profile for the executor profile' : '';
  throw usageError(`unknown flag "${unknown}" for natlang evolve ${sub}${hint}`);
}

function resolveExclusions(domainRoot: string, explicitPath?: string): Set<string> {
  const out = new Set<string>();
  const defaultPath = join(domainRoot, '.natlang', 'exclusions.json');
  for (const id of loadExclusionIds(defaultPath)) out.add(id);
  if (explicitPath) {
    for (const id of loadExclusionIds(explicitPath)) out.add(id);
  }
  return out;
}

/** Sync one or more project/package KB roots to the live Differentiable Lattice KB sidecar (`POST /v1/kb/write`). */
async function syncProjectKbRootsToLattice(
  roots: readonly string[],
): Promise<{ syncedRoots: number; writtenEntries: number; skipped: boolean; reason?: string }> {
  let syncedRoots = 0;
  let writtenEntries = 0;
  let lastReason: string | undefined;
  const seen = new Set<string>();
  for (const rawRoot of roots) {
    const absRoot = resolve(rawRoot);
    if (seen.has(absRoot)) continue;
    seen.add(absRoot);
    const kbFile = join(absRoot, '.natlang', 'kb', 'store.json');
    if (!existsSync(kbFile)) continue;
    const store = openProjectKb(absRoot);
    if (store.entries().length === 0) continue;
    const res = await store.syncToLattice({ persist: true });
    if (res.skipped) {
      lastReason = res.reason;
      continue;
    }
    syncedRoots += 1;
    writtenEntries += res.written;
  }
  return {
    syncedRoots,
    writtenEntries,
    skipped: syncedRoots === 0,
    ...(syncedRoots === 0 && lastReason ? { reason: lastReason } : {}),
  };
}

/** Resolve effective `natlang evolve run` concurrency (in-place per-task architect mode clamps to 1 to prevent domain mutation races; two-phase wave mode keeps full concurrency for the read-only initial wave). */
export function resolveEvolveRunConcurrency(options: {
  requested: number;
  useArchitect: boolean;
  waveMode?: boolean;
  warn?: (message: string) => void;
}): number {
  const req = Math.max(1, Math.floor(options.requested));
  if (options.useArchitect && !options.waveMode && req > 1) {
    options.warn?.(
      `[natlang evolve run] --concurrency ${req} is unsupported when architect is enabled; clamping concurrency to 1 to prevent concurrent domain mutations.`,
    );
    return 1;
  }
  return req;
}

/** Run `items` through `worker` with a bounded concurrency pool while preserving deterministic input order. */
export async function runConcurrentTasks<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!items.length) return [];
  const poolSize = Math.max(1, Math.min(Math.floor(concurrency), items.length));
  if (poolSize === 1) {
    const out: R[] = [];
    for (let i = 0; i < items.length; i++) {
      out.push(await worker(items[i]!, i));
    }
    return out;
  }
  const out = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: poolSize }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      out[idx] = await worker(items[idx]!, idx);
    }
  });
  await Promise.all(runners);
  return out;
}

/** Resolve whether `natlang evolve run` enables the self-architect (default ON whenever any task is trainable; `--no-architect` opts out). */
export function shouldEnableEvolveArchitect(options: {
  tasks: readonly DomainTaskSpec[];
  excludedIds?: ReadonlySet<string> | readonly string[];
  enableArchitect?: boolean;
  disableArchitect?: boolean;
  architectProfile?: string;
  architectProvider?: string;
  architectModel?: string;
}): boolean {
  if (options.disableArchitect) return false;
  const hasTrainableTask = options.tasks.some((t) => resolveTaskEligibility(t, options.excludedIds).canLearn);
  return Boolean(
    options.enableArchitect ||
    options.architectProfile ||
    options.architectProvider ||
    options.architectModel ||
    hasTrainableTask,
  );
}

export async function evolveCommand(argv: string[]): Promise<number> {
  const args = [...argv];
  const sub = args.shift();
  if (!sub || sub === '--help' || sub === '-h' || sub === 'help') {
    output(EVOLVE_HELP, false);
    return 0;
  }

  const asJson = takeBool(args, '--json');

  if (sub === 'inspect') {
    assertNoUnknownFlags(args, sub);
    const domainRoot = resolve(args[0] ?? '.');
    const memory = openUnifiedMemory(domainRoot);
    const packages = discoverDomainPackages(domainRoot);
    const graph = memory.loadCapabilityGraph();
    const weak = memory.rankWeakCapabilities(graph);
    const compiled = memory.inspectCompiledArtifacts();
    const report = {
      domainRoot,
      packageCount: packages.length,
      packages: packages.map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        domain: p.meta.domain ?? null,
        provides: p.meta.provides ?? [],
        conflicts: p.meta.conflicts ?? [],
        hasSkill: Boolean(p.skillText),
        nlFiles: p.nlFiles.length,
        tsFiles: p.tsFiles.length,
        kbEntries: p.kbEntries.length,
        compiledDecisions: p.compiledInventory.decisions.length,
        compiledCrisp: p.compiledInventory.crispFastPaths.length,
      })),
      compiled: {
        decisions: compiled.decisions.length,
        crispFastPaths: compiled.crispFastPaths.length,
        kbEntries: compiled.kb.entryCount,
      },
      capabilityCount: Object.keys(graph.capabilities).length,
      weakCapabilities: weak.slice(0, 10),
    };
    if (asJson) {
      output(JSON.stringify(report, null, 2), false);
      return 0;
    }
    const lines = [
      `Living Domain Workspace: ${domainRoot}`,
      `Packages (${packages.length}): ${packages.map((p) => p.id).join(', ') || '(none)'}`,
      `Domain Compiled Artifacts: ${compiled.decisions.length} decisions, ${compiled.crispFastPaths.length} crisp fast paths, ${compiled.kb.entryCount} KB entries`,
      `Capabilities tracked: ${Object.keys(graph.capabilities).length}`,
    ];
    if (weak.length) {
      lines.push('', 'Top capabilities to strengthen next:');
      for (const item of weak.slice(0, 5)) {
        lines.push(
          `  - ${item.id}: pass=${(item.passRate * 100).toFixed(0)}% (${item.attempts} invoked), frontier=${(item.frontierAssistRate * 100).toFixed(0)}%, crit=${item.criticalFailures}, priority=${item.practicePriority}`,
        );
      }
    }
    output(lines.join('\n'), false);
    return 0;
  }

  if (sub === 'route') {
    const workspace = takeFlag(args, '--workspace');
    const domain = takeFlag(args, '--domain');
    const text = takeFlag(args, '--text');
    const tags = takeMultiFlag(args, '--tag');
    assertNoUnknownFlags(args, sub);
    const domainRoot = resolve(args[0] ?? '.');
    const packages = discoverDomainPackages(domainRoot);
    const files = workspace ? listRelativeFiles(workspace) : [];
    const matched = matchDomainPackages(packages, { domain, files, tags, taskText: text });
    const graph = openUnifiedMemory(domainRoot).loadCapabilityGraph();
    const bundle = mountDomainPackages(
      domainRoot,
      matched.map((m) => m.pkg.id),
      { domain, capabilityGraph: graph },
    );
    const payload = {
      domainRoot,
      matched: matched.map((m) => ({ id: m.pkg.id, score: m.score, reasons: m.reasons })),
      mountedNames: bundle.mountedNames,
      providedCapabilities: bundle.providedCapabilities,
      kbEntryCount: bundle.kbEntries.length,
      skillChars: bundle.combinedSkillText.length,
      conflicts: bundle.conflicts,
      warnings: bundle.warnings,
    };
    if (asJson) {
      output(JSON.stringify(payload, null, 2), false);
      return 0;
    }
    const lines = [
      `Mounted (${bundle.mountedNames.length}): ${bundle.mountedNames.join(', ') || '(none)'}`,
      `Capabilities: ${bundle.providedCapabilities.join(', ') || '(none)'}`,
      `KB entries: ${bundle.kbEntries.length}, SKILL chars: ${bundle.combinedSkillText.length}`,
    ];
    for (const m of matched) lines.push(`  - ${m.pkg.id} (score=${m.score.toFixed(2)}): ${m.reasons.join(', ')}`);
    for (const w of bundle.warnings) lines.push(`  ! ${w}`);
    output(lines.join('\n'), false);
    return 0;
  }

  if (sub === 'preflight') {
    const tasksPath = takeFlag(args, '--tasks');
    if (!tasksPath) throw usageError('natlang evolve preflight requires --tasks FILE.json');
    const sandbox = takeFlag(args, '--sandbox') as 'git' | 'docker' | undefined;
    const image = takeFlag(args, '--image');
    const exclusionsPath = takeFlag(args, '--exclusions');
    assertNoUnknownFlags(args, sub);
    const domainRoot = resolve(args[0] ?? '.');
    const excludedIds = resolveExclusions(domainRoot, exclusionsPath);
    const rawTasks = JSON.parse(readFileSync(resolve(tasksPath), 'utf8')) as DomainTaskSpec[];
    if (!Array.isArray(rawTasks)) throw usageError('--tasks JSON must be an array of task specs');

    const results = [];
    for (const rawTask of rawTasks) {
      const task: DomainTaskSpec = {
        ...rawTask,
        sourceDir: resolve(rawTask.sourceDir),
        ...(sandbox ? { sandbox } : {}),
        ...(image ? { dockerImage: image } : {}),
      };
      results.push(await preflightDomainTask(task, { excludedIds }));
    }

    const resetFailures = results.filter((r) => !r.resetVerified).length;
    const criticalFailures = results.filter((r) => r.criticalFailure).length;
    const summary = {
      mode: 'preflight',
      domainRoot,
      total: results.length,
      baselinePassed: results.filter((r) => r.baselinePassed).length,
      resetVerified: results.filter((r) => r.resetVerified).length,
      resetFailures,
      criticalFailures,
      results,
    };
    const exitCode = resetFailures > 0 || criticalFailures > 0 ? 1 : 0;
    if (asJson) {
      output(JSON.stringify(summary, null, 2), false);
      return exitCode;
    }
    output(
      `Preflight ${summary.total} tasks: ${summary.resetVerified}/${summary.total} deterministic resets, ` +
        `${summary.baselinePassed} already passing baseline, ${criticalFailures} critical failures (no training records written)`,
      false,
    );
    return exitCode;
  }

  if (sub === 'consolidate') {
    const minUsesStr = takeFlag(args, '--min-uses');
    const minLiftStr = takeFlag(args, '--min-lift');
    const maxUnusedStr = takeFlag(args, '--max-unused-per-scope');
    const exclusionsPath = takeFlag(args, '--exclusions');
    const outDir = takeFlag(args, '--out');
    takeBool(args, '--prune');
    const noPrune = takeBool(args, '--no-prune');
    const prune = !noPrune;
    const useArchitect = takeBool(args, '--architect');
    const architectProfile = takeFlag(args, '--architect-profile');
    const architectProvider = takeFlag(args, '--architect-provider');
    const architectModel = takeFlag(args, '--architect-model');
    const maxSecondsStr = takeFlag(args, '--max-seconds');
    assertNoUnknownFlags(args, sub);
    const domainRoot = resolve(args[0] ?? '.');
    const maxUnusedPerScope = maxUnusedStr !== undefined ? Math.max(1, Math.floor(Number(maxUnusedStr))) : DEFAULT_MAX_UNUSED_PER_SCOPE;
    const excludedIds = resolveExclusions(domainRoot, exclusionsPath);
    const exporter = outDir ? new FourChannelExporter({ outDir, excludedIds }) : undefined;

    if (useArchitect || architectProfile || architectProvider || architectModel) {
      const consolidator = createNatlangDomainConsolidator({
        ...(architectProfile ? { profile: architectProfile } : {}),
        ...(architectProvider ? { provider: architectProvider } : {}),
        ...(architectModel ? { model: architectModel } : {}),
        ...(maxSecondsStr ? { maxSeconds: Number(maxSecondsStr) } : {}),
        isStrongerModel: true,
      });
      const report = await runArchitecturalConsolidation({
        domainRoot,
        consolidator,
        exporter,
      });
      const kbRoots = [domainRoot, ...discoverDomainPackages(domainRoot).map((p) => p.root)];
      const embeddings = await syncProjectKbEmbeddings(kbRoots);
      const latticeSync = await syncProjectKbRootsToLattice(kbRoots);
      const enrichedReport = { ...report, embeddings, latticeSync };
      if (asJson) {
        output(JSON.stringify(enrichedReport, null, 2), false);
        return report.admitted ? 0 : 1;
      }
      output(
        `Architectural consolidation (${report.admitted ? 'ADMITTED' : `SKIPPED: ${report.reason}`}): ` +
          `${report.packageCountBefore} -> ${report.packageCountAfter} packages, ` +
          `${report.changedFiles.length} files changed, ${report.retiredRecordIds.length} KB notes graduated.\n${report.summary}`,
        false,
      );
      return report.admitted ? 0 : 1;
    }

    const report = consolidateDomainWorkspace(domainRoot, {
      ...(minUsesStr ? { minUses: Number(minUsesStr) } : {}),
      ...(minLiftStr ? { minLift: Number(minLiftStr) } : {}),
      maxUnusedPerScope,
      prune,
      exporter,
    });
    const kbRoots = [domainRoot, ...discoverDomainPackages(domainRoot).map((p) => p.root)];
    const embeddings = await syncProjectKbEmbeddings(kbRoots);
    const latticeSync = await syncProjectKbRootsToLattice(kbRoots);
    const fullReport = { ...report, embeddings, latticeSync };
    if (asJson) {
      output(JSON.stringify(fullReport, null, 2), false);
      return 0;
    }
    const lines = [
      `Consolidated ${report.domainRoot} (${report.packageCount} packages)`,
      `Graduated: ${report.graduated.map((g) => `${g.target}(${g.count})`).join(', ') || 'none'}`,
      `Pruned: ${report.pruned.map((p) => `${p.target}(${p.removedCount})`).join(', ') || 'none'}`,
      ...(embeddings.embedded > 0 ? [`Embeddings synced: ${embeddings.embedded} entries (${embeddings.model ?? 'default'})`] : []),
    ];
    output(lines.join('\n'), false);
    return 0;
  }

  if (sub === 'run') {
    const tasksPath = takeFlag(args, '--tasks');
    if (!tasksPath) throw usageError('natlang evolve run requires --tasks FILE.json');
    const sandbox = takeFlag(args, '--sandbox') as 'git' | 'docker' | undefined;
    const image = takeFlag(args, '--image');
    const profile = takeFlag(args, '--profile');
    const provider = takeFlag(args, '--provider');
    const model = takeFlag(args, '--model');
    const architectProfile = takeFlag(args, '--architect-profile');
    const architectProvider = takeFlag(args, '--architect-provider');
    const architectModel = takeFlag(args, '--architect-model') ?? process.env.NATLANG_ARCHITECT_MODEL?.trim() ?? undefined;
    const architectServer = takeFlag(args, '--architect-server') ?? process.env.NATLANG_ARCHITECT_SERVER?.trim() ?? undefined;
    const architectApiKey = takeFlag(args, '--architect-api-key') ?? process.env.NATLANG_ARCHITECT_API_KEY?.trim() ?? undefined;
    const refProfile = takeFlag(args, '--reference-executor-profile');
    const refProvider = takeFlag(args, '--reference-executor-provider');
    const refModel = takeFlag(args, '--reference-executor-model');
    const refServer = takeFlag(args, '--reference-executor-server');
    const refApiKey = takeFlag(args, '--reference-executor-api-key');
    const disableReferenceExecutor = takeBool(args, '--no-reference-executor');
    const enableArchitect = takeBool(args, '--architect');
    const disableArchitect = takeBool(args, '--no-architect');
    const exclusionsPath = takeFlag(args, '--exclusions');
    const callStoreDir = takeFlag(args, '--call-store');
    const maxTurnsStr = takeFlag(args, '--max-turns');
    const maxSecondsStr = takeFlag(args, '--max-seconds');
    const architectRoundsStr = takeFlag(args, '--architect-rounds');
    const strategyRaw = takeFlag(args, '--strategy');
    if (strategyRaw !== undefined && strategyRaw !== 'greedy' && strategyRaw !== 'pareto') {
      throw usageError(`--strategy must be "greedy" or "pareto" (received "${strategyRaw}")`);
    }
    const strategy: EvolutionSelectionStrategy = (strategyRaw as EvolutionSelectionStrategy | undefined) ?? 'pareto';
    const consolidateEveryStr = takeFlag(args, '--consolidate-every');
    const rlCapture = takeBool(args, '--rl-capture');
    const executorTempStr = takeFlag(args, '--executor-temperature');
    const executorTopPStr = takeFlag(args, '--executor-top-p');
    const architectTempStr = takeFlag(args, '--architect-temperature');
    const expensivePassTurnsStr = takeFlag(args, '--expensive-pass-turns');
    const expensivePassTokensStr = takeFlag(args, '--expensive-pass-tokens');
    const weightsPath = takeFlag(args, '--weights');
    const compileSiteUrl = takeFlag(args, '--compile-site-url');
    const decisionHead = takeFlag(args, '--decision-head');
    const specCriticFlag = takeBool(args, '--spec-critic');
    const bestOfNStr = takeFlag(args, '--best-of-n');
    const concurrencyStr = takeFlag(args, '--concurrency');
    const inPlace = takeBool(args, '--in-place');
    const stagingDirFlag = takeFlag(args, '--staging-dir');
    const causalNoteProbeRateStr = takeFlag(args, '--causal-note-probe-rate');
    const requireUnseenGainFlag = takeBool(args, '--require-unseen-family-gain');
    const disableUnseenGainFlag = takeBool(args, '--no-require-unseen-family-gain');
    const enableClusterEvolveFlag = takeBool(args, '--cluster-evolve');
    const disableClusterEvolveFlag = takeBool(args, '--no-cluster-evolve');
    const enableWaveEvolveFlag = takeBool(args, '--wave-evolve');
    const disableWaveEvolveFlag = takeBool(args, '--no-wave-evolve');
    const outDir = takeFlag(args, '--out');
    assertNoUnknownFlags(args, sub);
    const sourceDomainRoot = resolve(args[0] ?? '.');
    const causalNoteProbeRate =
      causalNoteProbeRateStr !== undefined ? Number(causalNoteProbeRateStr) : 0.1;
    if (!Number.isFinite(causalNoteProbeRate) || causalNoteProbeRate < 0 || causalNoteProbeRate > 1) {
      throw usageError(`--causal-note-probe-rate must be in [0, 1] (received "${causalNoteProbeRateStr}")`);
    }
    const requireUnseenFamilyGain = disableUnseenGainFlag ? false : requireUnseenGainFlag;
    const useClusterEvolve = disableClusterEvolveFlag ? false : (enableClusterEvolveFlag || true);
    const requestedWaveEvolve = disableWaveEvolveFlag ? false : enableWaveEvolveFlag;
    const excludedIds = resolveExclusions(sourceDomainRoot, exclusionsPath);
    const specCritic = resolveSpecCriticEnabled(specCriticFlag ? true : undefined);
    const bestOfN = bestOfNStr !== undefined ? Number(bestOfNStr) : 1;
    if (!Number.isInteger(bestOfN) || bestOfN < 1) {
      throw usageError(`--best-of-n must be a positive integer (received "${bestOfNStr}")`);
    }
    const requestedConcurrency = concurrencyStr !== undefined ? Number(concurrencyStr) : 1;
    if (!Number.isInteger(requestedConcurrency) || requestedConcurrency < 1) {
      throw usageError(`--concurrency must be a positive integer (received "${concurrencyStr}")`);
    }
    const maxTurns = maxTurnsStr !== undefined ? Number(maxTurnsStr) : 50;
    if (!Number.isInteger(maxTurns) || maxTurns < 1) {
      throw usageError(`--max-turns must be a positive integer (received "${maxTurnsStr}")`);
    }

    const rawTasks = JSON.parse(readFileSync(resolve(tasksPath), 'utf8')) as DomainTaskSpec[];
    if (!Array.isArray(rawTasks)) throw usageError('--tasks JSON must be an array of task specs');
    const exporter = outDir ? new FourChannelExporter({ outDir, excludedIds }) : undefined;

    const useArchitectEarly = shouldEnableEvolveArchitect({
      tasks: rawTasks,
      excludedIds,
      enableArchitect,
      disableArchitect,
      architectProfile,
      architectProvider,
      architectModel,
    });
    // Isolate self-improvement edits into a separate staging checkout by default so live git
    // checkouts are never mutated directly; promote vetted edits via `natlang evolve promote`.
    const isolatedWorkspace = Boolean(useArchitectEarly && !inPlace);
    let domainRoot = sourceDomainRoot;
    if (isolatedWorkspace) {
      domainRoot = stagingDirFlag
        ? resolve(stagingDirFlag)
        : outDir
          ? join(resolve(outDir), 'isolated-domain')
          : mkdtempSync(join(tmpdir(), 'natlang-evolve-isolated-'));
      mkdirSync(domainRoot, { recursive: true });
      cpSync(sourceDomainRoot, domainRoot, { recursive: true });
    }
    const causalNoteDatasetPath = outDir
      ? join(resolve(outDir), 'causal_note_outcomes.jsonl')
      : join(domainRoot, '.natlang', 'kb', 'causal_note_outcomes.jsonl');

    const maxSeconds = maxSecondsStr ? Number(maxSecondsStr) : undefined;
    const architectRounds = architectRoundsStr ? Math.max(1, Math.min(4, Number(architectRoundsStr))) : 2;
    const expensivePassMinTurns = expensivePassTurnsStr !== undefined ? Math.max(0, Math.floor(Number(expensivePassTurnsStr))) : undefined;
    const expensivePassMinTokens = expensivePassTokensStr !== undefined ? Math.max(0, Math.floor(Number(expensivePassTokensStr))) : undefined;
    const consolidateEvery = consolidateEveryStr ? Math.max(0, Math.floor(Number(consolidateEveryStr))) : 6;
    const executorTemp = executorTempStr ? Number(executorTempStr) : undefined;
    const executorTopP = executorTopPStr ? Number(executorTopPStr) : undefined;
    if (executorTopP !== undefined && (!Number.isFinite(executorTopP) || executorTopP <= 0 || executorTopP > 1)) {
      throw usageError(`--executor-top-p must be in (0, 1] (received "${executorTopPStr}")`);
    }
    const architectTemp = architectTempStr
      ? Number(architectTempStr)
      : (rlCapture && typeof executorTemp === 'number' && Number.isFinite(executorTemp) ? executorTemp : undefined);
    const localAdaptOpts = {
      ...(weightsPath ? { weightsPath } : {}),
      ...(compileSiteUrl ? { compileSiteUrl } : {}),
      ...(decisionHead ? { decisionHead } : {}),
    };
    const executor = createNatlangDomainExecutor({
      ...(profile ? { profile } : {}),
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(callStoreDir ? { callStoreDir } : {}),
      maxTurns,
      ...(maxSeconds ? { maxSeconds } : {}),
      ...(rlCapture ? { rlCapture: true } : {}),
      ...(typeof executorTemp === 'number' && Number.isFinite(executorTemp) ? { temperature: executorTemp } : {}),
      ...(typeof executorTopP === 'number' && Number.isFinite(executorTopP) ? { topP: executorTopP } : {}),
      ...(specCritic ? { specCritic: true } : {}),
      ...localAdaptOpts,
    });
    const diverseExecutor =
      bestOfN > 1
        ? createNatlangDomainExecutor({
            ...(profile ? { profile } : {}),
            ...(provider ? { provider } : {}),
            ...(model ? { model } : {}),
            ...(callStoreDir ? { callStoreDir } : {}),
            maxTurns,
            ...(maxSeconds ? { maxSeconds } : {}),
            ...(rlCapture ? { rlCapture: true } : {}),
            temperature:
              typeof executorTemp === 'number' && Number.isFinite(executorTemp)
                ? Math.max(executorTemp, 0.3)
                : 0.3,
            ...(typeof executorTopP === 'number' && Number.isFinite(executorTopP) ? { topP: executorTopP } : {}),
            ...(specCritic ? { specCritic: true } : {}),
            ...localAdaptOpts,
          })
        : undefined;
    const selectBestCandidate =
      bestOfN > 1
        ? async (
            candidates: Parameters<typeof selectBestCandidateWithCritic>[0],
          ) => {
            const needsModelCall = candidates.some((c) => !c.verdict) || candidatesTieOnRank(candidates);
            if (!needsModelCall) {
              return selectBestCandidateWithCritic(candidates);
            }
            const hasExplicitSelector = Boolean(profile || provider || model);
            const envOverride: Record<string, string | undefined> = hasExplicitSelector
              ? { ...namedModelEnvironment(process.env) }
              : { ...process.env };
            const criticRt = await natlangRuntime({
              profile,
              provider,
              model,
              environment: envOverride,
              programRoot: domainRoot,
              compiled: false,
              runtime: { calls: false },
            });
            try {
              await criticRt.prepare();
              return await selectBestCandidateWithCritic(candidates, {
                driver: criticRt.driver,
              });
            } finally {
              await criticRt.close();
            }
          }
        : undefined;

    const useArchitect = shouldEnableEvolveArchitect({
      tasks: rawTasks,
      excludedIds,
      enableArchitect,
      disableArchitect,
      architectProfile,
      architectProvider,
      architectModel,
    });
    const hasDedicatedArchitect = Boolean(
      architectProfile || architectProvider || architectModel || architectServer,
    );
    const architect = useArchitect
      ? createNatlangDomainArchitect({
          ...(architectProfile ? { profile: architectProfile } : !hasDedicatedArchitect && profile ? { profile } : {}),
          ...(architectProvider ? { provider: architectProvider } : !hasDedicatedArchitect && provider ? { provider } : {}),
          ...(architectModel ? { model: architectModel } : !hasDedicatedArchitect && model ? { model } : {}),
          ...(architectServer ? { server: architectServer } : {}),
          ...(architectApiKey !== undefined ? { apiKey: architectApiKey } : {}),
          ...(callStoreDir ? { callStoreDir } : {}),
          ...(maxSeconds ? { maxSeconds } : {}),
          ...(rlCapture ? { rlCapture: true } : {}),
          ...(typeof architectTemp === 'number' && Number.isFinite(architectTemp) ? { temperature: architectTemp } : {}),
          isStrongerModel: hasDedicatedArchitect,
        })
      : undefined;

    const sanityTasks = rawTasks
      .filter((t) => t.split === 'sanity')
      .map((t) => ({
        ...t,
        sourceDir: resolve(t.sourceDir),
        ...(sandbox ? { sandbox } : {}),
        ...(image ? { dockerImage: image } : {}),
      }));

    const retryExecutor = createNatlangDomainExecutor({
      ...(profile ? { profile } : {}),
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(callStoreDir ? { callStoreDir } : {}),
      maxTurns,
      ...(maxSeconds ? { maxSeconds } : {}),
      ...(rlCapture ? { rlCapture: true } : {}),
      // Mild non-zero temperature on retry prevents deterministic 4x identical syntax-error loops.
      temperature: typeof executorTemp === 'number' && Number.isFinite(executorTemp) ? Math.max(executorTemp, 0.35) : 0.35,
      ...(specCritic ? { specCritic: true } : {}),
      ...localAdaptOpts,
    });

    const hasExplicitReference = Boolean(refProfile || refProvider || refModel || refServer);
    const referenceExecutor =
      !disableReferenceExecutor && (hasExplicitReference || hasDedicatedArchitect)
        ? createNatlangDomainExecutor({
            ...(refProfile ? { profile: refProfile } : !hasExplicitReference && architectProfile ? { profile: architectProfile } : {}),
            ...(refProvider ? { provider: refProvider } : !hasExplicitReference && architectProvider ? { provider: architectProvider } : {}),
            ...(refModel ? { model: refModel } : !hasExplicitReference && architectModel ? { model: architectModel } : {}),
            ...(refServer ? { server: refServer } : !hasExplicitReference && architectServer ? { server: architectServer } : {}),
            ...(refApiKey !== undefined ? { apiKey: refApiKey } : !hasExplicitReference && architectApiKey !== undefined ? { apiKey: architectApiKey } : {}),
            ...(callStoreDir ? { callStoreDir } : {}),
            maxTurns,
            ...(maxSeconds ? { maxSeconds } : {}),
            temperature: 0.2,
          })
        : undefined;

    const sanityExecutor = createNatlangDomainExecutor({
      ...(profile ? { profile } : {}),
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      maxTurns: Math.min(maxTurns, 50),
      maxSeconds: Math.min(maxSeconds ?? 180, 180),
      // Sanity regression gating must be deterministic (greedy T=0) so stochastic RL exploration
      // temperature on the training executor does not falsely veto valid playbook evolutions.
      temperature: 0,
      ...localAdaptOpts,
    });

    // Smart, affected-only sanity gating:
    //  - Pure KB-only edits only re-check sanity tasks whose prompt actually retrieves a newly added KB entry
    //    (0 ms instant admission when no sanity task matches, zero pointless Docker reruns).
    //  - Shared SKILL.md / .nl edits check only sanity tasks whose mounted packages overlap the changed files
    //    (baseline measured lazily per task, fail-fast on previously passing tasks, capped at 5 tasks).
    const availableDomainPkgs = discoverDomainPackages(domainRoot);
    const sanityPackagesById = new Map<string, string[]>();
    for (const st of sanityTasks) {
      const matched = matchDomainPackages(availableDomainPkgs, {
        domain: st.domain,
        files: listRelativeFiles(st.sourceDir, 100),
        tags: st.tags,
        taskText: st.prompt,
      });
      sanityPackagesById.set(st.id, [...new Set([...matched.map((m) => m.pkg.id), ...(st.packages ?? [])])]);
    }
    const measuredSanityBaseline = new Map<string, boolean>();
    const pendingSanityPassingSets: Set<string>[] = [];
    const commitPendingSanityBaseline = (admitted: boolean): void => {
      if (admitted && pendingSanityPassingSets.length > 0) {
        const firstSet = pendingSanityPassingSets[0]!;
        for (const id of firstSet) {
          if (pendingSanityPassingSets.every((s) => s.has(id))) {
            measuredSanityBaseline.set(id, true);
          }
        }
      }
      pendingSanityPassingSets.length = 0;
    };
    const MAX_SHARED_SANITY_TASKS = 2;

    const passedTrainAnchors: DomainTaskSpec[] = [];
    const MAX_TRAIN_ANCHORS = 4;

    const selectAffectedSanityTasks = (ctx?: QuickSanityCheckContext): DomainTaskSpec[] => {
      const pool = sanityTasks.length ? sanityTasks : passedTrainAnchors;
      if (!pool.length) return [];
      if (!ctx || !ctx.changedFiles.length) return pool.slice(0, MAX_SHARED_SANITY_TASKS);
      const kbOnly = ctx.changedFiles.every((f) => f === '.natlang/kb/store.json' || f.endsWith('/.natlang/kb/store.json'));
      if (kbOnly) {
        if (!ctx.newlyAddedKbRecords.length) return [];
        const matched: DomainTaskSpec[] = [];
        for (const st of pool) {
          const activePackages = sanityPackagesById.get(st.id) ?? [];
          const hits = retrieveFromProjectKbEntries(ctx.newlyAddedKbRecords, {
            query: st.prompt.slice(0, 1200),
            domain: st.domain,
            activePackages,
            topK: 1,
          });
          if (hits.length > 0) matched.push(st);
        }
        return matched.slice(0, MAX_SHARED_SANITY_TASKS);
      }
      const touchesKernel = ctx.changedFiles.some((f) => f.startsWith('kernel/') || f === 'SKILL.md' || f === 'natlang.json');
      if (touchesKernel) return pool.slice(0, MAX_SHARED_SANITY_TASKS);
      const touchedPkgs = new Set<string>();
      for (const f of ctx.changedFiles) {
        const m = /^packages\/([^/]+)\//.exec(f);
        if (m?.[1]) touchedPkgs.add(m[1]);
      }
      if (!touchedPkgs.size) return pool.slice(0, MAX_SHARED_SANITY_TASKS);
      return pool
        .filter((st) => (sanityPackagesById.get(st.id) ?? []).some((p) => touchedPkgs.has(p)))
        .slice(0, MAX_SHARED_SANITY_TASKS);
    };

    const quickSanityCheck = async (candidateDomainRoot: string, ctx?: QuickSanityCheckContext) => {
      // Always verify candidate domain structure/manifests remain loadable, even when a batch
      // has zero explicit sanity-split tasks (so working shared package edits are never deadlocked).
      try {
        discoverDomainPackages(candidateDomainRoot);
        const kbOnly =
          Boolean(ctx?.changedFiles.length) &&
          ctx!.changedFiles.every((f) => f === '.natlang/kb/store.json' || f.endsWith('/.natlang/kb/store.json'));
        if (!kbOnly) {
          const domainCheck = checkDomainAndPackages(candidateDomainRoot, {
            files: nodeProjectFiles,
            write: false,
            checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
          });
          const domainErrs = domainCheck.diagnostics.filter((d) => d.severity === 'error');
          if (domainErrs.length > 0) {
            return {
              ok: false,
              criticalFailure: false,
              reason: `candidate domain package validation failed: ${domainErrs[0]!.file}: ${domainErrs[0]!.message}`,
            };
          }
        }
      } catch (err) {
        return {
          ok: false,
          criticalFailure: false,
          reason: `candidate domain package discovery failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
      const targetSanity = selectAffectedSanityTasks(ctx);
      if (!targetSanity.length) return { ok: true };

      const unmeasured = targetSanity.filter((st) => !measuredSanityBaseline.has(st.id));
      if (unmeasured.length > 0) {
        await Promise.all(
          unmeasured.map(async (st) => {
            const baseRes = await runLivingEvolutionStep({
              domainRoot,
              task: st,
              executor: sanityExecutor,
              excludedIds,
              persistCapabilityGraph: false,
              causalNoteProbeRate: 0,
            });
            measuredSanityBaseline.set(st.id, Boolean(baseRes.finalPassed && !baseRes.criticalFailure));
          }),
        );
      }

      const newlyPassing: string[] = [];
      const orderedSanity = [
        ...targetSanity.filter((st) => measuredSanityBaseline.get(st.id) === true),
        ...targetSanity.filter((st) => measuredSanityBaseline.get(st.id) !== true),
      ];
      const sanityOutcomes = await Promise.all(
        orderedSanity.map(async (st) => ({
          st,
          res: await runLivingEvolutionStep({
            domainRoot: candidateDomainRoot,
            task: st,
            executor: sanityExecutor,
            excludedIds,
            persistCapabilityGraph: false,
            causalNoteProbeRate: 0,
          }),
        })),
      );
      for (const { st, res } of sanityOutcomes) {
        if (res.criticalFailure) {
          return {
            ok: false,
            criticalFailure: true,
            reason: `sanity task "${st.id}" triggered critical failure (${res.verifierSummary})`,
          };
        }
        if (measuredSanityBaseline.get(st.id) === true && !res.finalPassed) {
          return {
            ok: false,
            criticalFailure: false,
            reason: `sanity regression on previously passing task "${st.id}" (${res.verifierSummary})`,
          };
        }
        if (res.finalPassed) newlyPassing.push(st.id);
      }
      // Defer baseline promotion until Pareto actually admits & publishes this candidate to live `domainRoot`.
      pendingSanityPassingSets.push(new Set(newlyPassing));
      return { ok: true };
    };

    const consolidator =
      useArchitect && consolidateEvery > 0
        ? createNatlangDomainConsolidator({
            ...(architectProfile ? { profile: architectProfile } : !hasDedicatedArchitect && profile ? { profile } : {}),
            ...(architectProvider ? { provider: architectProvider } : !hasDedicatedArchitect && provider ? { provider } : {}),
            ...(architectModel ? { model: architectModel } : !hasDedicatedArchitect && model ? { model } : {}),
            ...(callStoreDir ? { callStoreDir } : {}),
            ...(maxSeconds ? { maxSeconds: Math.max(maxSeconds, 120) } : {}),
            ...(rlCapture ? { rlCapture: true } : {}),
            ...(typeof architectTemp === 'number' && Number.isFinite(architectTemp) ? { temperature: architectTemp } : {}),
            isStrongerModel: hasDedicatedArchitect,
          })
        : undefined;

    // Two-phase parallel wave evolution: when architect + cluster evolution are enabled with
    // `--concurrency > 1` (or explicit `--wave-evolve`), run Phase 1 initial attempts in full
    // read-only parallel at `--concurrency`, then evolve failure clusters in Phase 2 (5-15x faster!).
    const useWaveEvolve = Boolean(
      useArchitect && useClusterEvolve && !disableWaveEvolveFlag && (requestedWaveEvolve || requestedConcurrency > 1),
    );
    const effectiveConcurrency = resolveEvolveRunConcurrency({
      requested: requestedConcurrency,
      useArchitect,
      waveMode: useWaveEvolve,
      warn: (msg) => console.error(msg),
    });

    const results: Awaited<ReturnType<typeof runLivingEvolutionStep>>[] = [];
    let admissionsSinceConsolidation = 0;
    const consolidations = [];
    if (useWaveEvolve || (!useArchitect && effectiveConcurrency > 1)) {
      const concurrentResults = await runConcurrentTasks(rawTasks, effectiveConcurrency, async (rawTask) => {
        const task: DomainTaskSpec = {
          ...rawTask,
          sourceDir: resolve(rawTask.sourceDir),
          ...(sandbox ? { sandbox } : {}),
          ...(image ? { dockerImage: image } : {}),
        };
        return await runLivingEvolutionStep({
          domainRoot,
          task,
          executor,
          retryExecutor,
          ...(maxSeconds ? { maxSeconds } : {}),
          ...(bestOfN > 1 ? { bestOfN, diverseExecutor, selectBestCandidate: selectBestCandidate as never } : {}),
          ...(referenceExecutor ? { referenceExecutor } : {}),
          architect: undefined,
          maxArchitectRounds: architectRounds,
          ...(expensivePassMinTurns !== undefined ? { expensivePassMinTurns } : {}),
          ...(expensivePassMinTokens !== undefined ? { expensivePassMinTokens } : {}),
          strategy,
          quickSanityCheck,
          excludedIds,
          exporter,
          causalNoteProbeRate: useArchitect ? causalNoteProbeRate : 0,
          causalNoteDatasetPath,
          isolatedWorkspace,
          sourceDomainRoot,
          persistCapabilityGraph: false,
        });
      });
      results.push(...concurrentResults);
      for (let i = 0; i < concurrentResults.length; i++) {
        const step = concurrentResults[i]!;
        const rawTask = rawTasks[i];
        if (
          rawTask &&
          !sanityTasks.length &&
          step.initialPassed &&
          !step.criticalFailure &&
          passedTrainAnchors.length < MAX_TRAIN_ANCHORS
        ) {
          passedTrainAnchors.push({
            ...rawTask,
            sourceDir: resolve(rawTask.sourceDir),
            ...(sandbox ? { sandbox } : {}),
            ...(image ? { dockerImage: image } : {}),
          });
          measuredSanityBaseline.set(rawTask.id, true);
          sanityPackagesById.set(rawTask.id, step.mountedPackages);
        }
      }
    } else {
      for (const rawTask of rawTasks) {
        const task: DomainTaskSpec = {
          ...rawTask,
          sourceDir: resolve(rawTask.sourceDir),
          ...(sandbox ? { sandbox } : {}),
          ...(image ? { dockerImage: image } : {}),
        };
        pendingSanityPassingSets.length = 0;
        const step = await runLivingEvolutionStep({
          domainRoot,
          task,
          executor,
          retryExecutor,
          ...(maxSeconds ? { maxSeconds } : {}),
          ...(bestOfN > 1 ? { bestOfN, diverseExecutor, selectBestCandidate: selectBestCandidate as never } : {}),
          ...(referenceExecutor ? { referenceExecutor } : {}),
          architect,
          maxArchitectRounds: architectRounds,
          ...(expensivePassMinTurns !== undefined ? { expensivePassMinTurns } : {}),
          ...(expensivePassMinTokens !== undefined ? { expensivePassMinTokens } : {}),
          strategy,
          quickSanityCheck,
          excludedIds,
          exporter,
          causalNoteProbeRate,
          causalNoteDatasetPath,
          unseenFamilyTasks: sanityTasks.filter(
            (st) =>
              st.id !== task.id &&
              (!task.sourceGroup || !st.sourceGroup || st.sourceGroup !== task.sourceGroup) &&
              (!task.taskFamily || !st.taskFamily || st.taskFamily === task.taskFamily),
          ),
          requireUnseenFamilyGain,
          isolatedWorkspace,
          sourceDomainRoot,
        });
        commitPendingSanityBaseline(step.architectAdmitted);
        results.push(step);
        if (
          !sanityTasks.length &&
          step.initialPassed &&
          !step.criticalFailure &&
          passedTrainAnchors.length < MAX_TRAIN_ANCHORS
        ) {
          passedTrainAnchors.push(task);
          measuredSanityBaseline.set(task.id, true);
          sanityPackagesById.set(task.id, step.mountedPackages);
        }
        const archConsolidateEvery = Math.max(2, Math.floor(consolidateEvery / 2));
        if (step.architectAdmitted) {
          admissionsSinceConsolidation++;
          if (consolidator && consolidateEvery > 0 && admissionsSinceConsolidation >= archConsolidateEvery) {
            admissionsSinceConsolidation = 0;
            pendingSanityPassingSets.length = 0;
            const consReport = await runArchitecturalConsolidation({
              domainRoot,
              domain: task.domain,
              consolidator,
              quickSanityCheck,
              exporter,
            });
            commitPendingSanityBaseline(consReport.admitted);
            consolidations.push(consReport);
          }
        }
        if (consolidateEvery > 0 && results.length % consolidateEvery === 0) {
          consolidateDomainWorkspace(domainRoot, {
            minUses: 2,
            minLift: 0.15,
            maxUnusedPerScope: DEFAULT_MAX_UNUSED_PER_SCOPE,
            prune: true,
            maxLiftToPrune: -0.2,
            exporter,
            domain: task.domain,
          });
        }
      }
    }
    const clusterEvolutions: ClusterEvolutionReport[] = [];
    if (results.length > 0 && useArchitect) {
      // Multi-task failure-cluster evolution: synthesize ONE general .nl procedure across sibling
      // failures in the same (domain, taskFamily) cluster instead of only batch-size-1 retries.
      if (useClusterEvolve && architect) {
        const failedByFamily = new Map<string, Array<{ resultIndex: number; item: FailureClusterItem }>>();
        for (let i = 0; i < results.length; i++) {
          const r = results[i]!;
          const rawTask = rawTasks[i];
          if (!rawTask || r.finalPassed || r.criticalFailure) continue;
          const fullTask: DomainTaskSpec = {
            ...rawTask,
            sourceDir: resolve(rawTask.sourceDir),
            ...(sandbox ? { sandbox } : {}),
            ...(image ? { dockerImage: image } : {}),
          };
          if (!resolveTaskEligibility(fullTask, excludedIds).canLearn) continue;
          const key = `${fullTask.domain}::${fullTask.taskFamily ?? 'general'}`;
          const list = failedByFamily.get(key) ?? [];
          list.push({
            resultIndex: i,
            item: {
              task: fullTask,
              initialPassed: r.finalPassed,
              initialScore: r.finalScore,
              verifierSummary: r.verifierSummary,
              ...(r.traceSummary ? { traceSummary: r.traceSummary } : {}),
              ...(r.initialAttemptId ? { initialAttemptId: r.initialAttemptId } : {}),
            },
          });
          failedByFamily.set(key, list);
        }
        const maxClustersPerFamily = useWaveEvolve ? 3 : 1;
        for (const entries of failedByFamily.values()) {
          if (entries.length < 2 && !useWaveEvolve) continue;
          // Spread failures across distinct sourceGroups so each cluster covers diverse root causes.
          const ordered = [...entries].sort((a, b) =>
            String(a.item.task.sourceGroup ?? a.item.task.id).localeCompare(
              String(b.item.task.sourceGroup ?? b.item.task.id),
            ),
          );
          const clustersToRun: Array<typeof entries> = [];
          for (let start = 0; start < ordered.length && clustersToRun.length < maxClustersPerFamily; start += 4) {
            const slice = ordered.slice(start, start + 4);
            if (slice.length >= 2 || (useWaveEvolve && clustersToRun.length === 0)) {
              clustersToRun.push(slice);
            }
          }
          for (const clusterSlice of clustersToRun) {
            pendingSanityPassingSets.length = 0;
            const clusterReport = await runFailureClusterEvolution({
              domainRoot,
              cluster: clusterSlice.map((e) => e.item),
              executor: retryExecutor,
              architect,
              quickSanityCheck,
              excludedIds,
              exporter,
            });
            commitPendingSanityBaseline(clusterReport.admitted);
            clusterEvolutions.push(clusterReport);
            if (clusterReport.admitted) {
              admissionsSinceConsolidation++;
              for (const entry of clusterSlice) {
                const updated = clusterReport.repairedResults?.[entry.item.task.id];
                const target = results[entry.resultIndex];
                if (updated && target) {
                  target.architectIntervened = true;
                  target.architectAdmitted = true;
                  if (updated.passed || updated.score > target.finalScore) {
                    target.finalPassed = updated.passed;
                    target.finalScore = updated.score;
                    target.verifierSummary = updated.verifierSummary;
                  }
                }
              }
            }
          }
        }
      }
      if (consolidator && admissionsSinceConsolidation > 0) {
        admissionsSinceConsolidation = 0;
        pendingSanityPassingSets.length = 0;
        const consReport = await runArchitecturalConsolidation({
          domainRoot,
          domain: results[0]?.domain ?? 'unknown',
          consolidator,
          quickSanityCheck,
          exporter,
        });
        commitPendingSanityBaseline(consReport.admitted);
        consolidations.push(consReport);
      }
      consolidateDomainWorkspace(domainRoot, {
        minUses: 2,
        minLift: 0.15,
        maxUnusedPerScope: DEFAULT_MAX_UNUSED_PER_SCOPE,
        prune: true,
        maxLiftToPrune: -0.2,
        exporter,
        domain: results[0]?.domain,
      });
    }
    if (results.length > 0) {
      const kbRoots = [domainRoot, ...discoverDomainPackages(domainRoot).map((p) => p.root)];
      await syncProjectKbRootsToLattice(kbRoots);
    }

    const criticalFailures = results.filter((r) => r.criticalFailure).length;
    const summary = {
      domainRoot,
      sourceDomainRoot,
      isolatedWorkspace,
      causalNoteProbeRate,
      causalNoteDatasetPath,
      strategy,
      total: results.length,
      passed: results.filter((r) => r.finalPassed).length,
      criticalFailures,
      exported: exporter?.counts ?? null,
      ...(clusterEvolutions.length ? { clusterEvolutions } : {}),
      ...(consolidations.length ? { consolidations } : {}),
      results,
    };
    const exitCode = criticalFailures > 0 ? 1 : 0;
    if (asJson) {
      output(JSON.stringify(summary, null, 2), false);
      return exitCode;
    }
    output(
      `Evaluated ${summary.total} tasks: ${summary.passed}/${summary.total} passed (${criticalFailures} critical failures)`,
      false,
    );
    return exitCode;
  }

  if (sub === 'salvage') {
    const tasksPaths = takeMultiFlag(args, '--tasks');
    const logPaths = takeMultiFlag(args, '--architect-log');
    if (!tasksPaths.length || !logPaths.length) {
      throw usageError('natlang evolve salvage requires --tasks FILE.json and --architect-log architect_trajectories.jsonl');
    }
    const sandbox = takeFlag(args, '--sandbox') as 'git' | 'docker' | undefined;
    const image = takeFlag(args, '--image');
    const refProfile = takeFlag(args, '--reference-profile');
    const refProvider = takeFlag(args, '--reference-provider') ?? 'openai-codex';
    const refModel = takeFlag(args, '--reference-model') ?? 'gpt-5.6-terra';
    const exclusionsPath = takeFlag(args, '--exclusions');
    const callStoreDir = takeFlag(args, '--call-store');
    const maxTurnsStr = takeFlag(args, '--max-turns');
    const maxSecondsStr = takeFlag(args, '--max-seconds');
    const maxTasksStr = takeFlag(args, '--max-tasks');
    const rlCapture = takeBool(args, '--rl-capture');
    const outDir = takeFlag(args, '--out');
    assertNoUnknownFlags(args, sub);
    const domainRoot = resolve(args[0] ?? '.');
    const excludedIds = resolveExclusions(domainRoot, exclusionsPath);
    const exporter = outDir ? new FourChannelExporter({ outDir, excludedIds }) : undefined;

    const allTasks: DomainTaskSpec[] = [];
    for (const tp of tasksPaths) {
      const parsed = JSON.parse(readFileSync(resolve(tp), 'utf8')) as DomainTaskSpec[];
      if (!Array.isArray(parsed)) throw usageError(`--tasks ${tp} must be a JSON array`);
      for (const rawTask of parsed) {
        allTasks.push({
          ...rawTask,
          sourceDir: resolve(rawTask.sourceDir),
          ...(sandbox ? { sandbox } : {}),
          ...(image ? { dockerImage: image } : {}),
        });
      }
    }

    const referenceExecutor = createNatlangDomainExecutor({
      ...(refProfile ? { profile: refProfile } : { provider: refProvider, model: refModel }),
      ...(callStoreDir ? { callStoreDir } : {}),
      ...(maxSecondsStr ? { maxSeconds: Number(maxSecondsStr) } : { maxSeconds: 120 }),
      ...(rlCapture ? { rlCapture: true } : {}),
      temperature: 0.2,
    });

    const report = await salvageRejectedArchitectRuns({
      domainRoot,
      tasks: allTasks,
      architectLogPaths: logPaths.map((p) => resolve(p)),
      referenceExecutor,
      excludedIds,
      exporter,
      ...(maxTasksStr ? { maxTasks: Number(maxTasksStr) } : {}),
    });

    if (asJson) {
      output(JSON.stringify(report, null, 2), false);
      return 0;
    }
    output(
      `Salvage complete: ${report.salvaged}/${report.candidatesConsidered} rejected Architect codebases verified & promoted ` +
        `(reconstructed=${report.reconstructed}, checkDomainOk=${report.domainCheckPassed}, failedVerif=${report.failedVerification})`,
      false,
    );
    return 0;
  }

  if (sub === 'promote') {
    const intoFlag = takeFlag(args, '--into') ?? takeFlag(args, '--dir');
    const exclusionsFile = takeFlag(args, '--exclusions');
    const maxUnusedStr = takeFlag(args, '--max-unused-per-scope');
    const maxUnusedPerScope = maxUnusedStr !== undefined ? Math.max(1, Math.floor(Number(maxUnusedStr))) : DEFAULT_MAX_UNUSED_PER_SCOPE;
    const extraArenaDirs: string[] = [];
    while (true) {
      const extra = takeFlag(args, '--extra-arena');
      if (!extra) break;
      extraArenaDirs.push(resolve(extra));
    }
    const positionals = args.filter((a) => !a.startsWith('-'));
    const sourceArg = positionals[0];
    const targetArg = intoFlag ?? positionals[1];
    if (!sourceArg || !targetArg) {
      throw usageError('natlang evolve promote SOURCE_DOMAIN_DIR [--into] TARGET_DOMAIN_DIR [--exclusions FILE] [--json]');
    }
    const sourceRoot = resolve(sourceArg);
    const targetRoot = resolve(targetArg);
    if (!existsSync(sourceRoot) || !existsSync(targetRoot)) {
      throw usageError(`Both source (${sourceRoot}) and target (${targetRoot}) domain directories must exist.`);
    }
    const excludedIds = resolveExclusions(targetRoot, exclusionsFile);
    const srcMemory = openUnifiedMemory(sourceRoot, { jitStore: false });
    const dstMemory = openUnifiedMemory(targetRoot);
    const collectAllKbById = (): Map<string, ProjectKbEntry> => {
      const map = new Map<string, ProjectKbEntry>();
      const addAll = (entries: readonly ProjectKbEntry[]) => {
        for (const e of entries) {
          const prev = map.get(e.recordId);
          if (!prev || e.uses > prev.uses) map.set(e.recordId, e);
        }
      };
      addAll(srcMemory.listLessons());
      addAll(dstMemory.listLessons());
      for (const pkg of discoverDomainPackages(sourceRoot)) {
        if (existsSync(join(pkg.root, '.natlang', 'kb', 'store.json'))) {
          addAll(srcMemory.forSubRoot(pkg.root).listLessons());
        }
      }
      for (const pkg of discoverDomainPackages(targetRoot)) {
        if (existsSync(join(pkg.root, '.natlang', 'kb', 'store.json'))) {
          addAll(dstMemory.forSubRoot(pkg.root).listLessons());
        }
      }
      return map;
    };
    const kbRecordsById = collectAllKbById();
    const allKbEntriesForProof = [...kbRecordsById.values()];

    // Allowed living-codebase files only (blocks leaked task files like task_file/demo.py or root diary SKILL.md dumps).
    // Includes local adaptation artifacts (.natlang/weights, .natlang/compiled, .natlang/hkb, .natlang/capabilities)
    // so soft prompts, LoRA adapters, compiled decision heads, and HKB overlays evolve as part of the codebase.
    const isAllowedDomainFile = (rel: string): boolean => {
      if (rel.includes('/.natlang/') || rel.startsWith('.natlang/')) return false;
      const leaf = rel.split('/').pop() ?? '';
      if (isStrayScratchFilename(leaf)) return false;
      if (rel === 'natlang.json') return true;
      if (rel.startsWith('kernel/') && /\.(?:nl|ts|md|json)$/.test(rel)) return true;
      if (rel.startsWith('packages/') && /\.(?:nl|ts|md|json)$/.test(rel)) return true;
      return false;
    };
    const isAllowedAdaptationArtifact = (rel: string): boolean =>
      rel.startsWith('.natlang/weights/') ||
      rel.startsWith('.natlang/compiled/') ||
      rel.startsWith('.natlang/hkb/') ||
      /^packages\/[^/]+\/\.natlang\/(?:weights|compiled)\//.test(rel) ||
      rel === '.natlang/capabilities/graph.json' ||
      rel === '.natlang/adaptation-priors.json';

    const allSourceFiles = listRelativeFiles(sourceRoot, 4000);
    const sourceFiles = allSourceFiles.filter((rel) => !rel.startsWith('.natlang/') && isAllowedDomainFile(rel));
    const adaptationFiles = allSourceFiles.filter((rel) => isAllowedAdaptationArtifact(rel));
    const changedCodeFiles: string[] = [];
    for (const rel of sourceFiles) {
      const srcPath = join(sourceRoot, rel);
      const dstPath = join(targetRoot, rel);
      const srcBuf = readFileSync(srcPath);
      const dstSame = existsSync(dstPath) && readFileSync(dstPath).equals(srcBuf);
      if (!dstSame) changedCodeFiles.push(rel);
    }

    let codePromoted: string[] = [];
    let codeRejectedReason: string | undefined;
    if (changedCodeFiles.length > 0) {
      const stageDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-promote-'));
      try {
        cpSync(targetRoot, stageDir, { recursive: true });
        for (const rel of changedCodeFiles) {
          const dst = join(stageDir, rel);
          mkdirSync(dirname(dst), { recursive: true });
          cpSync(join(sourceRoot, rel), dst);
        }
        discoverDomainPackages(stageDir);
        const check = checkDomainAndPackages(stageDir, {
          files: nodeProjectFiles,
          write: false,
          checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
        });
        const tsHelperErrors: string[] = [];
        const skillHygieneErrors: string[] = [];
        const packageStructureErrors: string[] = [];
        const badFiles = new Set<string>();
        for (const d of check.diagnostics) {
          if (d.severity !== 'error' || !d.file) continue;
          const diagRel = relative(stageDir, resolve(stageDir, d.file)).split(sep).join('/');
          if (changedCodeFiles.includes(diagRel)) {
            badFiles.add(diagRel);
          } else {
            for (const rel of changedCodeFiles) {
              if (d.file === rel || d.file.endsWith(`/${rel}`) || d.message.includes(rel)) {
                badFiles.add(rel);
              }
            }
          }
        }
        const stagedPackages = discoverDomainPackages(stageDir);
        const { pkgExportsById: stagedPkgExports, allDomainExports: stagedAllExports } =
          collectDomainPackageExportSets(stageDir, stagedPackages);
        const { pkgExportsById: targetPkgExports } = collectDomainPackageExportSets(targetRoot);
        // Reject orphan/empty stub packages, single-puzzle package names, zero-module wrapper
        // duplicates, scratch/probe files, and copy-pasted duplicate .ts helper modules.
        const pkgHygiene = validatePromotedDomainPackages({
          stageDir,
          targetRoot,
          changedCodeFiles,
          existingExportedHelpersByPkg: targetPkgExports,
        });
        if (!pkgHygiene.ok) {
          packageStructureErrors.push(...pkgHygiene.errors);
          for (const err of pkgHygiene.errors) {
            const pkgHit = /packages\/([^/\s:'"]+)/.exec(err);
            for (const rel of changedCodeFiles) {
              if (err.includes(rel) || (pkgHit && rel.startsWith(`packages/${pkgHit[1]}/`))) {
                badFiles.add(rel);
              }
            }
          }
        }
        for (const rel of changedCodeFiles) {
          if (rel.endsWith('.ts') && !rel.endsWith('.d.ts')) {
            const stem = rel.split('/').pop()!.replace(/\.ts$/, '');
            const provenSourceGroups = allKbEntriesForProof
              .filter((e) => e.text.includes(stem))
              .flatMap((e) => e.sourceGroups);
            const v = validatePromotedDomainTypeScript(rel, readFileSync(join(stageDir, rel), 'utf8'), {
              provenSourceGroups,
            });
            if (!v.ok) {
              tsHelperErrors.push(v.errors.join(' '));
              badFiles.add(rel);
            }
            continue;
          }
          if (rel === 'SKILL.md' || rel.endsWith('/SKILL.md')) {
            const skillText = readFileSync(join(stageDir, rel), 'utf8');
            const existingTargetSkillPath = join(targetRoot, rel);
            const existingTargetKbIds = new Set<string>();
            if (existsSync(existingTargetSkillPath)) {
              const targetSkillText = readFileSync(existingTargetSkillPath, 'utf8');
              const targetGradIdx = targetSkillText.indexOf('## Graduated Experience');
              if (targetGradIdx >= 0) {
                for (const m of targetSkillText.slice(targetGradIdx).matchAll(/<!--\s*kb:([A-Za-z0-9_:-]+)\s*-->/g)) {
                  existingTargetKbIds.add(m[1]!);
                }
              }
            }
            const pkgMatch = /^packages\/([^/]+)\/SKILL\.md$/.exec(rel);
            const allowedExports = (pkgMatch && stagedPkgExports.get(pkgMatch[1]!)) || stagedAllExports;
            // Enforce KB provenance matching consolidateDomainWorkspace defaults
            // (uses>=2, observedLift>=0.15, distinctTasks>=2, distinctSourceGroups>=2)
            // and stricter anti-narrow-prose graduation policy on every newly graduated `kb:*` bullet
            // (pre-existing target bullets already committed on the target domain are grandfathered so legacy
            // graduations do not permanently block future promotions), plus check all non-fenced prose.
            let skillFileFailed = false;
            const gradIdx = skillText.indexOf('## Graduated Experience');
            if (gradIdx >= 0) {
              const gradSection = skillText.slice(gradIdx);
              const gradLines = gradSection.split(/\r?\n/);
              let activeKbId: string | undefined;
              for (const rawLine of gradLines) {
                const kbMarker = /<!--\s*kb:([A-Za-z0-9_:-]+)\s*-->/.exec(rawLine);
                if (kbMarker) {
                  activeKbId = kbMarker[1]!;
                  if (existingTargetKbIds.has(activeKbId)) continue;
                  const rec = kbRecordsById.get(activeKbId);
                  const distinctTasks = rec ? new Set(rec.taskIds.filter(Boolean)).size : 0;
                  const distinctGroups = rec ? new Set(rec.sourceGroups.filter(Boolean)).size : 0;
                  if (
                    !rec ||
                    rec.uses < 2 ||
                    rec.observedLift < 0.15 ||
                    distinctTasks < 2 ||
                    distinctGroups < 2
                  ) {
                    skillHygieneErrors.push(
                      `${rel}: graduated SKILL.md bullet "${activeKbId}" lacks required KB provenance (requires uses >= 2, observedLift >= 0.15, distinctTasks >= 2, distinctSourceGroups >= 2; found ${
                        rec
                          ? `uses=${rec.uses}, observedLift=${rec.observedLift.toFixed(2)}, tasks=${distinctTasks}, groups=${distinctGroups}`
                          : 'record not found'
                      })`,
                    );
                    skillFileFailed = true;
                  }
                  continue;
                }
                const bullet = rawLine.trim();
                if (!bullet.startsWith('- ')) continue;
                const isLegacyGrandfathered = Boolean(activeKbId && existingTargetKbIds.has(activeKbId));
                const checkBullet = isLegacyGrandfathered
                  ? checkLessonGraduationHygiene(bullet, allowedExports)
                  : checkSkillGraduationPolicy(bullet, allowedExports);
                if (!checkBullet.ok) {
                  skillHygieneErrors.push(`${rel}: ${checkBullet.reason}`);
                  skillFileFailed = true;
                }
              }
            }
            const proseWithoutFences = skillText.replace(/```[\s\S]*?```/g, ' ').trim();
            if (proseWithoutFences) {
              const checkProse = checkLessonGraduationHygiene(proseWithoutFences, allowedExports);
              if (!checkProse.ok) {
                skillHygieneErrors.push(`${rel}: ${checkProse.reason}`);
                skillFileFailed = true;
              }
            }
            if (skillFileFailed) badFiles.add(rel);
          }
        }
        if (
          check.diagnostics.some((d) => d.severity === 'error') ||
          packageStructureErrors.length > 0 ||
          tsHelperErrors.length > 0 ||
          skillHygieneErrors.length > 0
        ) {
          codeRejectedReason = [
            ...check.diagnostics
              .filter((d) => d.severity === 'error')
              .slice(0, 5)
              .map((d) => `${d.file ?? ''}: ${d.message}`),
            ...packageStructureErrors.slice(0, 3),
            ...tsHelperErrors.slice(0, 3),
            ...skillHygieneErrors.slice(0, 3),
          ].join('; ');
          // Fail-closed clean-subset salvage: exclude EVERY file flagged by ANY check (never relying on
          // truncated error strings or ambiguous leaf names) and re-verify both compilation AND package
          // structure on the clean subset before promoting.
          const cleanSubset = changedCodeFiles.filter((rel) => !badFiles.has(rel));
          const hasSubstantiveClean = cleanSubset.some((rel) => !rel.endsWith('natlang.json'));
          if (badFiles.size > 0 && hasSubstantiveClean && cleanSubset.length < changedCodeFiles.length) {
            const cleanStage = mkdtempSync(join(tmpdir(), 'natlang-evolve-promote-clean-'));
            try {
              cpSync(targetRoot, cleanStage, { recursive: true });
              for (const rel of cleanSubset) {
                const dst = join(cleanStage, rel);
                mkdirSync(dirname(dst), { recursive: true });
                cpSync(join(sourceRoot, rel), dst);
              }
              const cleanCheck = checkDomainAndPackages(cleanStage, {
                files: nodeProjectFiles,
                write: false,
                checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
              });
              const cleanPkgHygiene = validatePromotedDomainPackages({
                stageDir: cleanStage,
                targetRoot,
                changedCodeFiles: cleanSubset,
                existingExportedHelpersByPkg: targetPkgExports,
              });
              if (!cleanCheck.diagnostics.some((d) => d.severity === 'error') && cleanPkgHygiene.ok) {
                for (const rel of cleanSubset) {
                  const dst = join(targetRoot, rel);
                  mkdirSync(dirname(dst), { recursive: true });
                  cpSync(join(sourceRoot, rel), dst);
                }
                codePromoted = cleanSubset;
              }
            } finally {
              rmSync(cleanStage, { recursive: true, force: true });
            }
          }
        } else {
          for (const rel of changedCodeFiles) {
            const dst = join(targetRoot, rel);
            mkdirSync(dirname(dst), { recursive: true });
            cpSync(join(sourceRoot, rel), dst);
          }
          codePromoted = changedCodeFiles;
        }
      } catch (err) {
        codeRejectedReason = err instanceof Error ? err.message : String(err);
      } finally {
        rmSync(stageDir, { recursive: true, force: true });
      }
    }

    // Merge and compact verified KB + Lattice entries even when an individual code file was skipped
    // (only skip KB merge when ZERO code files were promoted AND a hard domain-check error occurred on the entire bundle).
    const allowKbMerge = !codeRejectedReason || codePromoted.length > 0 || changedCodeFiles.length === 0;
    const dstCountBefore = dstMemory.listLessons().length;
    let mergedKb: ReturnType<typeof dstMemory.mergeLessonsFrom> = {
      added: 0,
      updated: 0,
      skippedExcluded: 0,
      entryCount: dstCountBefore,
      digest: '',
      mirroredToJit: 0,
      invalidatedArtifacts: [],
    };
    let compacted: ReturnType<typeof dstMemory.compactLessons> = {
      beforeCount: dstCountBefore,
      afterCount: dstCountBefore,
      deduped: 0,
      droppedDiaries: 0,
      prunedNegative: 0,
      prunedStaleUnused: 0,
      rehomedPhantomScopes: 0,
      trimmedHistory: 0,
      digest: '',
      retractedRecordIds: [],
      retractedFromJit: 0,
      invalidatedArtifacts: [],
    };
    const packageKbMerged: Record<string, { added: number; updated: number; afterCount: number }> = {};
    let embeddings: Awaited<ReturnType<typeof syncProjectKbEmbeddings>> = {
      embedded: 0,
      rootsUpdated: 0,
      skipped: true,
      ...(!allowKbMerge && codeRejectedReason ? { reason: `code promotion rejected: ${codeRejectedReason}` } : {}),
    };
    let latticeMerge: ArenaLatticeMergeReport = {
      skipped: true,
      reason: !allowKbMerge && codeRejectedReason ? `code promotion rejected: ${codeRejectedReason}` : 'not run',
    };
    const packageLatticeMerged: Record<string, ArenaLatticeMergeReport> = {};
    if (allowKbMerge) {
      // Merge arena Shared Graded Lattice (v4) state(s) into target via analytical dyadic pushdown BEFORE
      // mutating target store.json so cold-start hydration merges distinct target and source lattices.
      const allArenaSources = [sourceRoot, ...extraArenaDirs];
      latticeMerge = await mergeArenaLattices({
        targetRoot,
        sourceRoots: allArenaSources,
        excludeTasks: [...excludedIds],
        excludeSourceGroups: [...excludedIds],
        mergeMode: 'pushdown',
        persist: true,
      });
      if (!latticeMerge.skipped) {
        for (const srcPkg of discoverDomainPackages(sourceRoot)) {
          const srcPkgKbPath = join(srcPkg.root, '.natlang', 'kb', 'store.json');
          const dstPkgRoot = join(targetRoot, 'packages', srcPkg.id);
          if (!existsSync(srcPkgKbPath) || !existsSync(dstPkgRoot)) continue;
          const extraPkgSources = extraArenaDirs
            .map((dir) => join(dir, 'packages', srcPkg.id))
            .filter((dir) => existsSync(join(dir, '.natlang', 'kb', 'store.json')));
          const pkgLatticeRes = await mergeArenaLattices({
            targetRoot: dstPkgRoot,
            sourceRoots: [srcPkg.root, ...extraPkgSources],
            excludeTasks: [...excludedIds],
            excludeSourceGroups: [...excludedIds],
            mergeMode: 'pushdown',
            persist: true,
          });
          if (!pkgLatticeRes.skipped) {
            packageLatticeMerged[srcPkg.id] = pkgLatticeRes;
          }
        }
      }

      mergedKb = dstMemory.mergeLessonsFrom(srcMemory.listLessons(), {
        excludeTasks: [...excludedIds],
        excludeSourceGroups: [...excludedIds],
        reason: `evolve:promote:${sourceRoot}`,
      });
      for (const extraArena of extraArenaDirs) {
        if (!existsSync(extraArena)) continue;
        const extraMem = openUnifiedMemory(extraArena, { jitStore: false });
        const extraRes = dstMemory.mergeLessonsFrom(extraMem.listLessons(), {
          excludeTasks: [...excludedIds],
          excludeSourceGroups: [...excludedIds],
          reason: `evolve:promote:${extraArena}`,
        });
        mergedKb = {
          ...extraRes,
          added: mergedKb.added + extraRes.added,
          updated: mergedKb.updated + extraRes.updated,
          skippedExcluded: mergedKb.skippedExcluded + extraRes.skippedExcluded,
          mirroredToJit: mergedKb.mirroredToJit + extraRes.mirroredToJit,
        };
      }
      const targetPackages = discoverDomainPackages(targetRoot);
      const validPackages = targetPackages.map((p) => p.id);
      const targetManifest = existsSync(join(targetRoot, 'natlang.json'))
        ? (JSON.parse(readFileSync(join(targetRoot, 'natlang.json'), 'utf8')) as {
            name?: string;
            domain?: string;
            domainPackage?: { domain?: string };
          })
        : {};
      const domainName = String(
        targetManifest.domainPackage?.domain ??
          targetManifest.domain ??
          targetManifest.name ??
          'software-engineering',
      )
        .replace(/^@[^/]+\//, '')
        .replace(/^domain-/, '');
      compacted = dstMemory.compactLessons({
        dropTaskDiaries: true,
        pruneNegativeLift: true,
        minUsesToPrune: 2,
        maxLiftToPrune: -0.05,
        maxUnusedPerScope,
        validPackages,
        domainFallbackScope: `domain:${domainName}`,
      });

      // Also merge & compact package-level KBs (`packages/<pkg>/.natlang/kb/store.json`) without clobbering target entries.
      for (const srcPkg of discoverDomainPackages(sourceRoot)) {
        const srcPkgKbPath = join(srcPkg.root, '.natlang', 'kb', 'store.json');
        const dstPkgRoot = join(targetRoot, 'packages', srcPkg.id);
        if (!existsSync(srcPkgKbPath) || !existsSync(dstPkgRoot)) continue;
        const srcPkgMem = srcMemory.forSubRoot(srcPkg.root);
        const dstPkgMem = dstMemory.forSubRoot(dstPkgRoot);
        const pkgMerge = dstPkgMem.mergeLessonsFrom(srcPkgMem.listLessons(), {
          excludeTasks: [...excludedIds],
          excludeSourceGroups: [...excludedIds],
          reason: `evolve:promote:${sourceRoot}:pkg:${srcPkg.id}`,
        });
        const pkgCompact = dstPkgMem.compactLessons({
          dropTaskDiaries: true,
          pruneNegativeLift: true,
          minUsesToPrune: 2,
          maxLiftToPrune: -0.05,
          maxUnusedPerScope,
        });
        if (pkgMerge.added > 0 || pkgMerge.updated > 0 || pkgCompact.afterCount > 0) {
          packageKbMerged[srcPkg.id] = {
            added: pkgMerge.added,
            updated: pkgMerge.updated,
            afterCount: pkgCompact.afterCount,
          };
        }
      }

      const kbRootsToEmbed = [targetRoot, ...targetPackages.map((p) => p.root)];
      embeddings = await syncProjectKbEmbeddings(kbRootsToEmbed);

      // Keep the live Lattice KB sidecar and persisted lattice_state.pt synchronized after
      // compaction/pruning (or when mergeArenaLattices was skipped, e.g. same-root promote).
      // Preserve V-cycle merged weights untouched when merge succeeded and compaction removed nothing.
      const compactionMutated =
        compacted.droppedDiaries > 0 ||
        compacted.prunedNegative > 0 ||
        compacted.prunedStaleUnused > 0 ||
        compacted.rehomedPhantomScopes > 0 ||
        compacted.deduped > 0;
      if (compactionMutated || latticeMerge.skipped) {
        if (dstMemory.listLessons().length > 0) {
          await dstMemory.syncToLattice({ persist: true });
        }
      }
      for (const pkgId of Object.keys(packageKbMerged)) {
        const dstPkgRoot = join(targetRoot, 'packages', pkgId);
        if (!packageLatticeMerged[pkgId] || packageLatticeMerged[pkgId]?.skipped) {
          await dstMemory.forSubRoot(dstPkgRoot).syncToLattice({ persist: true });
        }
      }
    }

    // Promote verified local adaptation artifacts (weights/LoRAs, compiled heads, HKB overlays, capability graph).
    const adaptationPromoted: string[] = [];
    for (const rel of adaptationFiles) {
      const srcPath = join(sourceRoot, rel);
      const dstPath = join(targetRoot, rel);
      const srcBuf = readFileSync(srcPath);
      const dstSame = existsSync(dstPath) && readFileSync(dstPath).equals(srcBuf);
      if (!dstSame) {
        mkdirSync(dirname(dstPath), { recursive: true });
        cpSync(srcPath, dstPath);
        adaptationPromoted.push(rel);
      }
    }

    const report = {
      sourceRoot,
      targetRoot,
      codePromoted,
      adaptationPromoted,
      ...(codeRejectedReason ? { codeRejectedReason } : {}),
      kbMerged: mergedKb,
      kbCompacted: compacted,
      embeddings,
      latticeMerge,
      ...(Object.keys(packageKbMerged).length ? { packageKbMerged } : {}),
      ...(Object.keys(packageLatticeMerged).length ? { packageLatticeMerged } : {}),
    };
    if (asJson) {
      output(JSON.stringify(report, null, 2), false);
      return 0;
    }
    output(
      `Promoted into ${targetRoot}: ${codePromoted.length} codebase files` +
        (codeRejectedReason ? ` (code skipped: ${codeRejectedReason})` : '') +
        `, KB +${mergedKb.added}/~${mergedKb.updated} -> ${compacted.afterCount} clean entries` +
        (!latticeMerge.skipped
          ? `, Lattice pushdown merged (${latticeMerge.activeNodes} active slots, ${latticeMerge.mergeDiagnostics.pushedLevels} pushed levels).`
          : '.'),
      false,
    );
    return 0;
  }

  if (sub === 'settle') {
    const ledgerPath = takeFlag(args, '--ledger');
    const policyVerRaw = takeFlag(args, '--policy-version');
    const maxLagRaw = takeFlag(args, '--max-lag');
    const minClusterSamplesRaw = takeFlag(args, '--min-cluster-samples');
    const outDir = takeFlag(args, '--out');
    const exclusionsPath = takeFlag(args, '--exclusions');
    assertNoUnknownFlags(args, sub);
    if (!ledgerPath) {
      throw usageError('natlang evolve settle requires --ledger FILE.jsonl');
    }
    const ledger = new HorizonSettlementLedger(resolve(ledgerPath));
    const pending = ledger.pending();
    const settled = ledger.settled();
    const currentPolicyVersion = policyVerRaw
      ? Number(policyVerRaw)
      : settled.reduce((acc, r) => Math.max(acc, r.policyVersion), 0);
    const maxPolicyLag = maxLagRaw ? Number(maxLagRaw) : 32;
    const minClusterSamples = minClusterSamplesRaw ? Math.max(1, Math.floor(Number(minClusterSamplesRaw))) : undefined;
    const excludedIds = exclusionsPath ? loadExclusionIds(exclusionsPath) : new Set<string>();
    const grpoBatch = computeHorizonStratifiedDrGrpo(settled, {
      currentPolicyVersion,
      maxPolicyLag,
      excludedIds,
    });
    const failureClusters = detectSettledFailureClusters(
      settled,
      minClusterSamples !== undefined ? { minSamples: minClusterSamples } : {},
    );
    let exportedCount = 0;
    if (outDir) {
      const exporter = new FourChannelExporter({ outDir: resolve(outDir), excludedIds });
      for (const rec of settled) {
        if (!rec.settlement || rec.split !== 'train') continue;
        const ok = exporter.recordExecutor({
          domain: rec.domain,
          taskId: rec.decisionId,
          taskFamily: `trading_${rec.horizonBucket}`,
          sourceGroup: rec.shadowGroupId,
          split: rec.split,
          attemptId: rec.decisionId,
          attemptIndex: rec.candidateIndex,
          mountedPackages: [...(rec.mountedPackages ?? ['domain-trading'])],
          mountedCapabilities: ['multi-asset-execution', 'firehose-compression'],
          exercisedCapabilities: [rec.strategyTag],
          activeSoftStates: rec.activeSoftStates ? [...rec.activeSoftStates] : undefined,
          retrievedKbIds: rec.retrievedKbIds ? [...rec.retrievedKbIds] : undefined,
          prompt: rec.prompt,
          actions: rec.actions,
          passed: rec.settlement.passed,
          reward: rec.settlement.reward,
          criticalFailure: Boolean(rec.settlement.metrics.killSwitchTriggered),
          strongerModelAssisted: false,
          compiledHit: false,
          turns: Math.max(1, rec.trajectory?.length ?? 1),
          tokens: 0,
          milestones: [],
          verifierSummary: `horizon=${rec.horizonBucket} excess=${rec.settlement.excessReturn.toFixed(4)} reward=${rec.settlement.reward.toFixed(4)}`,
          trajectory: rec.trajectory,
          executionGraph: rec.executionGraph,
          horizonMs: rec.horizonMs,
          settledAt: rec.settledTsMs,
          shadowGroupId: rec.shadowGroupId,
          policyVersion: rec.policyVersion,
          regimeTag: rec.regimeTag,
          portfolioMetrics: rec.settlement.metrics,
          provenance: rec.provenance,
        });
        if (ok) exportedCount++;
      }
    }
    const report = {
      ledgerPath: ledger.filePath,
      pendingCount: pending.length,
      settledCount: settled.length,
      currentPolicyVersion,
      exportedCount,
      grpoBatch,
      failureClusters,
    };
    if (asJson) {
      output(JSON.stringify(report, null, 2), false);
      return 0;
    }
    output(
      `Horizon ledger ${ledger.filePath}: ${settled.length} settled, ${pending.length} pending, ` +
        `${grpoBatch.datumCount} GRPO datums across ${grpoBatch.groupCount} shadow groups, ` +
        `${failureClusters.length} failure cluster(s) requiring Architect review.`,
      false,
    );
    return 0;
  }

  if (sub === 'soft-tune') {
    const dryRun = takeBool(args, '--dry-run');
    const allPackages = takeBool(args, '--all-packages');
    const pkgFilter = takeFlag(args, '--package');
    const checkpoint = takeFlag(args, '--checkpoint');
    const baseModel = takeFlag(args, '--base');
    const workDir = takeFlag(args, '--work');
    const loraRank = takeFlag(args, '--lora-rank') ?? '0';
    const proxLambda = takeFlag(args, '--prox-lambda') ?? '0.05';
    const rlMode = takeFlag(args, '--rl-mode') ?? 'grpo';
    const steps = takeFlag(args, '--steps') ?? '12';
    const runDirs = takeMultiFlag(args, '--run-dir');
    assertNoUnknownFlags(args, sub);
    const domainDir = resolve(args[0] && !args[0].startsWith('-') ? args[0] : '.');

    const discovered = discoverDomainPackages(domainDir);
    const packageStatus = discovered.map((pkg) => {
      const weightsDir = join(pkg.root, '.natlang', 'weights');
      let softStateCount = 0;
      let loraArtifactCount = 0;
      for (const fname of ['result.json', 'manifest.json']) {
        const fp = join(weightsDir, fname);
        if (!existsSync(fp)) continue;
        try {
          const parsed = JSON.parse(readFileSync(fp, 'utf8')) as { softStates?: unknown[]; artifacts?: unknown[] };
          softStateCount = Array.isArray(parsed.softStates) ? parsed.softStates.length : 0;
          loraArtifactCount = Array.isArray(parsed.artifacts) ? parsed.artifacts.length : 0;
          break;
        } catch {
          // Ignore malformed manifest.
        }
      }
      return {
        package: pkg.id,
        hasSkill: Boolean(pkg.skillPath && existsSync(pkg.skillPath)),
        softStateCount,
        loraArtifactCount,
        weightsDir,
      };
    });

    // Without --run-dir/--checkpoint, report continuous soft-skill readiness across the domain.
    // When --run-dir and --checkpoint ARE supplied without --package (or with --all-packages),
    // automatically scale across ALL eligible packages in the domain (`run-domain`).
    if (!runDirs.length || !checkpoint) {
      const report = {
        mode: 'inspect',
        domainRoot: domainDir,
        packageCount: packageStatus.length,
        packagesWithSoftStates: packageStatus.filter((p) => p.softStateCount > 0).length,
        packages: pkgFilter ? packageStatus.filter((p) => p.package === pkgFilter) : packageStatus,
        nextStepHint:
          'Pass --run-dir <evolve-out> --checkpoint <ckpt.pt> [--package <pkg> | --all-packages] [--base <hf-dir>] [--work <dir>] [--dry-run] to run continuous Neuralese soft-skill RL.',
      };
      if (asJson) {
        output(JSON.stringify(report, null, 2), false);
      } else {
        output(
          `Soft-skill status for ${domainDir}: ${report.packagesWithSoftStates}/${report.packageCount} packages carry trained Neuralese soft states.\n` +
            report.nextStepHint,
          false,
        );
      }
      return 0;
    }

    const { spawnSync } = await import('node:child_process');
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const scriptPath = join(repoRoot, 'scripts', 'neuralese_data', 'soft_skill_rl.py');
    if (!existsSync(scriptPath)) {
      throw usageError(`soft-skill RL driver not found at ${scriptPath}`);
    }
    const pyBin = process.env.NATLANG_PYTHON
      || (existsSync(join(repoRoot, '.venv-neuralese', 'bin', 'python'))
        ? join(repoRoot, '.venv-neuralese', 'bin', 'python')
        : 'python3');
    const useDomainBatch = allPackages || !pkgFilter;
    const pyArgs = [
      scriptPath,
      useDomainBatch ? 'run-domain' : 'run',
      '--domain', domainDir,
      ...(useDomainBatch ? [] : ['--package', pkgFilter!]),
      '--checkpoint', checkpoint,
      ...(baseModel ? ['--base', resolve(baseModel)] : []),
      '--work', resolve(workDir ?? join(tmpdir(), `natlang-soft-skill-${pkgFilter ?? basename(domainDir)}`)),
      '--lora-rank', loraRank,
      '--prox-lambda', proxLambda,
      '--rl-mode', rlMode,
      '--steps', steps,
      ...(dryRun ? ['--dry-run'] : []),
      ...runDirs.flatMap((d) => ['--run-dir', resolve(d)]),
    ];
    const res = spawnSync(pyBin, pyArgs, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', asJson ? 'pipe' : 'inherit'],
    });
    if (res.stdout) output(res.stdout.trimEnd(), false);
    if (res.status !== 0) {
      throw new Error(`soft-tune failed (exit ${res.status}): ${(res.stderr || res.stdout || '').trim()}`);
    }
    return 0;
  }

  throw usageError(`unknown evolve subcommand "${sub}"; use inspect, route, preflight, consolidate, promote, settle, soft-tune, run, or salvage`);
}
