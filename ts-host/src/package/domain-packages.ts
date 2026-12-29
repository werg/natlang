/**
 * Composable domain packages (`mountDomainPackages`) and lightweight Capability Map (`graph.json`).
 *
 * Packages organize language, framework, platform, and workflow code (`.nl` procedures, TS helpers,
 * `SKILL.md` playbooks, scoped KB entries, and compiled artifacts). The Capability Map tracks
 * cross-domain skills, empirical pass rates, frontier-assistance rates, costs, and known conflicts
 * so the Architect knows what works, what is weak, and where tinkering pays off most.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import {
  entryMatchesMountedContext,
  loadProjectKb,
  type ProjectKbEntry,
} from '../memory/project-kb.js';
import {
  buildExperienceKbSource,
  inspectProjectCompiledArtifacts,
  loadProjectCompiledArtifacts,
  type LoadedProjectCompiledArtifacts,
  type ProjectCompiledInspection,
} from '../runtime/compiled-artifacts.js';
import {
  parsePackageManifest,
  type DomainPackageMetadata,
  type NatlangPackageManifest,
} from './manifest.js';
import { discloseSkillPlaybooks } from '../skills/disclosure.js';

export const CAPABILITY_GRAPH_SCHEMA = 'natlang.capability-graph/v1' as const;
export const CAPABILITY_GRAPH_RELATIVE_PATH = join('.natlang', 'capabilities', 'graph.json');

export type DiscoveredDomainPackage = {
  /** Short package id (directory basename or manifest name). */
  id: string;
  name: string;
  version: string;
  root: string;
  manifest: NatlangPackageManifest;
  meta: DomainPackageMetadata;
  skillPath?: string;
  skillText?: string;
  nlFiles: string[];
  tsFiles: string[];
  kbEntries: ProjectKbEntry[];
  compiledInventory: ProjectCompiledInspection;
};

export type PackageMatchCue = {
  domain?: string;
  /** File paths or filenames present in the target workspace (relative or basenames). */
  files?: readonly string[];
  /** Explicit tags or keywords from task metadata (e.g. "rust", "nextjs", "docker"). */
  tags?: readonly string[];
  /** Optional raw task prompt text for light keyword hints. */
  taskText?: string;
};

export type PackageMatchResult = {
  pkg: DiscoveredDomainPackage;
  score: number;
  reasons: string[];
};

export type MountedPackageConflict = {
  left: string;
  right: string;
  reason: string;
};

export type MountedDomainBundle = {
  domainRoot: string;
  domain?: string;
  mounted: DiscoveredDomainPackage[];
  mountedNames: string[];
  /** Skill playbooks trimmed cleanly to `maxSkillChars` with progressive disclosure for overflow packages. */
  combinedSkillText: string;
  /** Progressive skill disclosure metadata & on-demand lookup map for all mounted package `SKILL.md` playbooks. */
  skillDisclosure?: {
    inlined: string[];
    disclosed: string[];
    documents: Record<string, string>;
  };
  /** Merged KB entries scoped cleanly to mounted `pkg:<name>`, `domain:<d>`, and `natlang:global`. */
  kbEntries: ProjectKbEntry[];
  /** Merged compiled decisions & verified crisp fast paths from the domain root + mounted packages. */
  compiled: LoadedProjectCompiledArtifacts;
  /** Exported `.nl` and TS helper file paths from mounted packages. */
  nlFiles: string[];
  tsFiles: string[];
  /** Capabilities provided across all mounted packages. */
  providedCapabilities: string[];
  conflicts: MountedPackageConflict[];
  warnings: string[];
};

export type MountDomainPackagesOptions = {
  domain?: string;
  /** Throw if declared package conflicts or capability-graph conflicts are detected (default false: warns & records). */
  strictConflicts?: boolean;
  /** Max total chars of combined `SKILL.md` playbooks mounted into context (default 12000). */
  maxSkillChars?: number;
  /** Optional inline budget before overflow packages switch to progressive disclosure listing (defaults to `maxSkillChars` or `Math.floor(maxSkillChars * 0.75)` when `progressiveDisclosure` is enabled). */
  inlineSkillChars?: number;
  /** Enable budgeted progressive skill disclosure (`skills/disclosure.ts`, default true). Set `'listing-only'` to disclose all playbooks on demand. */
  progressiveDisclosure?: boolean | 'listing-only';
  /** Optional live capability graph used to surface empirical package conflicts. */
  capabilityGraph?: CapabilityGraph | null;
};

export type CapabilityContract = {
  id: string;
  goal: string;
  /** Capabilities that typically need to succeed first. */
  prerequisites: string[];
  /** Package names or `.nl`/TS paths implementing this capability. */
  implementations: string[];
  /** Environments/domains where this capability applies. */
  environments: string[];
  /** How many tasks had this capability mounted/available. */
  availableCount?: number;
  /** How many times this capability was actually invoked/exercised (aliased by `attempts`). */
  attempts: number;
  /** How many times this capability completed its own milestone/check cleanly. */
  completedCount?: number;
  /** How many invoked runs also contributed to an end-to-end verified task pass. */
  passes: number;
  frontierAssists: number;
  criticalFailures: number;
  compiledHits: number;
  totalTurns: number;
  totalTokens: number;
  /** Independent source groups (e.g. repo names, workbook templates) where this capability was invoked and passed. */
  verifiedSourceGroups: string[];
  /** Known conflicting capabilities or packages observed to cause regressions when co-mounted. */
  conflicts: string[];
  /** Short failure notes collected from failed attempts. */
  knownFailureModes: string[];
  updatedAt: string;
};

export type CapabilityGraph = {
  schema: typeof CAPABILITY_GRAPH_SCHEMA;
  updatedAt: string;
  capabilities: Record<string, CapabilityContract>;
};

export type CapabilityObservation = {
  id: string;
  goal?: string;
  /** True when the capability was merely mounted/available but NOT actually invoked in this run. */
  availableOnly?: boolean;
  /** True when the capability completed its own milestone/check cleanly (defaults to `passed`). */
  completed?: boolean;
  passed: boolean;
  frontierAssisted?: boolean;
  criticalFailure?: boolean;
  compiledHit?: boolean;
  turns?: number;
  tokens?: number;
  sourceGroup?: string;
  implementation?: string;
  environment?: string;
  failureMode?: string;
  conflictWith?: string;
};

function collectFilesByExt(root: string, exts: readonly string[], maxDepth = 4): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || !existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (entry.isFile() && exts.includes(extname(entry.name))) out.push(full);
    }
  };
  walk(root, 0);
  return out.sort();
}

/** Discover composable packages under `<domainRoot>/packages/*` (or a single package directory). */
export function discoverDomainPackages(domainRoot: string): DiscoveredDomainPackage[] {
  const root = resolve(domainRoot);
  const packagesDir = join(root, 'packages');
  if (!existsSync(packagesDir)) return [];

  const discovered: DiscoveredDomainPackage[] = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const pkgRoot = join(packagesDir, entry.name);
    const manifestPath = join(pkgRoot, 'natlang.json');
    if (!existsSync(manifestPath)) continue;
    let manifest: NatlangPackageManifest;
    try {
      manifest = parsePackageManifest(JSON.parse(readFileSync(manifestPath, 'utf8')));
    } catch {
      continue;
    }
    const meta = manifest.domainPackage ?? {};
    const skillRel = meta.skill ?? (existsSync(join(pkgRoot, 'SKILL.md')) ? 'SKILL.md' : undefined);
    const skillPath = skillRel ? join(pkgRoot, skillRel) : undefined;
    const skillText = skillPath && existsSync(skillPath) ? readFileSync(skillPath, 'utf8').trim() : undefined;

    const rawKb = loadProjectKb(pkgRoot)?.entries ?? [];
    const pkgScope = `pkg:${entry.name}` as const;
    const kbEntries: ProjectKbEntry[] = rawKb.map((item) =>
      item.scope === 'natlang:global' ? { ...item, scope: pkgScope } : item,
    );

    discovered.push({
      id: entry.name,
      name: manifest.name,
      version: manifest.version,
      root: pkgRoot,
      manifest,
      meta,
      ...(skillPath && existsSync(skillPath) ? { skillPath } : {}),
      ...(skillText ? { skillText } : {}),
      nlFiles: collectFilesByExt(pkgRoot, ['.nl']),
      tsFiles: collectFilesByExt(pkgRoot, ['.ts', '.mts', '.mjs']),
      kbEntries,
      compiledInventory: inspectProjectCompiledArtifacts(pkgRoot),
    });
  }

  return discovered.sort((a, b) => (b.meta.priority ?? 0) - (a.meta.priority ?? 0) || a.id.localeCompare(b.id));
}

/** Crisp matcher scoring packages against workspace files, extensions, tags, and domain. */
export function matchDomainPackages(
  packages: readonly DiscoveredDomainPackage[],
  cue: PackageMatchCue,
): PackageMatchResult[] {
  const fileList = (cue.files ?? []).map((f) => f.replace(/\\/g, '/'));
  const fileBasenames = new Set(fileList.map((f) => basename(f).toLowerCase()));
  const fileExts = new Set(fileList.map((f) => extname(f).toLowerCase()).filter(Boolean));
  const tags = new Set((cue.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean));
  const domain = cue.domain?.trim().toLowerCase();
  const textLower = (cue.taskText ?? '').toLowerCase();

  const matches: PackageMatchResult[] = [];
  for (const pkg of packages) {
    const rules = pkg.meta.matches;
    let score = 0;
    const reasons: string[] = [];

    if (rules?.domains?.length) {
      const normalized = rules.domains.map((d) => d.toLowerCase());
      if (domain && normalized.includes(domain)) {
        score += 1;
        reasons.push(`domain:${domain}`);
      } else if (domain) {
        continue;
      }
    } else if (pkg.meta.domain && domain && pkg.meta.domain.toLowerCase() !== domain) {
      continue;
    }

    for (const fileRule of rules?.files ?? []) {
      const target = fileRule.toLowerCase();
      if (fileBasenames.has(target) || fileList.some((f) => f.toLowerCase().endsWith(`/${target}`) || f.toLowerCase() === target)) {
        score += 4;
        reasons.push(`file:${fileRule}`);
      }
    }

    for (const extRule of rules?.extensions ?? []) {
      const normalized = extRule.startsWith('.') ? extRule.toLowerCase() : `.${extRule.toLowerCase()}`;
      if (fileExts.has(normalized)) {
        score += 2.5;
        reasons.push(`ext:${normalized}`);
      }
    }

    for (const tagRule of rules?.tags ?? []) {
      const t = tagRule.toLowerCase();
      if (tags.has(t)) {
        score += 3;
        reasons.push(`tag:${tagRule}`);
      } else if (textLower && new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(textLower)) {
        score += 1.5;
        reasons.push(`text:${tagRule}`);
      }
    }

    if (score > 0) {
      matches.push({ pkg, score: score + (pkg.meta.priority ?? 0) * 0.01, reasons });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.pkg.id.localeCompare(b.pkg.id));
}

/**
 * Dynamically mount a selected subset of domain packages into one clean bundle.
 * Resolves package dependencies, surfaces conflicts, enforces skill context budget, and merges
 * only the mounted packages' KB entries and compiled artifacts so unmounted packages cause zero bloat.
 */
export function mountDomainPackages(
  domainRoot: string,
  requestedNames: readonly string[],
  options: MountDomainPackagesOptions = {},
): MountedDomainBundle {
  const root = resolve(domainRoot);
  const allPackages = discoverDomainPackages(root);
  const byKey = new Map<string, DiscoveredDomainPackage>();
  for (const pkg of allPackages) {
    byKey.set(pkg.id, pkg);
    byKey.set(pkg.name, pkg);
  }

  const warnings: string[] = [];
  const resolvedOrder: DiscoveredDomainPackage[] = [];
  const seen = new Set<string>();

  const visit = (name: string) => {
    const pkg = byKey.get(name);
    if (!pkg) {
      warnings.push(`Requested package "${name}" was not found under ${join(root, 'packages')}.`);
      return;
    }
    if (seen.has(pkg.id)) return;
    seen.add(pkg.id);
    for (const dep of Object.keys(pkg.manifest.dependencies ?? {})) {
      if (byKey.has(dep)) visit(dep);
    }
    resolvedOrder.push(pkg);
  };
  for (const name of requestedNames) visit(name);

  const conflicts: MountedPackageConflict[] = [];
  const mountedIdSet = new Set(resolvedOrder.map((p) => p.id));
  const mountedNameSet = new Set(resolvedOrder.map((p) => p.name));
  for (const pkg of resolvedOrder) {
    for (const conflict of pkg.meta.conflicts ?? []) {
      if (mountedIdSet.has(conflict) || mountedNameSet.has(conflict)) {
        const pair = [pkg.id, conflict].sort();
        if (!conflicts.some((c) => c.left === pair[0] && c.right === pair[1])) {
          conflicts.push({ left: pair[0]!, right: pair[1]!, reason: `Declared conflict in ${pkg.id} manifest` });
        }
      }
    }
  }

  if (options.capabilityGraph) {
    for (const cap of Object.values(options.capabilityGraph.capabilities)) {
      const capMounted = cap.implementations.some((impl) => mountedIdSet.has(impl) || mountedNameSet.has(impl));
      if (!capMounted) continue;
      for (const conflict of cap.conflicts) {
        if (mountedIdSet.has(conflict) || mountedNameSet.has(conflict)) {
          conflicts.push({
            left: cap.id,
            right: conflict,
            reason: `Empirical conflict recorded in capability graph for "${cap.id}"`,
          });
        }
      }
    }
  }

  if (conflicts.length && options.strictConflicts) {
    throw new Error(
      `Conflicting domain packages mounted: ${conflicts.map((c) => `${c.left} <-> ${c.right} (${c.reason})`).join('; ')}`,
    );
  }
  for (const conflict of conflicts) {
    warnings.push(`Package conflict: ${conflict.left} <-> ${conflict.right} (${conflict.reason})`);
  }

  // Merge domain-level + mounted-package compiled artifacts
  const domainCompiled = loadProjectCompiledArtifacts(root);
  const mergedCompiledDecisions = new Map(domainCompiled.compiledDecisions);
  const mergedDecisionArtifacts = new Map(domainCompiled.decisionArtifacts);
  const mergedCrisp = new Map(domainCompiled.crispFastPaths);
  const compiledWarnings = [...domainCompiled.warnings];
  for (const pkg of resolvedOrder) {
    const pkgCompiled = loadProjectCompiledArtifacts(pkg.root);
    for (const [k, v] of pkgCompiled.compiledDecisions) mergedCompiledDecisions.set(k, v);
    for (const [k, v] of pkgCompiled.decisionArtifacts) mergedDecisionArtifacts.set(k, v);
    for (const [k, v] of pkgCompiled.crispFastPaths) mergedCrisp.set(k, v);
    compiledWarnings.push(...pkgCompiled.warnings);
  }

  // Merge domain-level + mounted-package KB strictly filtered by mounted domain/packages before ranking.
  const mountedContext = {
    domain: options.domain,
    packages: [...new Set([...mountedIdSet, ...mountedNameSet])],
  };
  const domainKb = loadProjectKb(root)?.entries ?? [];
  const allCandidateKb = [...domainKb, ...resolvedOrder.flatMap((p) => p.kbEntries)];
  const kbById = new Map<string, ProjectKbEntry>();
  for (const entry of allCandidateKb) {
    if (!entryMatchesMountedContext(entry, mountedContext)) continue;
    kbById.set(`${entry.scope}\0${entry.recordId}`, entry);
  }
  const mergedKbEntries = [...kbById.values()];

  // Build budgeted combined SKILL.md playbooks using progressive skill disclosure (skills/disclosure.ts)
  const maxSkillChars = Math.max(500, options.maxSkillChars ?? 12_000);
  const disclosureMode = options.progressiveDisclosure ?? true;
  const playbookInputs = resolvedOrder
    .filter((pkg): pkg is DiscoveredDomainPackage & { skillText: string } => Boolean(pkg.skillText))
    .map((pkg) => ({
      id: pkg.id,
      description: pkg.manifest.description,
      skillText: pkg.skillText,
      ...(pkg.meta.contextBudgetChars ? { budgetChars: pkg.meta.contextBudgetChars } : {}),
    }));
  const disclosure = disclosureMode === false
    ? (() => {
        const skillBlocks: string[] = [];
        const inlined: string[] = [];
        const documents: Record<string, string> = {};
        let usedChars = 0;
        for (const pkg of playbookInputs) {
          documents[pkg.id] = pkg.skillText;
          documents[`skills.${pkg.id}`] = pkg.skillText;
          const pkgLimit = pkg.budgetChars ?? maxSkillChars;
          const text = pkg.skillText.length > pkgLimit ? `${pkg.skillText.slice(0, pkgLimit).trimEnd()}\n…` : pkg.skillText;
          const block = `## Package: ${pkg.id}\n${text}`;
          if (usedChars + block.length > maxSkillChars && skillBlocks.length > 0) {
            warnings.push(`Omitted SKILL.md for package "${pkg.id}" due to context budget (${maxSkillChars} chars).`);
            continue;
          }
          skillBlocks.push(block);
          inlined.push(pkg.id);
          usedChars += block.length + 2;
        }
        return { text: skillBlocks.join('\n\n'), inlined, disclosed: [] as string[], documents, warnings: [] as string[] };
      })()
    : discloseSkillPlaybooks(playbookInputs, {
        maxTotalChars: maxSkillChars,
        inlineBudgetChars: options.inlineSkillChars ?? maxSkillChars,
        mode: disclosureMode === 'listing-only' ? 'listing-only' : 'budgeted',
      });
  warnings.push(...disclosure.warnings);

  const providedCapabilities = [...new Set(resolvedOrder.flatMap((p) => p.meta.provides ?? []))].sort();
  return {
    domainRoot: root,
    ...(options.domain ? { domain: options.domain } : {}),
    mounted: resolvedOrder,
    mountedNames: resolvedOrder.map((p) => p.id),
    combinedSkillText: disclosure.text,
    skillDisclosure: {
      inlined: disclosure.inlined,
      disclosed: disclosure.disclosed,
      documents: disclosure.documents,
    },
    kbEntries: mergedKbEntries,
    compiled: {
      compiledDecisions: mergedCompiledDecisions,
      decisionArtifacts: mergedDecisionArtifacts,
      crispFastPaths: mergedCrisp,
      experienceKb: buildExperienceKbSource(mergedKbEntries, {
        domain: options.domain,
        activePackages: mountedContext.packages,
        projectRoot: root,
      }),
      counts: {
        decisions: mergedDecisionArtifacts.size,
        crispFastPaths: mergedCrisp.size,
        kbEntries: mergedKbEntries.length,
      },
      warnings: [...compiledWarnings, ...warnings],
    },
    nlFiles: resolvedOrder.flatMap((p) => p.nlFiles),
    tsFiles: resolvedOrder.flatMap((p) => p.tsFiles),
    providedCapabilities,
    conflicts,
    warnings,
  };
}

export function capabilityGraphPath(rootDir: string): string {
  return join(resolve(rootDir), CAPABILITY_GRAPH_RELATIVE_PATH);
}

export function createEmptyCapabilityGraph(): CapabilityGraph {
  return {
    schema: CAPABILITY_GRAPH_SCHEMA,
    updatedAt: new Date().toISOString(),
    capabilities: {},
  };
}

export function loadCapabilityGraph(rootDir: string): CapabilityGraph {
  const path = capabilityGraphPath(rootDir);
  if (!existsSync(path)) return createEmptyCapabilityGraph();
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<CapabilityGraph>;
  if (parsed.schema !== CAPABILITY_GRAPH_SCHEMA || !parsed.capabilities || typeof parsed.capabilities !== 'object') {
    throw new Error(`Invalid capability graph at ${path}`);
  }
  return {
    schema: CAPABILITY_GRAPH_SCHEMA,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    capabilities: { ...parsed.capabilities },
  };
}

export function saveCapabilityGraph(rootDir: string, graph: CapabilityGraph): string {
  const path = capabilityGraphPath(rootDir);
  mkdirSync(join(resolve(rootDir), '.natlang', 'capabilities'), { recursive: true });
  const next: CapabilityGraph = {
    ...graph,
    schema: CAPABILITY_GRAPH_SCHEMA,
    updatedAt: new Date().toISOString(),
  };
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  renameSync(tmp, path);
  return path;
}

/** Record an observed outcome into the live Capability Map (creates the capability entry if new). */
export function recordCapabilityObservation(graph: CapabilityGraph, obs: CapabilityObservation): CapabilityContract {
  const now = new Date().toISOString();
  const existing = graph.capabilities[obs.id] ?? {
    id: obs.id,
    goal: obs.goal ?? obs.id,
    prerequisites: [],
    implementations: [],
    environments: [],
    availableCount: 0,
    attempts: 0,
    completedCount: 0,
    passes: 0,
    frontierAssists: 0,
    criticalFailures: 0,
    compiledHits: 0,
    totalTurns: 0,
    totalTokens: 0,
    verifiedSourceGroups: [],
    conflicts: [],
    knownFailureModes: [],
    updatedAt: now,
  };

  existing.availableCount = (existing.availableCount ?? 0) + 1;
  if (obs.goal && existing.goal === existing.id) existing.goal = obs.goal;
  if (obs.implementation && !existing.implementations.includes(obs.implementation)) {
    existing.implementations.push(obs.implementation);
  }
  if (obs.environment && !existing.environments.includes(obs.environment)) {
    existing.environments.push(obs.environment);
  }
  if (obs.conflictWith && !existing.conflicts.includes(obs.conflictWith)) {
    existing.conflicts.push(obs.conflictWith);
  }

  // Only credit or penalize pass/failure/cost when the capability was actually invoked/exercised.
  if (!obs.availableOnly) {
    existing.attempts += 1;
    if (obs.completed ?? obs.passed) existing.completedCount = (existing.completedCount ?? 0) + 1;
    if (obs.passed) existing.passes += 1;
    if (obs.frontierAssisted) existing.frontierAssists += 1;
    if (obs.criticalFailure) existing.criticalFailures += 1;
    if (obs.compiledHit) existing.compiledHits += 1;
    if (typeof obs.turns === 'number' && Number.isFinite(obs.turns)) existing.totalTurns += Math.max(0, obs.turns);
    if (typeof obs.tokens === 'number' && Number.isFinite(obs.tokens)) existing.totalTokens += Math.max(0, obs.tokens);
    if (obs.passed && obs.sourceGroup && !existing.verifiedSourceGroups.includes(obs.sourceGroup)) {
      existing.verifiedSourceGroups.push(obs.sourceGroup);
    }
    if (obs.failureMode && !existing.knownFailureModes.includes(obs.failureMode)) {
      existing.knownFailureModes.push(obs.failureMode);
      if (existing.knownFailureModes.length > 20) existing.knownFailureModes.shift();
    }
  }
  existing.updatedAt = now;
  graph.capabilities[obs.id] = existing;
  graph.updatedAt = now;
  return existing;
}

export type WeakCapabilitySummary = {
  id: string;
  goal: string;
  attempts: number;
  passRate: number;
  frontierAssistRate: number;
  criticalFailures: number;
  verifiedSourceGroups: number;
  /** Higher means more valuable to tinker on or practice next. */
  practicePriority: number;
};

/** Rank capabilities where targeted tinkering or practice has the highest payoff. */
export function rankWeakCapabilities(graph: CapabilityGraph): WeakCapabilitySummary[] {
  const summaries: WeakCapabilitySummary[] = [];
  for (const cap of Object.values(graph.capabilities)) {
    const attempts = Math.max(1, cap.attempts);
    const passRate = cap.passes / attempts;
    const frontierAssistRate = cap.frontierAssists / attempts;
    const failurePressure = 1 - passRate;
    const frequencyWeight = Math.log2(1 + cap.attempts);
    const criticalBoost = cap.criticalFailures > 0 ? 2.5 : 0;
    const practicePriority =
      Math.round(((failurePressure * 2 + frontierAssistRate + criticalBoost) * frequencyWeight) * 1000) / 1000;
    summaries.push({
      id: cap.id,
      goal: cap.goal,
      attempts: cap.attempts,
      passRate: Math.round(passRate * 1000) / 1000,
      frontierAssistRate: Math.round(frontierAssistRate * 1000) / 1000,
      criticalFailures: cap.criticalFailures,
      verifiedSourceGroups: cap.verifiedSourceGroups.length,
      practicePriority,
    });
  }
  return summaries.sort((a, b) => b.practicePriority - a.practicePriority || a.id.localeCompare(b.id));
}
