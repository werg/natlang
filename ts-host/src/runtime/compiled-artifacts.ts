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
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { fingerprint } from '../adaptation/identity.js';
import type { DecisionCalibration } from '../adaptation/weights/manifest.js';
import { checkConstrainedSource } from '../compiler/policy.js';
import {
  entryMatchesSite,
  loadProjectKb,
  loadProjectKbFromFiles,
  retrieveFromProjectKbEntries,
  type ProjectKbEntry,
} from '../memory/project-kb.js';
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

function siteAliases(siteId: string): string[] {
  const out = new Set<string>();
  const trimmed = siteId.trim();
  if (!trimmed) return [];
  out.add(trimmed);
  const noExt = trimmed.replace(/\.nl$/, '');
  out.add(noExt);
  if (!trimmed.endsWith('.nl') && !trimmed.includes('::')) out.add(`${noExt}.nl`);
  const parts = trimmed.split('::');
  if (parts.length >= 2) {
    const mid = parts[1]!;
    out.add(mid);
    out.add(mid.replace(/\.nl$/, ''));
    const stem = mid.replace(/\.nl$/, '').split('/').pop();
    if (stem) out.add(stem);
  }
  const base = noExt.split('/').pop();
  if (base) out.add(base);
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
  const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
  const sandbox = vm.createContext({ exports: moduleObj.exports, module: moduleObj });
  try {
    const script = new vm.Script(transpiled.outputText, { filename: `${safeSite}.js` });
    script.runInContext(sandbox, { timeout: 500 });
  } catch (err) {
    return { ok: false, reason: `failed to initialize: ${err instanceof Error ? err.message : String(err)}` };
  }
  const exp = moduleObj.exports;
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
      return retrieveFromProjectKbEntries(eligible, {
        query: query.queryText,
        scopes,
        domain: context.domain,
        activePackages: context.activePackages,
        repoSha: context.repoSha,
        excludeTasks: context.excludeTasks,
        excludeSourceGroups: context.excludeSourceGroups,
        topK: query.topK ?? 4,
      });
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
        const sourceCode = files[modRel] ?? files[manifest.modulePath];
        if (typeof sourceCode !== 'string') {
          warnings.push(`crisp fast-path module missing for ${normalized}: ${modRel}`);
          continue;
        }
        if (fingerprint(sourceCode) !== manifest.sourceDigest) {
          warnings.push(`crisp fast-path digest mismatch for ${normalized}; re-verify with \`natlang compile crisp\``);
          continue;
        }
        const loaded = instantiateCrispFastPathSource(manifest.siteId, sourceCode, manifest.exportName);
        if (!loaded.ok) {
          warnings.push(`crisp fast-path ${normalized} failed to load: ${loaded.reason}`);
          continue;
        }
        crispCount++;
        const entry: CompiledCrispFastPath = {
          siteId: manifest.siteId,
          digest: manifest.digest ?? manifest.sourceDigest,
          sourceDigest: manifest.sourceDigest,
          fn: loaded.fn,
        };
        for (const alias of siteAliases(manifest.siteId)) {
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
      files[`.natlang/compiled/crisp/${entry}`] = readFileSync(join(crispDir, entry), 'utf8');
    }
  }

  const loaded = loadCompiledArtifactsFromFiles(files);

  try {
    const kb = loadProjectKb(root);
    if (kb?.entries.length) {
      loaded.experienceKb = buildExperienceKbSource(kb.entries);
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
