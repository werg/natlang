/**
 * Unified supervision & administration CLI verbs:
 *   - `natlang kb [list|retrieve|add|curate|remove|rollback|graduate] ...`
 *   - `natlang compile [status|decisions|crisp|clear] ...`
 *   - `natlang diagnose [DIR_OR_SUITE] ...`
 *   - `natlang supervise [DIR_OR_SUITE] ...`
 *
 * Every verb works directly on ordinary NatLang projects (`examples.json` + `natlang.json`)
 * as well as custom evaluation suites, with zero Neuralese dependency for Layer-1 operations
 * and clean opt-in bridges to Layer-2 native tuning / KB overlays.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fingerprint } from '../adaptation/identity.js';
import { currentRelease, tuneStatus } from '../adaptation/weights/release.js';
import { readExamples, type SavedExample } from '../calls/examples.js';
import { buildProject } from '../compiler/node-project.js';
import { formatDiagnostics } from '../compiler/project.js';
import { configuredDecisionModel } from '../configured-runtime.js';
import { loadEvaluationTarget } from '../evaluation/project-suite.js';
import { preflightEvaluation } from '../evaluation/runner.js';
import { parseFusionSettings } from '../fusion/settings.js';
import { createResolvedModelSession, executorIdentityForChoice, loadModelConfiguration, sessionDriver } from '../model/index.js';
import { Folder } from '../native/scoped-fs.js';
import { loadExclusionIds } from '../evolution/index.js';
import type { ExperienceScope } from '../memory/experience-kb.js';
import { PROJECT_KB_RELATIVE_PATH, type ProjectKbEntry, type ProjectKbKind } from '../memory/project-kb.js';
import { openUnifiedMemory } from '../memory/unified-store.js';
import { adapt } from '../optimization/campaign.js';
import { diagnoseCausal, probeLocalWeaknesses } from '../optimization/causal.js';
import { compileAndPersistDecisionArtifact, verifyAndPersistCrispFastPath } from '../optimization/hot-rebuild.js';
import { runLiveSupervisorOnApp } from '../optimization/live-supervisor.js';
import { createBuiltInTeachingMethods } from '../optimization/methods.js';
import {
  createLocalTransactionalKB,
  splitDevFitAndCanary,
  type SupervisorDevCase,
} from '../optimization/supervisor-workbench.js';
import { machineStoreRoot, openMachineStore } from '../platform/machine-store.js';
import {
  clearProjectCompiledArtifacts,
  inspectProjectCompiledArtifacts,
  normalizeArtifactPath,
  stampCrispManifestTarget,
} from '../runtime/compiled-artifacts.js';
import type { CrispTraceCase } from '../tune/crisp-promote.js';
import type { DecisionCalibrationSample } from '../tune/decision-compile.js';
import { usageError } from './args.js';

function parseSimpleArgs(
  argv: readonly string[],
  spec: { flags?: readonly string[]; values?: readonly string[] },
  usage: string,
): { words: string[]; flags: Set<string>; values: Map<string, string> } {
  const allowedFlags = new Set(['--json', ...(spec.flags ?? [])]);
  const allowedValues = new Set(spec.values ?? []);
  const words: string[] = [];
  const flags = new Set<string>();
  const values = new Map<string, string>();

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (!token.startsWith('--')) {
      words.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const name = eq >= 0 ? token.slice(0, eq) : token;
    const inline = eq >= 0 ? token.slice(eq + 1) : undefined;
    if (allowedFlags.has(name) && inline === undefined) {
      flags.add(name);
      continue;
    }
    if (allowedValues.has(name)) {
      const val = inline ?? argv[++i];
      if (val === undefined || (inline === undefined && val.startsWith('--'))) {
        throw usageError(`${name} requires a value (${usage})`);
      }
      values.set(name, val);
      continue;
    }
    throw usageError(`unknown option ${name}; usage: ${usage}`);
  }
  return { words, flags, values };
}

function writeOut(value: unknown, json: boolean, human: () => string): void {
  process.stdout.write(json ? `${JSON.stringify(value, null, 2)}\n` : `${human()}\n`);
}

function collectProjectFiles(root: string): Record<string, string> {
  const skip = new Set(['node_modules', '.git', 'dist']);
  const files: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (skip.has(name)) continue;
      if (name === '.natlang') {
        const compiledDir = join(dir, name, 'compiled');
        if (existsSync(compiledDir)) walk(compiledDir);
        continue;
      }
      const abs = join(dir, name);
      const stat = statSync(abs);
      if (stat.isDirectory()) {
        walk(abs);
      } else if (stat.isFile() && stat.size <= 1_000_000) {
        const rel = relative(root, abs).replace(/\\/g, '/');
        if (rel.endsWith('.d.nl.ts')) continue;
        try {
          files[rel] = readFileSync(abs, 'utf8');
        } catch { /* skip unreadable files */ }
      }
    }
  };
  walk(root);
  return files;
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v,
  );
}

const SEALED_EXAMPLE_SPLITS = new Set([
  'test',
  'holdout',
  'heldout',
  'held-out',
  'held_out',
  'locked',
  'confirmation',
  'eval',
  'final',
  'sealed',
]);

/**
 * Return true ONLY for labeled examples permitted during fitting/compilation/supervision (train/dev splits).
 * Never permits `protected: true` or held-out/test-split examples to leak into `natlang supervise` or `natlang compile`.
 */
export function isAdaptableExample(example: SavedExample): boolean {
  if (!('expected' in example) || example.expected === undefined) return false;
  if (example.protected === true) return false;
  const rawSplit = typeof example.split === 'string' ? example.split.trim().toLowerCase() : '';
  if (rawSplit && SEALED_EXAMPLE_SPLITS.has(rawSplit)) return false;
  return true;
}

/**
 * Evaluate whether a `natlang supervise` run achieved meaningful, non-regressing dev improvement
 * before adopting its edits on disk. Rejects partial/regressing edits where only 1 dev case passes
 * while others fail or regress.
 */
export function evaluateSuperviseAdoption(result: {
  accepted: boolean;
  finalCheck: { ok: boolean };
  finalDevRun: {
    casesRun: number;
    passRate: number;
    devFitPassRate: number | null;
    devCanaryPassRate: number | null;
    silentFailureRate: number;
    criticalViolations: number;
    servingCostMultiplier: number;
    perCase: readonly { passed: boolean; timedOut?: boolean; failureCategory?: string }[];
  } | null;
  pareto?: {
    entries?: readonly {
      label?: string;
      passRate?: number;
      devCanaryPassRate?: number | null;
      silentFailureRate?: number;
      servingCostMultiplier?: number;
    }[];
  };
}): { adopt: boolean; reason: string } {
  if (!result.accepted || !result.finalCheck.ok || !result.finalDevRun) {
    return { adopt: false, reason: 'proposal failed checkProject or did not pass workbench verification' };
  }
  const finalRun = result.finalDevRun;
  if (finalRun.criticalViolations > 0) {
    return { adopt: false, reason: `proposal introduced ${finalRun.criticalViolations} critical violation(s)` };
  }
  if (finalRun.casesRun <= 0) {
    return { adopt: false, reason: 'no dev cases executed' };
  }
  const passedCount = finalRun.perCase.filter((c) => c.passed && !c.timedOut && c.failureCategory !== 'timeout_crash').length;
  if (passedCount <= 0) {
    return { adopt: false, reason: '0 dev cases passed' };
  }

  const entries = result.pareto?.entries ?? [];
  const baseline = entries.length >= 2 ? entries[0] : undefined;
  if (baseline && typeof baseline.passRate === 'number') {
    const basePass = baseline.passRate;
    const baseCanary = typeof baseline.devCanaryPassRate === 'number' ? baseline.devCanaryPassRate : null;
    const baseSilent = typeof baseline.silentFailureRate === 'number' ? baseline.silentFailureRate : 1;
    const baseCost = typeof baseline.servingCostMultiplier === 'number' ? baseline.servingCostMultiplier : 1;
    if (finalRun.passRate < basePass) {
      return {
        adopt: false,
        reason: `dev pass rate regressed (${(basePass * 100).toFixed(1)}% -> ${(finalRun.passRate * 100).toFixed(1)}%)`,
      };
    }
    if (baseCanary !== null && finalRun.devCanaryPassRate !== null && finalRun.devCanaryPassRate < baseCanary) {
      return {
        adopt: false,
        reason: `dev canary pass rate regressed (${(baseCanary * 100).toFixed(1)}% -> ${(finalRun.devCanaryPassRate * 100).toFixed(1)}%)`,
      };
    }
    if (finalRun.silentFailureRate > baseSilent) {
      return {
        adopt: false,
        reason: `silent failure rate regressed (${(baseSilent * 100).toFixed(1)}% -> ${(finalRun.silentFailureRate * 100).toFixed(1)}%)`,
      };
    }
    const improvedQuality = finalRun.passRate > basePass || finalRun.silentFailureRate < baseSilent;
    const improvedCost = finalRun.passRate === basePass && finalRun.servingCostMultiplier < baseCost - 0.01;
    if (!improvedQuality && !improvedCost) {
      return {
        adopt: false,
        reason: `no meaningful dev improvement over baseline (passRate=${(finalRun.passRate * 100).toFixed(1)}%, cost=${finalRun.servingCostMultiplier.toFixed(2)}x)`,
      };
    }
  } else {
    // No earlier baseline run recorded: refuse partial changes where only a single case passes while the rest fail.
    if (finalRun.casesRun >= 2 && passedCount < Math.ceil(finalRun.casesRun / 2)) {
      return {
        adopt: false,
        reason: `insufficient dev pass rate (${passedCount}/${finalRun.casesRun} passed); refusing partial adoption`,
      };
    }
    if (finalRun.devCanaryPassRate !== null && finalRun.devCanaryPassRate === 0 && (finalRun.devFitPassRate ?? 0) < 1) {
      return {
        adopt: false,
        reason: 'dev canary pass rate is 0% without full dev_fit pass; refusing partial adoption',
      };
    }
  }
  return { adopt: true, reason: 'verified dev improvement without regressions' };
}

/** Persist curated lessons from the in-memory supervisor KB back into the project's durable UnifiedMemory store. */
export function persistSuperviseKbLessons(
  projectRoot: string,
  curatedEntries: readonly {
    recordId: string;
    scope: ExperienceScope;
    kind?: ProjectKbKind;
    text: string;
    taskIds?: readonly string[];
    sourceGroups?: readonly string[];
    weight?: number;
  }[],
): { added: number; updated: number; total: number } {
  if (!curatedEntries.length) {
    const existing = openUnifiedMemory(projectRoot).listLessons();
    return { added: 0, updated: 0, total: existing.length };
  }
  const memory = openUnifiedMemory(projectRoot);
  const now = new Date().toISOString();
  const existingById = new Map(memory.listLessons().map((e) => [e.recordId, e]));
  const normalized: ProjectKbEntry[] = curatedEntries.map((entry) => {
    const prev = existingById.get(entry.recordId);
    return {
      recordId: entry.recordId,
      scope: entry.scope,
      kind: entry.kind ?? prev?.kind ?? 'repair',
      text: entry.text,
      taskIds: [...new Set([...(prev?.taskIds ?? []), ...(entry.taskIds ?? [])])],
      sourceGroups: [...new Set([...(prev?.sourceGroups ?? []), ...(entry.sourceGroups ?? [])])],
      weight: typeof entry.weight === 'number' && entry.weight > 0 ? entry.weight : (prev?.weight ?? 1),
      uses: prev?.uses ?? 0,
      observedLift: prev?.observedLift ?? 0,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
  });
  const merged = memory.mergeLessonsFrom(normalized, { reason: 'supervise:adopt' });
  return { added: merged.added, updated: merged.updated, total: merged.entryCount };
}

// --- `natlang kb` ---------------------------------------------------------------------------------------------------

export async function kbCommand(argv: readonly string[]): Promise<number> {
  const usage = 'natlang kb [list|retrieve|add|curate|merge|remove|rollback|graduate] ...';
  const [rawAction, ...rest] = argv;
  const action = !rawAction || rawAction.startsWith('--') ? 'list' : rawAction;
  const actionArgs = !rawAction || rawAction.startsWith('--') ? argv : rest;

  const { words, flags, values } = parseSimpleArgs(
    actionArgs,
    {
      flags: ['--remove', '--keep-in-kb'],
      values: ['--dir', '--scope', '--site', '--kind', '--action', '--target', '--task', '--group', '--top-k', '--function', '--name', '--description', '--exclusions'],
    },
    usage,
  );
  const json = flags.has('--json');

  const resolveDir = (positionalIndex: number): string => {
    const explicit = values.get('--dir') ?? words[positionalIndex];
    const dir = resolve(explicit ?? '.');
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      throw usageError(`project directory does not exist: ${explicit ?? '.'}`);
    }
    return dir;
  };

  if (action === 'list') {
    const dir = resolveDir(0);
    const memory = openUnifiedMemory(dir);
    const kb = memory.projectKb;
    const scope = values.get('--scope') as ExperienceScope | undefined;
    const siteId = values.get('--site');
    const entries = memory.listLessons({ scope, siteId });
    const payload = { program: dir, path: kb.path, digest: kb.digest(), historyDepth: kb.historyDepth(), count: entries.length, entries };
    writeOut(payload, json, () => {
      if (!entries.length) return `no KB lessons in ${dir} (add one with \`natlang kb add "LESSON" --scope fn:NAME\`)`;
      return entries
        .map((e) => `${e.recordId}  [${e.scope} | ${e.kind} | w=${e.weight.toFixed(2)} | uses=${e.uses}]  ${e.text.replace(/\s+/g, ' ')}`)
        .join('\n');
    });
    return 0;
  }

  if (action === 'retrieve') {
    const query = words[0];
    if (!query) throw usageError('supply a query string: natlang kb retrieve "QUERY" [DIR]');
    const dir = resolveDir(1);
    const memory = openUnifiedMemory(dir);
    const scope = values.get('--scope') as ExperienceScope | undefined;
    const topK = values.get('--top-k') ? Number(values.get('--top-k')) : 6;
    const hits = memory.retrieve({ query, ...(scope ? { scopes: [scope] } : {}), topK }).kbHits;
    const payload = { program: dir, query, count: hits.length, hits };
    writeOut(payload, json, () => {
      if (!hits.length) return `no matching KB lessons for ${JSON.stringify(query)}`;
      return hits
        .map((h, i) => `${i + 1}. ${h.recordId} [${h.scope} | sim=${h.similarity.toFixed(2)} | w=${h.weight.toFixed(2)}] ${h.text}`)
        .join('\n');
    });
    return 0;
  }

  if (action === 'add' || action === 'curate') {
    const text = words[0];
    if (!text) throw usageError(`supply lesson text: natlang kb ${action} "LESSON" [DIR] [--scope fn:SITE]`);
    const dir = resolveDir(1);
    const memory = openUnifiedMemory(dir);
    const scope = (values.get('--scope') ?? (values.get('--site') ? `fn:${values.get('--site')}` : 'natlang:global')) as ExperienceScope;
    const kind = (values.get('--kind') ?? 'repair') as ProjectKbKind;
    const curateAction = (action === 'add' ? 'ADD_NEW' : (values.get('--action') ?? 'ADD_NEW')) as 'SKIP' | 'ADD_NEW' | 'MERGE' | 'REPLACE';
    if (!['SKIP', 'ADD_NEW', 'MERGE', 'REPLACE'].includes(curateAction)) {
      throw usageError('--action must be ADD_NEW, MERGE, REPLACE, or SKIP');
    }
    const taskIds = values.get('--task') ? values.get('--task')!.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const sourceGroups = values.get('--group') ? values.get('--group')!.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const result = memory.addLesson({
      action: curateAction,
      scope,
      kind,
      text,
      targetRecordId: values.get('--target'),
      taskIds,
      sourceGroups,
      reason: `cli:${action}`,
    });
    writeOut(result, json, () =>
      result.recordId
        ? `${result.action.toLowerCase()} ${result.recordId} in ${scope} (${result.entryCount} total lessons)`
        : `skipped (${result.entryCount} total lessons)`,
    );
    return 0;
  }

  if (action === 'remove') {
    const recordId = words[0];
    if (!recordId) throw usageError('supply a record ID: natlang kb remove RECORD_ID [DIR]');
    const dir = resolveDir(1);
    const memory = openUnifiedMemory(dir);
    const result = memory.retireLesson(recordId);
    writeOut(result, json, () =>
      result.removed ? `removed ${recordId} (${result.entryCount} remaining; \`natlang kb rollback\` undoes)` : `record ${recordId} not found`,
    );
    return result.removed ? 0 : 1;
  }

  if (action === 'rollback') {
    const dir = resolveDir(0);
    const memory = openUnifiedMemory(dir);
    const result = memory.rollbackLessons();
    writeOut(result, json, () =>
      result.rolledBack
        ? `rolled back KB (${result.reason ?? 'last edit'}; ${result.entryCount} lessons now active)`
        : 'no earlier KB snapshot to roll back to',
    );
    return result.rolledBack ? 0 : 1;
  }

  if (action === 'graduate') {
    const recordId = words[0];
    if (!recordId) throw usageError('supply a record ID: natlang kb graduate RECORD_ID [DIR] --function FILE.nl --name SKILL_NAME');
    const dir = resolveDir(1);
    const functionFile = values.get('--function');
    const skillName = values.get('--name');
    if (!functionFile || !skillName) {
      throw usageError('graduate requires --function FILE.nl and --name SKILL_NAME');
    }
    const memory = openUnifiedMemory(dir);
    const result = memory.graduateLesson(recordId, {
      functionFile,
      skillName,
      description: values.get('--description'),
      removeFromKb: !flags.has('--keep-in-kb'),
    });
    writeOut(result, json, () =>
      `graduated ${result.recordId} -> ${relative(dir, result.skillPath)}${result.removedFromKb ? ' (removed from KB)' : ''}`,
    );
    return 0;
  }

  if (action === 'merge') {
    if (!words.length) throw usageError('supply one or more source project dirs or store.json paths: natlang kb merge SRC... [--dir TARGET] [--exclusions FILE]');
    const dir = resolve(values.get('--dir') ?? '.');
    mkdirSync(dir, { recursive: true });
    const memory = openUnifiedMemory(dir);
    const kb = memory.projectKb;
    const excluded = new Set<string>();
    const defaultExcl = join(dir, '.natlang', 'exclusions.json');
    if (existsSync(defaultExcl)) {
      for (const id of loadExclusionIds(defaultExcl)) excluded.add(id);
    }
    const explicitExcl = values.get('--exclusions');
    if (explicitExcl) {
      for (const id of loadExclusionIds(resolve(explicitExcl))) excluded.add(id);
    }
    const collected: ProjectKbEntry[] = [];
    let sourcesLoaded = 0;
    for (const src of words) {
      const abs = resolve(src);
      const storePath = existsSync(abs) && statSync(abs).isFile() ? abs : join(abs, PROJECT_KB_RELATIVE_PATH);
      if (!existsSync(storePath)) continue;
      const parsed = JSON.parse(readFileSync(storePath, 'utf8')) as { entries?: ProjectKbEntry[] };
      if (Array.isArray(parsed.entries)) {
        collected.push(...parsed.entries);
        sourcesLoaded += 1;
      }
    }
    const excludedArr = [...excluded];
    const result = memory.mergeLessonsFrom(collected, {
      excludeTasks: excludedArr,
      excludeSourceGroups: excludedArr,
      reason: `cli:merge(${sourcesLoaded} sources)`,
    });
    const payload = { program: dir, path: kb.path, sourcesLoaded, ...result };
    writeOut(payload, json, () =>
      `merged ${sourcesLoaded} KB store(s) into ${kb.path}: +${result.added} added, ${result.updated} updated, ${result.skippedExcluded} excluded (${result.entryCount} total lessons)`,
    );
    return 0;
  }

  throw usageError(`unknown kb action "${action}"; use list, retrieve, add, curate, merge, remove, rollback, or graduate`);
}

// --- `natlang compile` ----------------------------------------------------------------------------------------------

function collectDecisionCalibrationFromStore(
  projectRoot: string,
  storePath: string | undefined,
  siteFilter: string | undefined,
): Map<string, { siteId: string; labels: string[]; samples: DecisionCalibrationSample[] }> {
  const examples = readExamples(projectRoot).filter(isAdaptableExample);
  const expectedByKey = new Map<string, unknown>();
  for (const ex of examples) {
    const normFn = normalizeArtifactPath(ex.function, projectRoot);
    expectedByKey.set(`${normFn}|${stableJson(ex.inputs)}`, ex.expected);
    if (!normFn.includes('/')) {
      expectedByKey.set(`${basename(normFn, '.nl')}|${stableJson(ex.inputs)}`, ex.expected);
    }
  }

  const root = storePath ? resolve(storePath) : machineStoreRoot();
  if (!root) throw new Error('the call store is off (NATLANG_CALL_STORE=off); pass --store PATH to calibrate from recorded decision traces');
  const store = openMachineStore(root);
  const bySite = new Map<string, { siteId: string; labels: string[]; samples: DecisionCalibrationSample[] }>();
  try {
    const rows = store.calls({ program: projectRoot, limit: 10_000 });
    for (const row of rows) {
      if (row.outcome !== 'done') continue;
      const siteId = row.definition_source ? normalizeArtifactPath(row.definition_source, projectRoot) : row.definition_name;
      const normFilter = siteFilter ? normalizeArtifactPath(siteFilter, projectRoot) : undefined;
      if (
        normFilter
        && siteId !== normFilter
        && siteId.replace(/\.nl$/, '') !== normFilter.replace(/\.nl$/, '')
        && (siteId.includes('/') || row.definition_name !== normFilter)
      ) {
        continue;
      }
      const events = store.events(row.call_id) ?? [];
      const scored = events.find(
        (ev) =>
          ev.kind === 'decision_readout'
          && Array.isArray(ev.options)
          && (Array.isArray(ev.log_probs) || Array.isArray(ev.probabilities)),
      );
      if (!scored) continue;
      const extractOptionLabel = (rawOpt: unknown): string => {
        const text = typeof rawOpt === 'string' ? rawOpt.trim() : JSON.stringify(rawOpt);
        try {
          const parsed = JSON.parse(text) as unknown;
          if (typeof parsed === 'string') return parsed;
          if (parsed && typeof parsed === 'object' && 'value' in parsed) {
            const val = (parsed as { value: unknown }).value;
            return typeof val === 'string' ? val : JSON.stringify(val);
          }
          return JSON.stringify(parsed);
        } catch {
          const valMatch = /"value"\s*:\s*("([^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?)/.exec(text);
          if (valMatch) {
            try {
              const parsed = JSON.parse(valMatch[1]!) as unknown;
              return typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
            } catch { /* fall through */ }
          }
          return text;
        }
      };
      const options = (scored.options as unknown[]).map(extractOptionLabel);
      if (options.length < 2) continue;

      // Determine ground-truth label from feedback annotation first, else matching saved example.
      let expected: unknown;
      let hasExpected = false;
      const annotations = store.annotations(row.call_id) ?? [];
      for (const note of [...annotations].reverse()) {
        if (note.kind !== 'feedback' || !note.value || typeof note.value !== 'object') continue;
        const val = note.value as { verdict?: string; expected?: unknown };
        if ('expected' in val && val.expected !== undefined) {
          expected = val.expected;
          hasExpected = true;
          break;
        }
        if (val.verdict === 'good') {
          const rec = store.call(row.call_id);
          if (rec?.output) {
            expected = store.value(rec.output);
            hasExpected = true;
            break;
          }
        }
      }
      if (!hasExpected) {
        const rec = store.call(row.call_id);
        if (rec) {
          const inputObj = Object.fromEntries(
            Object.entries(rec.inputs ?? {}).map(([k, ref]) => [k, store.value(ref)]),
          );
          const normDefSource = row.definition_source ? normalizeArtifactPath(row.definition_source, projectRoot) : '';
          const keyA = `${normDefSource}|${stableJson(inputObj)}`;
          const keyB = `${row.definition_name}|${stableJson(inputObj)}`;
          if (expectedByKey.has(keyA)) {
            expected = expectedByKey.get(keyA);
            hasExpected = true;
          } else if (!normDefSource.includes('/') && expectedByKey.has(keyB)) {
            expected = expectedByKey.get(keyB);
            hasExpected = true;
          }
        }
      }
      if (!hasExpected) continue;

      const expectedStr = typeof expected === 'string' ? expected : JSON.stringify(expected);
      const targetIndex = options.findIndex((opt) => opt === expectedStr || opt === JSON.stringify(expected));
      if (targetIndex < 0) continue;

      const logits = Array.isArray(scored.log_probs)
        ? (scored.log_probs as number[]).map(Number)
        : (scored.probabilities as number[]).map((p) => Math.log(Math.max(1e-9, Number(p))));
      if (logits.length !== options.length || logits.some((v) => !Number.isFinite(v))) continue;

      const canonicalSite = row.definition_source ? normalizeArtifactPath(row.definition_source, projectRoot) : row.definition_name;
      let bucket = bySite.get(canonicalSite);
      if (!bucket) {
        bucket = { siteId: canonicalSite, labels: options, samples: [] };
        bySite.set(canonicalSite, bucket);
      }
      if (bucket.labels.length === options.length && bucket.labels.every((l, i) => l === options[i])) {
        bucket.samples.push({ logits, targetIndex });
      }
    }
  } finally {
    store.close();
  }
  return bySite;
}

export async function compileCommand(argv: readonly string[]): Promise<number> {
  const usage = 'natlang compile [status|decisions|crisp|clear] [DIR] ...';
  const [rawAction, ...rest] = argv;
  const action = !rawAction || rawAction.startsWith('--') ? 'status' : rawAction;
  const actionArgs = !rawAction || rawAction.startsWith('--') ? argv : rest;

  const { words, flags, values } = parseSimpleArgs(
    actionArgs,
    {
      values: ['--dir', '--store', '--site', '--file', '--threshold', '--min-coverage', '--kind'],
    },
    usage,
  );
  const json = flags.has('--json');
  const dir = resolve(values.get('--dir') ?? words[0] ?? '.');
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw usageError(`project directory does not exist: ${values.get('--dir') ?? words[0] ?? '.'}`);
  }

  if (action === 'status' || action === 'list') {
    const inspected = inspectProjectCompiledArtifacts(dir);
    const release = currentRelease(dir);
    const tune = tuneStatus(dir);
    let fusionMode = 'off';
    try {
      const manifestPath = join(dir, 'natlang.json');
      if (existsSync(manifestPath)) {
        const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as { fusion?: unknown };
        fusionMode = parseFusionSettings(raw.fusion).mode;
      }
    } catch { /* ignore */ }

    let storeSpecializations = 0;
    const storeRoot = values.get('--store') ? resolve(values.get('--store')!) : machineStoreRoot();
    if (storeRoot && existsSync(storeRoot)) {
      const store = openMachineStore(storeRoot);
      try {
        storeSpecializations = store.compilations({ status: 'current', limit: 200 }).length;
      } finally {
        store.close();
      }
    }

    const summary = {
      program: dir,
      compiledDecisions: inspected.decisions,
      crispFastPaths: inspected.crispFastPaths,
      kb: inspected.kb,
      fusionMode,
      storeSpecializations,
      tunedWeights: {
        status: tune.status,
        release: release?.manifest.digest ?? null,
      },
    };
    writeOut(summary, json, () => {
      const lines = [
        `Compiled artifacts for ${dir}:`,
        `  calibrated decisions: ${inspected.decisions.length}`,
        ...inspected.decisions.map((d) => `    - ${d.siteId}: T=${d.temperature.toFixed(3)}, fast>=${d.fastThreshold}, labels=[${d.labels.join(', ')}] (${d.path})`),
        `  verified crisp fast paths: ${inspected.crispFastPaths.length}`,
        ...inspected.crispFastPaths.map((c) => `    - ${c.siteId}: ${c.valid ? 'verified' : `invalid (${c.reason})`} (${c.modulePath})`),
        `  experience KB lessons: ${inspected.kb.entryCount}`,
        `  call-store specializations: ${storeSpecializations}`,
        `  call-graph fusion: ${fusionMode}`,
        `  tuned weights: ${tune.status}${release ? ` (${release.manifest.digest.slice(0, 12)})` : ''}`,
      ];
      return lines.join('\n');
    });
    return 0;
  }

  if (action === 'decisions') {
    const siteFilter = values.get('--site');
    const fastThreshold = values.get('--threshold') ? Number(values.get('--threshold')) : 0.85;
    const bySite = collectDecisionCalibrationFromStore(dir, values.get('--store'), siteFilter);
    if (!bySite.size) {
      throw new Error('no labeled scored decision traces found for this program; run `natlang test` on a scoring-capable model first');
    }
    const targetFolder = {
      writeText(relPath: string, content: string) {
        const abs = resolve(dir, relPath);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, 'utf8');
      },
    };
    const results: Array<{
      siteId: string;
      artifactPath: string;
      temperature: number;
      fastThreshold: number;
      sampleCount: number;
      digest: string;
    }> = [];
    for (const bucket of bySite.values()) {
      const persisted = compileAndPersistDecisionArtifact(targetFolder as never, {
        siteId: bucket.siteId,
        labels: bucket.labels,
        calibrationSamples: bucket.samples,
        fastThreshold,
      });
      results.push({
        siteId: bucket.siteId,
        artifactPath: persisted.artifactPath,
        temperature: persisted.artifact.temperature,
        fastThreshold: persisted.artifact.fastThreshold,
        sampleCount: bucket.samples.length,
        digest: persisted.digest,
      });
    }
    writeOut({ program: dir, compiled: results }, json, () =>
      results
        .map((r) => `compiled decision ${r.siteId}: T=${r.temperature.toFixed(3)}, fast>=${r.fastThreshold} (${r.sampleCount} samples -> ${r.artifactPath})`)
        .join('\n'),
    );
    return 0;
  }

  if (action === 'crisp') {
    const rawSiteId = values.get('--site');
    const filePath = values.get('--file');
    if (!rawSiteId || !filePath) {
      throw usageError('natlang compile crisp [DIR] --site SITE --file FASTPATH.ts [--min-coverage N]');
    }
    const normSite = normalizeArtifactPath(rawSiteId, dir);
    const normSiteNl = normSite.endsWith('.nl') ? normSite : `${normSite}.nl`;
    const siteId = existsSync(resolve(dir, normSiteNl)) ? normSiteNl : normSite;
    const isNestedSite = siteId.includes('/');
    const sourceCode = readFileSync(resolve(filePath), 'utf8');
    const examples = readExamples(dir).filter((ex) => {
      if (!isAdaptableExample(ex)) return false;
      const exPath = normalizeArtifactPath(ex.function, dir);
      if (exPath === siteId || exPath === normSiteNl || exPath.replace(/\.nl$/, '') === normSite.replace(/\.nl$/, '')) {
        return true;
      }
      return !isNestedSite && !exPath.includes('/') && basename(exPath, '.nl') === normSite.replace(/\.nl$/, '');
    });
    if (examples.length < 2) {
      throw new Error(`need at least 2 labeled train/dev examples for "${siteId}" in examples.json (spanning at least 2 groups) to verify a crisp fast path`);
    }
    const devCases: SupervisorDevCase<SavedExample, unknown>[] = examples.map((ex, i) => ({
      id: `${ex.name ?? 'ex'}-${i + 1}`,
      group: typeof ex.group === 'string' && ex.group.trim() ? ex.group.trim() : `group-${i + 1}`,
      input: ex,
      expected: ex.expected,
    }));
    const { devFit, devCanary } = splitDevFitAndCanary(devCases, 0.3);
    const toTraceCases = (rows: typeof devCases): CrispTraceCase<unknown[], unknown>[] =>
      rows.map((row) => ({
        id: row.id,
        args: Object.values(row.input.inputs),
        expected: row.expected,
      }));
    const minCoverage = values.get('--min-coverage') ? Number(values.get('--min-coverage')) : 0.15;
    const targetFolder = {
      writeText(relPath: string, content: string) {
        const abs = resolve(dir, relPath);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, 'utf8');
      },
    };
    const result = await verifyAndPersistCrispFastPath(targetFolder as never, {
      siteId,
      sourceCode,
      devFit: toTraceCases(devFit),
      devCanary: toTraceCases(devCanary),
      minCoverage,
    });
    if (result.promoted && result.manifestPath) {
      stampCrispManifestTarget(dir, result.manifestPath, normSiteNl);
    }
    writeOut(result, json, () =>
      result.promoted
        ? `promoted crisp fast path for ${siteId}: dev=${(result.report.dev.coverage * 100).toFixed(0)}%, canary=${(result.report.confirmation.coverage * 100).toFixed(0)}%, 0 FP -> ${result.modulePath}`
        : `rejected crisp fast path for ${siteId}: ${result.report.reason}`,
    );
    return result.promoted ? 0 : 3;
  }

  if (action === 'clear') {
    const kind = (values.get('--kind') ?? 'all') as 'all' | 'decisions' | 'crisp';
    if (!['all', 'decisions', 'crisp'].includes(kind)) {
      throw usageError('--kind must be all, decisions, or crisp');
    }
    const cleared = clearProjectCompiledArtifacts(dir, { kind, siteId: values.get('--site') });
    writeOut({ program: dir, ...cleared }, json, () =>
      cleared.removed.length ? `removed ${cleared.removed.length} compiled artifact(s):\n  ${cleared.removed.join('\n  ')}` : 'no compiled artifacts to remove',
    );
    return 0;
  }

  throw usageError(`unknown compile action "${action}"; use status, decisions, crisp, or clear`);
}

// --- `natlang diagnose` ---------------------------------------------------------------------------------------------

export async function diagnoseCommand(argv: readonly string[]): Promise<number> {
  const usage = 'natlang diagnose [DIR_OR_SUITE] [--profile STUDENT] [--teacher TEACHER] [--decision-model PROFILE] [--replicates N] [--dry-run] [--json]';
  const { words, flags, values } = parseSimpleArgs(
    argv,
    {
      flags: ['--dry-run', '--preflight'],
      values: ['--profile', '--teacher', '--decision-model', '--replicates', '--seed'],
    },
    usage,
  );
  const json = flags.has('--json');
  const target = words[0] ?? '.';
  const isDir = existsSync(resolve(target)) && statSync(resolve(target)).isDirectory();
  const studentConfig = loadModelConfiguration(values.get('--profile'));
  const studentIdentity = executorIdentityForChoice(studentConfig.choice);
  const teacherProfile = values.get('--teacher');
  const prepared = await loadEvaluationTarget(target, isDir ? {
    executorProfile: values.get('--profile'),
    reflectionProfile: teacherProfile,
    decisionProfile: values.get('--decision-model'),
    executorIdentity: studentIdentity,
  } : {});

  const trainCases = prepared.cases.filter((c) => c.split === 'train');
  if (flags.has('--dry-run') || flags.has('--preflight')) {
    const fixtures = await preflightEvaluation(prepared);
    const payload = {
      ok: true,
      target: resolve(target),
      suite: prepared.suite.id,
      components: prepared.components,
      trainCases: trainCases.length,
      validationCases: prepared.cases.filter((c) => c.split === 'validation').length,
      testCases: prepared.cases.filter((c) => c.split === 'test').length,
      student: studentIdentity.id,
      teacher: teacherProfile ?? null,
      fixtures,
    };
    writeOut(payload, json, () =>
      `preflight ok: ${prepared.components.length} component(s), ${trainCases.length} train / ${payload.validationCases} val / ${payload.testCases} test case(s)`,
    );
    return 0;
  }

  const studentSession = createResolvedModelSession(studentConfig.choice, process.env, process.stderr);
  const teacherConfig = teacherProfile ? loadModelConfiguration(teacherProfile) : undefined;
  const teacherSession = teacherConfig ? createResolvedModelSession(teacherConfig.choice, process.env, process.stderr) : undefined;
  const decision = await configuredDecisionModel(studentConfig, { decisionModel: values.get('--decision-model') ?? prepared.suite.models?.decision });
  try {
    await decision?.prepare();
    const student = sessionDriver(studentSession);
    const teacher = teacherSession ? sessionDriver(teacherSession) : undefined;
    const replicates = values.get('--replicates') ? Number(values.get('--replicates')) : 2;
    const seed = values.get('--seed') ? Number(values.get('--seed')) : 0;

    const probe = await probeLocalWeaknesses(prepared, {
      student,
      replicates,
      seed,
      decisionModel: decision?.model,
    });
    const causal = teacher
      ? await diagnoseCausal(prepared, {
          student,
          teacher,
          teacherIdentity: executorIdentityForChoice(teacherConfig!.choice),
          seed,
          decisionModel: decision?.model,
        })
      : null;

    const payload = { target: resolve(target), suite: prepared.suite.id, probe, causal };
    writeOut(payload, json, () => {
      const lines = [
        `Diagnosis for ${prepared.suite.id}:`,
        `  local probe: ${probe.studentRolloutsSpent} rollout(s), ${probe.selfDisagreements.length} self-disagreement(s), ${probe.invarianceViolations.length} invariance violation(s)`,
      ];
      if (causal) {
        lines.push(
          `  causal envelope: student ${causal.studentPassed}/${causal.totalEvaluated} passed; ${causal.teacherPassingFailedCases.length} teacher-rescuable local gap(s); ${causal.designOrOracleGaps.length} design/oracle gap(s)`,
        );
        if (causal.recommendedTargets.length) {
          lines.push(`  top culprit components: ${causal.recommendedTargets.join(', ')}`);
        }
      } else {
        lines.push('  tip: pass --teacher PROFILE for bidirectional teacher/student causal attribution.');
      }
      return lines.join('\n');
    });
    return 0;
  } finally {
    await decision?.close();
    await teacherSession?.close();
    await studentSession.close();
  }
}

// --- `natlang supervise` --------------------------------------------------------------------------------------------

export async function superviseCommand(argv: readonly string[]): Promise<number> {
  const usage = 'natlang supervise [DIR_OR_SUITE] [--profile EXECUTOR] [--supervisor PROFILE] [--entry FILE] [--export NAME] [--kb-url URL] [--campaign] [--dry-run] [--json]';
  const { words, flags, values } = parseSimpleArgs(
    argv,
    {
      flags: ['--dry-run', '--preflight', '--campaign'],
      values: ['--profile', '--supervisor', '--teacher', '--decision-model', '--entry', '--export', '--brief', '--kb-url', '--objective', '--out', '--seed'],
    },
    usage,
  );
  const json = flags.has('--json');
  const target = words[0] ?? '.';
  const abs = resolve(target);
  const isDir = existsSync(abs) && statSync(abs).isDirectory();

  if (flags.has('--campaign') || !isDir) {
    const studentConfig = loadModelConfiguration(values.get('--profile'));
    const strategistProfile = values.get('--supervisor') ?? values.get('--teacher');
    const prepared = await loadEvaluationTarget(target, isDir ? {
      executorProfile: values.get('--profile'),
      reflectionProfile: strategistProfile,
      decisionProfile: values.get('--decision-model'),
      executorIdentity: executorIdentityForChoice(studentConfig.choice),
    } : {});

    if (flags.has('--dry-run') || flags.has('--preflight')) {
      const fixtures = await preflightEvaluation(prepared);
      const payload = {
        ok: true,
        mode: 'campaign',
        suite: prepared.suite.id,
        components: prepared.components,
        cases: prepared.cases.length,
        fixtures,
      };
      writeOut(payload, json, () =>
        `supervise campaign preflight ok: ${prepared.suite.id} (${prepared.components.length} component(s), ${prepared.cases.length} case(s))`,
      );
      return 0;
    }

    if (!strategistProfile && !prepared.suite.models?.reflection) {
      throw usageError('campaign mode requires --supervisor PROFILE (or suite.models.reflection)');
    }
    const strategistConfig = loadModelConfiguration(strategistProfile ?? prepared.suite.models?.reflection);
    const studentSession = createResolvedModelSession(studentConfig.choice, process.env, process.stderr);
    const strategistSession = createResolvedModelSession(strategistConfig.choice, process.env, process.stderr);
    const decision = await configuredDecisionModel(studentConfig, { decisionModel: values.get('--decision-model') ?? prepared.suite.models?.decision });
    try {
      await decision?.prepare();
      const student = sessionDriver(studentSession);
      const strategist = sessionDriver(strategistSession);
      const baseIdentity = executorIdentityForChoice(studentConfig.choice);
      const memoryForCampaign = isDir ? openUnifiedMemory(abs) : undefined;
      const methods = createBuiltInTeachingMethods({
        memoryProbe: {
          baseStudent: student,
          baseIdentity,
          ...(memoryForCampaign
            ? {
                retrieve: async ({ objective, scopes }) =>
                  memoryForCampaign.retrieve({ query: objective, scopes, topK: 6 }).kbHits,
              }
            : {}),
        },
      });
      const campaign = adapt(prepared, {
        student,
        strategist,
        strategistIdentity: executorIdentityForChoice(strategistConfig.choice),
        decisionModel: decision?.model,
        objective: values.get('--objective') ?? 'Maximize verified local quality at lowest serving cost',
        out: values.get('--out'),
        seed: values.get('--seed') ? Number(values.get('--seed')) : 0,
        methods,
      });
      try {
        const result = await campaign.run();
        const pareto = campaign.pareto();
        const payload = { mode: 'campaign', directory: campaign.directory, result, pareto };
        writeOut(payload, json, () => `campaign finished (${campaign.directory})\n${campaign.paretoTable()}`);
        return 0;
      } finally {
        await campaign.close();
      }
    } finally {
      await decision?.close();
      await strategistSession.close();
      await studentSession.close();
    }
  }

  // Default: compact 5-verb In-NatLang Supervisor Workbench on a project directory.
  const files = collectProjectFiles(abs);
  const examples = readExamples(abs).filter(isAdaptableExample);
  const inspected = inspectProjectCompiledArtifacts(abs);
  const check = buildProject({ project: abs, emit: false, write: false });
  if (!check.ok) throw new Error(formatDiagnostics(check.diagnostics));

  const devCases: SupervisorDevCase<SavedExample, unknown>[] = examples.map((ex, i) => ({
    id: `${(ex.name ?? 'example').replace(/[^A-Za-z0-9_.-]/g, '_')}-${i + 1}`,
    group: typeof ex.group === 'string' && ex.group.trim() ? ex.group.trim() : `group-${i + 1}`,
    input: ex,
    expected: ex.expected,
  }));

  const manifestEntry = (() => {
    try {
      const m = JSON.parse(readFileSync(join(abs, 'natlang.json'), 'utf8')) as { targets?: Record<string, { entry?: string; export?: string }> };
      return m.targets?.main ?? Object.values(m.targets ?? {})[0];
    } catch { return undefined; }
  })();
  const entry = values.get('--entry') ?? manifestEntry?.entry ?? (existsSync(join(abs, 'main.ts')) ? 'main.ts' : 'index.ts');
  const exportName = values.get('--export') ?? manifestEntry?.export ?? 'main';

  if (flags.has('--dry-run') || flags.has('--preflight')) {
    const split = devCases.length >= 2 && new Set(devCases.map((c) => c.group)).size >= 2
      ? splitDevFitAndCanary(devCases)
      : { devFit: devCases, devCanary: [] };
    const payload = {
      ok: true,
      mode: 'workbench',
      program: abs,
      entry,
      exportName,
      files: Object.keys(files).length,
      devFit: split.devFit.length,
      devCanary: split.devCanary.length,
      compiled: inspected,
    };
    writeOut(payload, json, () =>
      `supervise workbench preflight ok: ${abs} (entry=${entry}#${exportName}, devFit=${split.devFit.length}, devCanary=${split.devCanary.length}, decisions=${inspected.decisions.length}, crisp=${inspected.crispFastPaths.length}, kb=${inspected.kb.entryCount})`,
    );
    return 0;
  }

  if (devCases.length < 2 || new Set(devCases.map((c) => c.group)).size < 2) {
    throw new Error('supervise workbench needs at least 2 labeled examples across 2 distinct source groups in examples.json');
  }

  const executorConfig = loadModelConfiguration(values.get('--profile'));
  const supervisorConfig = loadModelConfiguration(values.get('--supervisor') ?? values.get('--profile'));
  const executorSession = createResolvedModelSession(executorConfig.choice, process.env, process.stderr);
  const supervisorSession = values.get('--supervisor')
    ? createResolvedModelSession(supervisorConfig.choice, process.env, process.stderr)
    : executorSession;

  const memory = openUnifiedMemory(abs);
  const localKb = createLocalTransactionalKB({
    seedEntries: memory.listLessons().map((e) => ({
      recordId: e.recordId,
      scope: e.scope,
      kind: e.kind,
      text: e.text,
      taskIds: e.taskIds,
      similarity: 1,
      weight: e.weight,
    })),
  });

  type RewardFn = (value: unknown, example: SavedExample) => number | boolean | Promise<number | boolean>;
  let rewardFn: RewardFn | null = null;
  if (existsSync(join(abs, 'tune.reward.mjs'))) {
    const mod = await import(pathToFileURL(join(abs, 'tune.reward.mjs')).href) as { default?: unknown };
    if (typeof mod.default === 'function') rewardFn = mod.default as RewardFn;
  }

  const folder = Folder.fromFiles(files);
  const brief = values.get('--brief')
    ?? `Inspect and improve the NatLang application in this workspace (entry ${entry}#${exportName}) so the local executor passes all visible dev and canary cases reliably at minimal serving cost.`;

  try {
    const result = await runLiveSupervisorOnApp({
      folder,
      brief,
      entry,
      exportName,
      devCases,
      supervisorDriver: sessionDriver(supervisorSession),
      executorDriver: sessionDriver(executorSession),
      executorId: executorIdentityForChoice(executorConfig.choice).id,
      ...(values.get('--kb-url') ? { kbServerUrl: values.get('--kb-url') } : { kb: localKb }),
      scoreCase: async ({ testCase, output, error }) => {
        if (error) {
          return { passed: false, silentFailure: false, diagnostic: error.message };
        }
        if (rewardFn) {
          const raw = await rewardFn(output, testCase.input);
          const passed = typeof raw === 'boolean' ? raw : Number(raw) >= 1;
          return { passed, silentFailure: !passed };
        }
        const passed = stableJson(output) === stableJson(testCase.expected);
        return { passed, silentFailure: !passed };
      },
    });

    const adoption = evaluateSuperviseAdoption(result);
    const finalAccepted = adoption.adopt;
    let rollbackRecordPath: string | null = null;
    let kbPersisted: { added: number; updated: number; total: number } | null = null;
    if (finalAccepted) {
      const finalSnapshot = folder.snapshot();
      const fileSet = new Set(finalSnapshot.filePaths());
      const pathsToWrite = new Set(result.changedPaths);
      // Preserve accepted KB serving bundle written to `folder` even when not listed in `changedPaths`.
      if (fileSet.has('.natlang/kb/lessons.json')) {
        pathsToWrite.add('.natlang/kb/lessons.json');
      }
      if (pathsToWrite.size > 0) {
        const before: Record<string, string | null> = {};
        const after: Record<string, string | null> = {};
        for (const relPath of pathsToWrite) {
          const dest = resolve(abs, relPath);
          before[relPath] = existsSync(dest) ? readFileSync(dest, 'utf8') : null;
          const text = fileSet.has(relPath) ? new TextDecoder().decode(finalSnapshot.readBytesSync(relPath)) : null;
          after[relPath] = text;
          if (text !== null) {
            mkdirSync(dirname(dest), { recursive: true });
            writeFileSync(dest, text, 'utf8');
          }
        }
        const recordDir = join(abs, '.natlang', 'supervise');
        mkdirSync(recordDir, { recursive: true });
        rollbackRecordPath = join(recordDir, `rollback-${Date.now()}.json`);
        writeFileSync(
          rollbackRecordPath,
          `${JSON.stringify({ schema: 'natlang.supervise-adoption/1', createdAt: new Date().toISOString(), before, after, digest: fingerprint(after) }, null, 2)}\n`,
          'utf8',
        );
      }
      // Persist any lessons curated in the local transactional KB back into `.natlang/kb/store.json`.
      if (!values.get('--kb-url') && localKb.snapshotEntries) {
        const curated = await localKb.snapshotEntries();
        kbPersisted = persistSuperviseKbLessons(abs, curated);
      }
    }

    const payload = {
      mode: 'workbench',
      ...result,
      accepted: finalAccepted,
      adoptionReason: adoption.reason,
      ...(kbPersisted ? { kbPersisted } : {}),
      rollbackRecord: rollbackRecordPath,
    };
    writeOut(payload, json, () =>
      `supervise ${finalAccepted ? 'accepted' : `stopped without adoption (${adoption.reason})`}: ${result.changedPaths.length} changed file(s), ${result.supervisorModelCalls} supervisor call(s)${rollbackRecordPath ? `, rollback: ${rollbackRecordPath}` : ''}`,
    );
    return finalAccepted ? 0 : 1;
  } finally {
    if (supervisorSession !== executorSession) await supervisorSession.close();
    await executorSession.close();
  }
}
