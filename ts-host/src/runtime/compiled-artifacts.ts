/**
 * Unified discovery, verification, and loading of project-local compiled artifacts and KB:
 *   - `.natlang/compiled/decisions/*.json`  (`natlang.decision-compiled/1` calibrated decision heads)
 *   - `.natlang/compiled/crisp/*.json` + `.ts` (`natlang.crisp-fast-path/1` 0-FP verified TypeScript fast paths)
 *   - `.natlang/kb/store.json` (`natlang.project-kb/1` scoped Layer-1 experience memory)
 *
 * Shared by ordinary `natlang run` / `natlangRuntime()` (`configured-runtime.ts`) and the
 * in-NatLang Supervisor Workbench (`live-supervisor.ts`) so every promoted optimization
 * executes identically in development and production.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { fingerprint } from '../adaptation/identity.js';
import type { DecisionCalibration } from '../adaptation/weights/manifest.js';
import { checkConstrainedSource } from '../compiler/policy.js';
import { compiledFastPathKey, nlSourceRevision, normalizeArtifactPath } from './source-path.js';
export { compiledFastPathKey, nlSourceRevision, normalizeArtifactPath };
import {
  entryMatchesSite,
  loadProjectKb,
  loadProjectKbFromFiles,
  resolveProjectKbEmbeddingConfig,
  retrieveFromProjectKbEntries,
  retrieveFromProjectKbEntriesAsync,
  type ProjectKbEmbeddingConfig,
  type ProjectKbEntry,
} from '../memory/project-kb.js';
import {
  isLatticeKbConfiguredOrMaybeLive,
  type LatticeKbConfig,
} from '../memory/lattice-sidecar-client.js';
import type { ExperienceScope } from '../memory/experience-kb.js';
import type { CrispFastPathFn } from '../tune/crisp-promote.js';
import { COMPILED_DECISION_SCHEMA, type CompiledDecisionArtifact } from '../tune/decision-compile.js';
import type { CompiledCrispFastPath, ExperienceKbSource } from './runtime.js';

export const CRISP_FAST_PATH_SCHEMA = 'natlang.crisp-fast-path/1' as const;

export type CompiledCrispManifest = {
  schema: typeof CRISP_FAST_PATH_SCHEMA;
  siteId: string;
  modulePath: string;
  exportName?: string;
  sourceDigest: string;
  digest: string;
  /** Full repo/program-relative path of the target `.nl` function (e.g. `a/classify.nl`). */
  targetPath?: string;
  /** 16-char `hexDigest(nlSource).slice(0, 16)` revision of the target `.nl` function when compiled. */
  targetRevision?: string;
  /** Full `fingerprint(nlSource)` content hash of the target `.nl` function when compiled. */
  targetSourceDigest?: string;
  partitionScope?: string;
  devFit?: { total: number; hits: number; correctHits: number; falsePositives: number; errors: number; coverage: number };
  devCanary?: { total: number; hits: number; correctHits: number; falsePositives: number; errors: number; coverage: number };
  verification?: { promoted: boolean; reason: string };
};

export type ProjectCompiledInspection = {
  decisions: Array<{
    siteId: string;
    path: string;
    temperature: number;
    fastThreshold: number;
    labels: string[];
    sampleCount?: number;
  }>;
  crispFastPaths: Array<{
    siteId: string;
    manifestPath: string;
    modulePath: string;
    digest: string;
    sourceDigest: string;
    valid: boolean;
    reason?: string;
    devCoverage?: number;
    canaryCoverage?: number;
  }>;
  kb: {
    present: boolean;
    entryCount: number;
    byScope: Record<string, number>;
  };
};

export type LoadedProjectCompiledArtifacts = {
  compiledDecisions: Map<string, DecisionCalibration>;
  decisionArtifacts: Map<string, CompiledDecisionArtifact>;
  crispFastPaths: Map<string, CompiledCrispFastPath>;
  experienceKb?: ExperienceKbSource;
  counts: {
    decisions: number;
    crispFastPaths: number;
    kbEntries: number;
  };
  warnings: string[];
};

/**
 * Stamp the target `.nl` function's repo-relative path and content hashes onto a persisted crisp manifest
 * on disk so edits to the `.nl` source immediately invalidate the compiled fast path and sibling filenames
 * in different directories (`a/classify.nl` vs `b/classify.nl`) can never collide.
 */
export function stampCrispManifestTarget(
  projectRoot: string,
  manifestRelPath: string,
  targetNlRelPath: string,
): { targetPath: string; targetRevision: string; targetSourceDigest: string } | null {
  const root = resolve(projectRoot);
  const targetPath = normalizeArtifactPath(targetNlRelPath, root);
  const nlAbs = resolve(root, targetPath);
  const manifestAbs = resolve(root, manifestRelPath);
  if (!existsSync(nlAbs) || !existsSync(manifestAbs)) return null;
  const nlText = readFileSync(nlAbs, 'utf8');
  const targetRevision = nlSourceRevision(nlText);
  const targetSourceDigest = fingerprint(nlText);
  const parsed = JSON.parse(readFileSync(manifestAbs, 'utf8')) as Record<string, unknown>;
  parsed.targetPath = targetPath;
  parsed.targetRevision = targetRevision;
  parsed.targetSourceDigest = targetSourceDigest;
  writeFileSync(manifestAbs, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
  return { targetPath, targetRevision, targetSourceDigest };
}

/**
 * Compute non-colliding lookup aliases for a compiled artifact `siteId`.
 * Path-qualified sites (e.g. `a/classify.nl`) NEVER emit bare basename aliases (`classify` / `classify.nl`),
 * preventing `b/classify.nl` from ever colliding with `a/classify.nl`.
 */
function siteAliases(siteId: string): string[] {
  const out = new Set<string>();
  const trimmed = normalizeArtifactPath(siteId);
  if (!trimmed) return [];
  out.add(trimmed);
  const noExt = trimmed.replace(/\.nl$/, '');
  out.add(noExt);
  if (!trimmed.endsWith('.nl') && !trimmed.includes('::')) out.add(`${noExt}.nl`);
  if (!trimmed.includes('::')) {
    out.add(`nl:${trimmed.endsWith('.nl') ? trimmed : `${noExt}.nl`}`);
  }
  const parts = trimmed.split('::');
  if (parts.length >= 2) {
    const mid = normalizeArtifactPath(parts[1]!);
    if (mid) {
      out.add(mid);
      const midNoExt = mid.replace(/\.nl$/, '');
      out.add(midNoExt);
      if (!mid.endsWith('.nl')) out.add(`${midNoExt}.nl`);
      out.add(`nl:${mid.endsWith('.nl') ? mid : `${midNoExt}.nl`}`);
    }
  }
  return [...out];
}

function decisionCalibrationOf(artifact: CompiledDecisionArtifact): DecisionCalibration {
  return {
    temperature: artifact.temperature,
    fastThreshold: artifact.fastThreshold,
    ...(artifact.riskThresholds ? { riskThresholds: artifact.riskThresholds } : {}),
    labels: [...artifact.labels],
  };
}

function isValidDecisionArtifact(raw: unknown): raw is CompiledDecisionArtifact {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const parsed = raw as Partial<CompiledDecisionArtifact>;
  return (
    parsed.schema === COMPILED_DECISION_SCHEMA
    && typeof parsed.siteId === 'string'
    && parsed.siteId.trim().length > 0
    && Array.isArray(parsed.labels)
    && parsed.labels.length >= 2
    && typeof parsed.temperature === 'number'
    && Number.isFinite(parsed.temperature)
    && parsed.temperature > 0
    && typeof parsed.fastThreshold === 'number'
    && Number.isFinite(parsed.fastThreshold)
  );
}

/** Compile and instantiate a verified constrained-TypeScript crisp fast-path module inside a bounded VM sandbox. */
export function instantiateCrispFastPathSource(
  siteId: string,
  sourceCode: string,
  preferredExport?: string,
): { ok: true; fn: CrispFastPathFn<unknown[], unknown>; exportName: string } | { ok: false; reason: string } {
  if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
    return { ok: false, reason: 'crisp fast-path source is empty' };
  }
  const safeSite = siteId.replace(/[^A-Za-z0-9_.-]/g, '_');
  const sf = ts.createSourceFile(`${safeSite}.ts`, sourceCode, ts.ScriptTarget.ES2022, true);
  const constrainedIssues = checkConstrainedSource(sf);
  if (constrainedIssues.length) {
    return {
      ok: false,
      reason: `violates constrained source policy: ${constrainedIssues.map((i) => i.message).join('; ')}`,
    };
  }
  const transpiled = ts.transpileModule(sourceCode, {
    fileName: `${safeSite}.ts`,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true,
    },
  });
  const errors = (transpiled.diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) {
    const msgs = errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')).join('; ');
    return { ok: false, reason: `TypeScript compilation failed: ${msgs}` };
  }
  const exportsObj = Object.create(null) as Record<string, unknown>;
  const moduleObj = Object.assign(Object.create(null) as { exports: Record<string, unknown> }, { exports: exportsObj });
  const sandboxBase = Object.assign(Object.create(null) as Record<string, unknown>, {
    exports: exportsObj,
    module: moduleObj,
  });
  const sandbox = vm.createContext(sandboxBase, {
    codeGeneration: { strings: false, wasm: false },
  });
  try {
    const script = new vm.Script(transpiled.outputText, { filename: `${safeSite}.js` });
    script.runInContext(sandbox, { timeout: 500 });
  } catch (err) {
    return { ok: false, reason: `failed to initialize: ${err instanceof Error ? err.message : String(err)}` };
  }
  const exp = moduleObj.exports;
  if (typeof exp === 'function') {
    return { ok: true, fn: exp as unknown as CrispFastPathFn<unknown[], unknown>, exportName: 'default' };
  }
  if (!exp || typeof exp !== 'object') {
    return { ok: false, reason: `module does not export a callable function for "${siteId}"` };
  }
  const candidates = [preferredExport, siteId, 'default', 'fastPath'].filter((v): v is string => !!v);
  for (const name of candidates) {
    if (typeof exp[name] === 'function') {
      return { ok: true, fn: exp[name] as CrispFastPathFn<unknown[], unknown>, exportName: name };
    }
  }
  const exportedFns = Object.entries(exp).filter(([, v]) => typeof v === 'function');
  if (exportedFns.length === 1) {
    return { ok: true, fn: exportedFns[0]![1] as CrispFastPathFn<unknown[], unknown>, exportName: exportedFns[0]![0] };
  }
  return { ok: false, reason: `module does not export a callable function for "${siteId}"` };
}

export type ExperienceKbContextFilter = {
  domain?: string;
  activePackages?: readonly string[];
  repoSha?: string;
  excludeTasks?: readonly string[];
  excludeSourceGroups?: readonly string[];
  embedding?: ProjectKbEmbeddingConfig;
  lattice?: LatticeKbConfig;
  projectRoot?: string;
  namespace?: string;
};

export function buildExperienceKbSource(
  entries: readonly ProjectKbEntry[],
  context: ExperienceKbContextFilter = {},
): ExperienceKbSource | undefined {
  if (!entries.length) return undefined;
  return {
    retrieve(query) {
      const eligible = entries.filter((entry) =>
        entryMatchesSite(entry, { siteId: query.siteId, name: query.name, source: query.source }),
      );
      if (!eligible.length) return [];
      const scopes = query.scopes?.length ? (query.scopes as ExperienceScope[]) : undefined;
      const retrieveOpts = {
        query: query.queryText,
        scopes,
        domain: context.domain,
        activePackages: context.activePackages,
        repoSha: context.repoSha,
        excludeTasks: context.excludeTasks,
        excludeSourceGroups: context.excludeSourceGroups,
        topK: query.topK ?? 4,
        ...(context.embedding ? { embedding: context.embedding } : {}),
        ...(context.lattice ? { lattice: context.lattice } : {}),
        ...(context.projectRoot ? { projectRoot: context.projectRoot } : {}),
        ...(context.namespace ? { namespace: context.namespace } : {}),
      };
      if (isLatticeKbConfiguredOrMaybeLive(context.lattice) || resolveProjectKbEmbeddingConfig(context.embedding)) {
        return retrieveFromProjectKbEntriesAsync(eligible, retrieveOpts).then((res) => res.hits);
      }
      return retrieveFromProjectKbEntries(eligible, retrieveOpts);
    },
  };
}

/** Load compiled decisions, verified crisp fast paths, and optional KB from an in-memory project file map. */
export function loadCompiledArtifactsFromFiles(
  files: Readonly<Record<string, string>>,
): LoadedProjectCompiledArtifacts {
  const compiledDecisions = new Map<string, DecisionCalibration>();
  const decisionArtifacts = new Map<string, CompiledDecisionArtifact>();
  const crispFastPaths = new Map<string, CompiledCrispFastPath>();
  const warnings: string[] = [];
  let decisionCount = 0;
  let crispCount = 0;

  // Normalize file lookup map once so `.nl` target sources can be resolved reliably.
  const normalizedFiles = new Map<string, string>();
  for (const [relPath, text] of Object.entries(files)) {
    normalizedFiles.set(normalizeArtifactPath(relPath), text);
  }

  for (const [relPath, text] of Object.entries(files)) {
    const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.startsWith('.natlang/compiled/decisions/') && normalized.endsWith('.json')) {
      try {
        const parsed = JSON.parse(text);
        if (!isValidDecisionArtifact(parsed)) {
          warnings.push(`ignored invalid compiled decision artifact ${normalized}`);
          continue;
        }
        decisionCount++;
        const cal = decisionCalibrationOf(parsed);
        for (const alias of siteAliases(parsed.siteId)) {
          compiledDecisions.set(alias, cal);
          decisionArtifacts.set(alias, parsed);
        }
      } catch (err) {
        warnings.push(`failed to parse ${normalized}: ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }

    if (normalized.startsWith('.natlang/compiled/crisp/') && normalized.endsWith('.json')) {
      try {
        const manifest = JSON.parse(text) as Partial<CompiledCrispManifest>;
        if (
          manifest.schema !== CRISP_FAST_PATH_SCHEMA
          || typeof manifest.siteId !== 'string'
          || typeof manifest.modulePath !== 'string'
          || typeof manifest.sourceDigest !== 'string'
          || manifest.verification?.promoted !== true
        ) {
          warnings.push(`ignored unverified crisp manifest ${normalized}`);
          continue;
        }
        const modRel = manifest.modulePath.replace(/\\/g, '/').replace(/^\/+/, '');
        const sourceCode = files[modRel] ?? files[manifest.modulePath] ?? normalizedFiles.get(normalizeArtifactPath(modRel));
        if (typeof sourceCode !== 'string') {
          warnings.push(`crisp fast-path module missing for ${normalized}: ${modRel}`);
          continue;
        }
        if (fingerprint(sourceCode) !== manifest.sourceDigest) {
          warnings.push(`crisp fast-path digest mismatch for ${normalized}; re-verify with \`natlang compile crisp\``);
          continue;
        }
        const rawTarget = manifest.targetPath ?? manifest.siteId;
        const normTarget = normalizeArtifactPath(rawTarget);
        const candidateNlPath = normTarget.endsWith('.nl') ? normTarget : `${normTarget}.nl`;
        const targetNlText = normalizedFiles.get(candidateNlPath);
        if (manifest.targetSourceDigest !== undefined || manifest.targetRevision !== undefined) {
          if (typeof targetNlText !== 'string') {
            warnings.push(`crisp fast-path target .nl file missing for ${normalized}: ${candidateNlPath}`);
            continue;
          }
          if (manifest.targetSourceDigest && fingerprint(targetNlText) !== manifest.targetSourceDigest) {
            warnings.push(`crisp fast-path stale for ${candidateNlPath}: target .nl source changed; re-verify with \`natlang compile crisp\``);
            continue;
          }
          if (manifest.targetRevision && nlSourceRevision(targetNlText) !== manifest.targetRevision) {
            warnings.push(`crisp fast-path stale for ${candidateNlPath}: target .nl revision changed; re-verify with \`natlang compile crisp\``);
            continue;
          }
        }
        const loaded = instantiateCrispFastPathSource(manifest.siteId, sourceCode, manifest.exportName);
        if (!loaded.ok) {
          warnings.push(`crisp fast-path ${normalized} failed to load: ${loaded.reason}`);
          continue;
        }
        crispCount++;
        const resolvedTargetPath = manifest.targetPath
          ? normalizeArtifactPath(manifest.targetPath)
          : (typeof targetNlText === 'string' ? candidateNlPath : (normTarget.includes('/') ? candidateNlPath : undefined));
        const resolvedTargetRevision =
          manifest.targetRevision ?? (manifest.targetSourceDigest && typeof targetNlText === 'string' ? nlSourceRevision(targetNlText) : undefined);
        const entry: CompiledCrispFastPath = {
          siteId: manifest.siteId,
          digest: manifest.digest ?? manifest.sourceDigest,
          sourceDigest: manifest.sourceDigest,
          ...(resolvedTargetPath ? { targetPath: resolvedTargetPath } : {}),
          ...(resolvedTargetRevision ? { targetRevision: resolvedTargetRevision } : {}),
          ...(manifest.targetSourceDigest ? { targetSourceDigest: manifest.targetSourceDigest } : {}),
          fn: loaded.fn,
        };
        if (resolvedTargetPath && resolvedTargetRevision) {
          crispFastPaths.set(compiledFastPathKey(resolvedTargetPath, resolvedTargetRevision), entry);
        }
        const keySource = resolvedTargetPath ?? manifest.siteId;
        for (const alias of siteAliases(keySource)) {
          crispFastPaths.set(alias, entry);
        }
      } catch (err) {
        warnings.push(`failed to load crisp manifest ${normalized}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  let kbEntries: ProjectKbEntry[] = [];
  try {
    kbEntries = loadProjectKbFromFiles(files)?.entries ?? [];
  } catch (err) {
    warnings.push(`failed to load project KB: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    compiledDecisions,
    decisionArtifacts,
    crispFastPaths,
    experienceKb: buildExperienceKbSource(kbEntries),
    counts: {
      decisions: decisionCount,
      crispFastPaths: crispCount,
      kbEntries: kbEntries.length,
    },
    warnings,
  };
}

/** Load compiled decisions, verified crisp fast paths, and local KB directly from a project directory on disk. */
export function loadProjectCompiledArtifacts(projectRoot: string): LoadedProjectCompiledArtifacts {
  const root = resolve(projectRoot);
  const files: Record<string, string> = {};

  const decisionsDir = join(root, '.natlang', 'compiled', 'decisions');
  if (existsSync(decisionsDir)) {
    for (const entry of readdirSync(decisionsDir).sort()) {
      if (!entry.endsWith('.json')) continue;
      files[`.natlang/compiled/decisions/${entry}`] = readFileSync(join(decisionsDir, entry), 'utf8');
    }
  }

  const crispDir = join(root, '.natlang', 'compiled', 'crisp');
  if (existsSync(crispDir)) {
    for (const entry of readdirSync(crispDir).sort()) {
      if (!entry.endsWith('.json') && !entry.endsWith('.ts')) continue;
      const content = readFileSync(join(crispDir, entry), 'utf8');
      files[`.natlang/compiled/crisp/${entry}`] = content;
      if (entry.endsWith('.json')) {
        try {
          const manifest = JSON.parse(content) as Partial<CompiledCrispManifest>;
          const rawTarget = manifest.targetPath ?? manifest.siteId;
          if (typeof rawTarget === 'string' && rawTarget.trim()) {
            const normTarget = normalizeArtifactPath(rawTarget, root);
            const candidateNl = normTarget.endsWith('.nl') ? normTarget : `${normTarget}.nl`;
            const nlAbs = resolve(root, candidateNl);
            const relCheck = relative(root, nlAbs);
            if (!relCheck.startsWith('..') && !isAbsolute(relCheck) && existsSync(nlAbs)) {
              files[candidateNl] = readFileSync(nlAbs, 'utf8');
            }
          }
        } catch {
          // Leave malformed JSON for loadCompiledArtifactsFromFiles warning path.
        }
      }
    }
  }

  const loaded = loadCompiledArtifactsFromFiles(files);

  try {
    const kb = loadProjectKb(root);
    if (kb?.entries.length) {
      loaded.experienceKb = buildExperienceKbSource(kb.entries, { projectRoot: root });
      loaded.counts.kbEntries = kb.entries.length;
    }
  } catch (err) {
    loaded.warnings.push(`failed to load project KB: ${err instanceof Error ? err.message : String(err)}`);
  }

  return loaded;
}

/** Inspect project-local compiled artifacts and KB metadata without executing any compiled code. */
export function inspectProjectCompiledArtifacts(projectRoot: string): ProjectCompiledInspection {
  const root = resolve(projectRoot);
  const decisions: ProjectCompiledInspection['decisions'] = [];
  const crispFastPaths: ProjectCompiledInspection['crispFastPaths'] = [];

  const decisionsDir = join(root, '.natlang', 'compiled', 'decisions');
  if (existsSync(decisionsDir)) {
    for (const entry of readdirSync(decisionsDir).sort()) {
      if (!entry.endsWith('.json')) continue;
      const rel = `.natlang/compiled/decisions/${entry}`;
      try {
        const parsed = JSON.parse(readFileSync(join(decisionsDir, entry), 'utf8'));
        if (!isValidDecisionArtifact(parsed)) continue;
        decisions.push({
          siteId: parsed.siteId,
          path: rel,
          temperature: parsed.temperature,
          fastThreshold: parsed.fastThreshold,
          labels: [...parsed.labels],
          ...(parsed.devMetrics?.sampleCount !== undefined ? { sampleCount: parsed.devMetrics.sampleCount } : {}),
        });
      } catch {
        // Ignore malformed files during inspection; load reports them as warnings.
      }
    }
  }

  const crispDir = join(root, '.natlang', 'compiled', 'crisp');
  if (existsSync(crispDir)) {
    for (const entry of readdirSync(crispDir).sort()) {
      if (!entry.endsWith('.json')) continue;
      const rel = `.natlang/compiled/crisp/${entry}`;
      try {
        const manifest = JSON.parse(readFileSync(join(crispDir, entry), 'utf8')) as Partial<CompiledCrispManifest>;
        if (manifest.schema !== CRISP_FAST_PATH_SCHEMA || typeof manifest.siteId !== 'string') continue;
        const modRel = manifest.modulePath ?? `.natlang/compiled/crisp/${basename(entry, '.json')}.ts`;
        const modAbs = resolve(root, modRel);
        let valid = false;
        let reason: string | undefined;
        if (manifest.verification?.promoted !== true) {
          reason = 'not promoted';
        } else if (!existsSync(modAbs)) {
          reason = `missing module ${modRel}`;
        } else {
          const code = readFileSync(modAbs, 'utf8');
          if (fingerprint(code) !== manifest.sourceDigest) {
            reason = 'source digest mismatch';
          } else if (manifest.targetSourceDigest !== undefined || manifest.targetRevision !== undefined) {
            const rawTarget = manifest.targetPath ?? manifest.siteId;
            const normTarget = normalizeArtifactPath(rawTarget, root);
            const candidateNl = normTarget.endsWith('.nl') ? normTarget : `${normTarget}.nl`;
            const nlAbs = resolve(root, candidateNl);
            if (!existsSync(nlAbs)) {
              reason = `missing target .nl file ${candidateNl}`;
            } else {
              const nlText = readFileSync(nlAbs, 'utf8');
              if (manifest.targetSourceDigest && fingerprint(nlText) !== manifest.targetSourceDigest) {
                reason = `target .nl source changed (${candidateNl})`;
              } else if (manifest.targetRevision && nlSourceRevision(nlText) !== manifest.targetRevision) {
                reason = `target .nl revision changed (${candidateNl})`;
              } else {
                valid = true;
              }
            }
          } else {
            valid = true;
          }
        }
        crispFastPaths.push({
          siteId: manifest.siteId,
          manifestPath: rel,
          modulePath: modRel,
          digest: manifest.digest ?? '',
          sourceDigest: manifest.sourceDigest ?? '',
          valid,
          ...(reason ? { reason } : {}),
          ...(manifest.devFit?.coverage !== undefined ? { devCoverage: manifest.devFit.coverage } : {}),
          ...(manifest.devCanary?.coverage !== undefined ? { canaryCoverage: manifest.devCanary.coverage } : {}),
        });
      } catch {
        // Skip unreadable manifests.
      }
    }
  }

  const byScope: Record<string, number> = {};
  let kbPresent = false;
  let entryCount = 0;
  try {
    const kb = loadProjectKb(root);
    if (kb) {
      kbPresent = true;
      entryCount = kb.entries.length;
      for (const entry of kb.entries) {
        const prefix = entry.scope.includes(':') ? entry.scope.slice(0, entry.scope.indexOf(':') + 1) : entry.scope;
        const key = entry.scope === 'natlang:global' ? 'natlang:global' : `${prefix}*`;
        byScope[key] = (byScope[key] ?? 0) + 1;
      }
    }
  } catch {
    // Keep defaults on parse error.
  }

  return {
    decisions,
    crispFastPaths,
    kb: { present: kbPresent, entryCount, byScope },
  };
}

/** Remove project-local compiled artifacts (decisions and/or crisp fast paths). */
export function clearProjectCompiledArtifacts(
  projectRoot: string,
  options: { kind?: 'all' | 'decisions' | 'crisp'; siteId?: string } = {},
): { removed: string[] } {
  const root = resolve(projectRoot);
  const kind = options.kind ?? 'all';
  const removed: string[] = [];
  const safeFilter = options.siteId ? options.siteId.replace(/[^A-Za-z0-9_.-]/g, '_') : undefined;

  if (kind === 'all' || kind === 'decisions') {
    const dir = join(root, '.natlang', 'compiled', 'decisions');
    if (existsSync(dir)) {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith('.json')) continue;
        if (safeFilter && basename(file, '.json') !== safeFilter) continue;
        rmSync(join(dir, file), { force: true });
        removed.push(`.natlang/compiled/decisions/${file}`);
      }
    }
  }
  if (kind === 'all' || kind === 'crisp') {
    const dir = join(root, '.natlang', 'compiled', 'crisp');
    if (existsSync(dir)) {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith('.json') && !file.endsWith('.ts')) continue;
        const stem = file.endsWith('.json') ? basename(file, '.json') : basename(file, '.ts');
        if (safeFilter && stem !== safeFilter) continue;
        rmSync(join(dir, file), { force: true });
        removed.push(`.natlang/compiled/crisp/${file}`);
      }
    }
  }

  return { removed };
}
