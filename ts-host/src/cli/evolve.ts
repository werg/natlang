/**
 * `natlang evolve`: inspect, route, consolidate, and run living domain-expert NatLang codebases.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { output, usageError } from './args.js';
import {
  consolidateDomainWorkspace,
  FourChannelExporter,
  runLivingEvolutionStep,
  type DomainTaskSpec,
} from '../evolution/index.js';
import {
  discoverDomainPackages,
  loadCapabilityGraph,
  matchDomainPackages,
  mountDomainPackages,
  rankWeakCapabilities,
} from '../package/domain-packages.js';
import { inspectProjectCompiledArtifacts } from '../runtime/compiled-artifacts.js';

export const EVOLVE_HELP = `Living domain-expert evolution commands:
  natlang evolve inspect [DOMAIN_DIR] [--json]
  natlang evolve route [DOMAIN_DIR] [--workspace DIR] [--domain NAME] [--tag TAG] [--text PROMPT] [--json]
  natlang evolve consolidate [DOMAIN_DIR] [--min-uses N] [--min-lift X] [--prune] [--out DIR] [--json]
  natlang evolve run [DOMAIN_DIR] --tasks FILE.json [--sandbox git|docker] [--image IMG] [--out DIR] [--json]`;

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

export async function evolveCommand(argv: string[]): Promise<number> {
  const args = [...argv];
  const sub = args.shift();
  if (!sub || sub === '--help' || sub === '-h' || sub === 'help') {
    output(EVOLVE_HELP, false);
    return 0;
  }

  const asJson = takeBool(args, '--json');

  if (sub === 'inspect') {
    const domainRoot = resolve(args[0] ?? '.');
    const packages = discoverDomainPackages(domainRoot);
    const graph = loadCapabilityGraph(domainRoot);
    const weak = rankWeakCapabilities(graph);
    const compiled = inspectProjectCompiledArtifacts(domainRoot);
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
          `  - ${item.id}: pass=${(item.passRate * 100).toFixed(0)}% (${item.attempts} runs), frontier=${(item.frontierAssistRate * 100).toFixed(0)}%, crit=${item.criticalFailures}, priority=${item.practicePriority}`,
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
    const domainRoot = resolve(args[0] ?? '.');
    const packages = discoverDomainPackages(domainRoot);
    const files = workspace ? listRelativeFiles(workspace) : [];
    const matched = matchDomainPackages(packages, { domain, files, tags, taskText: text });
    const graph = loadCapabilityGraph(domainRoot);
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

  if (sub === 'consolidate') {
    const minUsesStr = takeFlag(args, '--min-uses');
    const minLiftStr = takeFlag(args, '--min-lift');
    const outDir = takeFlag(args, '--out');
    const prune = takeBool(args, '--prune');
    const domainRoot = resolve(args[0] ?? '.');
    const exporter = outDir ? new FourChannelExporter({ outDir }) : undefined;
    const report = consolidateDomainWorkspace(domainRoot, {
      ...(minUsesStr ? { minUses: Number(minUsesStr) } : {}),
      ...(minLiftStr ? { minLift: Number(minLiftStr) } : {}),
      prune,
      exporter,
    });
    if (asJson) {
      output(JSON.stringify(report, null, 2), false);
      return 0;
    }
    const lines = [
      `Consolidated ${report.domainRoot} (${report.packageCount} packages)`,
      `Graduated: ${report.graduated.map((g) => `${g.target}(${g.count})`).join(', ') || 'none'}`,
      `Pruned: ${report.pruned.map((p) => `${p.target}(${p.removedCount})`).join(', ') || 'none'}`,
    ];
    output(lines.join('\n'), false);
    return 0;
  }

  if (sub === 'run') {
    const tasksPath = takeFlag(args, '--tasks');
    if (!tasksPath) throw usageError('natlang evolve run requires --tasks FILE.json');
    const sandbox = takeFlag(args, '--sandbox') as 'git' | 'docker' | undefined;
    const image = takeFlag(args, '--image');
    const outDir = takeFlag(args, '--out');
    const domainRoot = resolve(args[0] ?? '.');
    const rawTasks = JSON.parse(readFileSync(resolve(tasksPath), 'utf8')) as DomainTaskSpec[];
    if (!Array.isArray(rawTasks)) throw usageError('--tasks JSON must be an array of task specs');
    const exporter = outDir ? new FourChannelExporter({ outDir }) : undefined;

    const results = [];
    for (const rawTask of rawTasks) {
      const task: DomainTaskSpec = {
        ...rawTask,
        sourceDir: resolve(rawTask.sourceDir),
        ...(sandbox ? { sandbox } : {}),
        ...(image ? { dockerImage: image } : {}),
      };
      // Dry-verify baseline run (executes verifier directly in resettable sandbox when no custom executor is supplied).
      const step = await runLivingEvolutionStep({
        domainRoot,
        task,
        exporter,
        executor: async () => ({ output: null, turns: 0, tokens: 0, traceSummary: 'baseline-verifier-check' }),
      });
      results.push(step);
    }

    const summary = {
      domainRoot,
      total: results.length,
      passed: results.filter((r) => r.finalPassed).length,
      criticalFailures: results.filter((r) => r.criticalFailure).length,
      exported: exporter?.counts ?? null,
      results,
    };
    if (asJson) {
      output(JSON.stringify(summary, null, 2), false);
      return 0;
    }
    output(
      `Evaluated ${summary.total} tasks: ${summary.passed}/${summary.total} passed (${summary.criticalFailures} critical failures)`,
      false,
    );
    return summary.criticalFailures > 0 ? 1 : 0;
  }

  throw usageError(`unknown evolve subcommand "${sub}"; use inspect, route, consolidate, or run`);
}
