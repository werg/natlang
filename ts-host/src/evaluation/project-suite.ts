/**
 * Zero-boilerplate bridge from any ordinary NatLang project (`examples.json` + `natlang.json` + optional
 * `tune.reward.mjs` / `tune.services.mjs`) to a standard `PreparedSuite`.
 *
 * Allows `natlang eval`, `natlang optimize`, `natlang teach`, `natlang diagnose`, and `natlang supervise`
 * to operate directly on a project directory without writing a separate `suite.ts` harness.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fingerprint } from '../adaptation/identity.js';
import type { ExecutorIdentity } from '../adaptation/types.js';
import { readExamples, type SavedExample } from '../calls/examples.js';
import { buildProject } from '../compiler/node-project.js';
import { formatDiagnostics } from '../compiler/project.js';
import { evaluationProjectFiles } from './project-files.js';
import { loadEvaluationSuite, prepareEvaluationSuite } from './suite.js';
import type { EvaluationCase, EvaluationSuite, PreparedSuite } from './types.js';
type EvaluationSplit = EvaluationCase['split'];

export type ProjectExampleInput = {
  function: string;
  inputs: Record<string, unknown>;
  name?: string;
  reference?: unknown;
};

export type ProjectSuiteOptions = {
  executorIdentity?: ExecutorIdentity;
  executorProfile?: string;
  reflectionProfile?: string;
  decisionProfile?: string;
  components?: EvaluationSuite['components'];
  budget?: EvaluationSuite['budget'];
  includeProtected?: boolean;
};

const DEFAULT_PROJECT_BUDGET: EvaluationSuite['budget'] = {
  maxRollouts: 120,
  maxProposals: 16,
  maxModelCalls: 600,
};

function readProjectName(root: string): string {
  const manifestPath = join(root, 'natlang.json');
  if (existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown };
      if (typeof parsed.name === 'string' && parsed.name.trim()) return parsed.name.trim();
    } catch { /* fall back to directory name */ }
  }
  return basename(root).replace(/[^A-Za-z0-9_.-]/g, '_') || 'program';
}

function resolveProjectEntry(root: string, examples: readonly SavedExample[]): string {
  const manifestPath = join(root, 'natlang.json');
  if (existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { targets?: Record<string, { entry?: string }> };
      const mainEntry = parsed.targets?.main?.entry ?? Object.values(parsed.targets ?? {})[0]?.entry;
      if (typeof mainEntry === 'string' && mainEntry.trim() && existsSync(join(root, mainEntry))) {
        return mainEntry.trim();
      }
    } catch { /* fallback below */ }
  }
  for (const candidate of ['main.ts', 'index.ts', 'main.mjs', 'index.mjs']) {
    if (existsSync(join(root, candidate))) return candidate;
  }
  return examples[0]?.function ?? 'main.ts';
}

/**
 * Partition saved examples deterministically by source group into `train`, `validation`, and `test`.
 * Explicit `split` fields on examples are honored; otherwise groups stay intact on one side of every split.
 */
export function partitionExamplesIntoCases(
  examples: readonly SavedExample[],
  options: { includeProtected?: boolean } = {},
): EvaluationCase<ProjectExampleInput, unknown>[] {
  const labeled = examples.filter((ex) => {
    if (!('expected' in ex) || ex.expected === undefined) return false;
    if (!options.includeProtected && ex.protected === true) return false;
    return true;
  });
  if (!labeled.length) {
    throw new Error('examples.json has no labeled examples (entries with an "expected" field); add cases or run `natlang traces fix CALL --expected JSON`.');
  }

  // Group examples by source group (keeping siblings together).
  const groupOrder: string[] = [];
  const groupRows = new Map<string, Array<{ example: SavedExample; index: number }>>();
  const explicitGroupSplit = new Map<string, EvaluationSplit>();

  for (let i = 0; i < labeled.length; i++) {
    const example = labeled[i]!;
    const group = typeof example.group === 'string' && example.group.trim()
      ? example.group.trim()
      : `example-${i + 1}`;
    if (!groupRows.has(group)) {
      groupRows.set(group, []);
      groupOrder.push(group);
    }
    groupRows.get(group)!.push({ example, index: i });
    const rawSplit = (example as { split?: unknown }).split;
    if (rawSplit === 'train' || rawSplit === 'validation' || rawSplit === 'test') {
      const prev = explicitGroupSplit.get(group);
      if (prev && prev !== rawSplit) {
        throw new Error(`examples.json group "${group}" spans multiple splits (${prev} and ${rawSplit}); keep siblings in one split.`);
      }
      explicitGroupSplit.set(group, rawSplit);
    }
  }

  // Assign splits for groups without an explicit split using deterministic hashing.
  const unassigned = groupOrder
    .filter((g) => !explicitGroupSplit.has(g))
    .sort((a, b) => fingerprint(a).localeCompare(fingerprint(b)));

  const assigned = new Map<string, EvaluationSplit>(explicitGroupSplit);
  if (unassigned.length === 1) {
    assigned.set(unassigned[0]!, 'train');
  } else if (unassigned.length === 2) {
    assigned.set(unassigned[0]!, 'train');
    assigned.set(unassigned[1]!, 'validation');
  } else if (unassigned.length >= 3) {
    const n = unassigned.length;
    const nTest = Math.max(1, Math.round(n * 0.2));
    const nVal = Math.max(1, Math.round(n * 0.2));
    const nTrain = Math.max(1, n - nVal - nTest);
    for (let i = 0; i < n; i++) {
      const g = unassigned[i]!;
      if (i < nTrain) assigned.set(g, 'train');
      else if (i < nTrain + nVal) assigned.set(g, 'validation');
      else assigned.set(g, 'test');
    }
  }

  const cases: EvaluationCase<ProjectExampleInput, unknown>[] = [];
  for (let i = 0; i < labeled.length; i++) {
    const example = labeled[i]!;
    const group = typeof example.group === 'string' && example.group.trim()
      ? example.group.trim()
      : `example-${i + 1}`;
    const split = assigned.get(group) ?? 'train';
    const baseName = typeof example.name === 'string' && example.name.trim()
      ? example.name.trim().replace(/[^A-Za-z0-9_.-]/g, '_')
      : `case-${i + 1}`;
    cases.push({
      id: `${baseName}-${i + 1}`,
      group,
      split,
      input: {
        function: example.function,
        inputs: example.inputs,
        ...(example.name ? { name: example.name } : {}),
        ...(example.reference !== undefined ? { reference: example.reference } : {}),
      },
      expected: example.expected,
    });
  }
  return cases;
}

function generatedSuiteSource(config: {
  id: string;
  programId: string;
  programRoot: string;
  entry: string;
  components: EvaluationSuite['components'];
  cases: readonly EvaluationCase<ProjectExampleInput, unknown>[];
  executorIdentity: ExecutorIdentity;
  budget: EvaluationSuite['budget'];
  models?: EvaluationSuite['models'];
  hasReward: boolean;
  hasServices: boolean;
  nodeIndexUrl: string;
}): string {
  const payload = JSON.stringify({
    id: config.id,
    programId: config.programId,
    programRoot: config.programRoot,
    entry: config.entry,
    components: config.components,
    cases: config.cases,
    executorIdentity: config.executorIdentity,
    budget: config.budget,
    ...(config.models ? { models: config.models } : {}),
  }, null, 2);

  return `// Auto-generated project evaluation suite from examples.json (do not edit by hand).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNatlang } from ${JSON.stringify(config.nodeIndexUrl)};

const CONFIG = ${payload};
const HAS_REWARD = ${JSON.stringify(config.hasReward)};
const HAS_SERVICES = ${JSON.stringify(config.hasServices)};

function stableJson(value) {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v,
  );
}

let cachedReward;
async function loadRewardFn() {
  if (!HAS_REWARD) return null;
  if (cachedReward === undefined) {
    const mod = await import(pathToFileURL(resolve(CONFIG.programRoot, 'tune.reward.mjs')).href);
    cachedReward = typeof mod.default === 'function' ? mod.default : null;
  }
  return cachedReward;
}

let cachedServicesMod;
async function loadServicesMod() {
  if (!HAS_SERVICES) return null;
  if (cachedServicesMod === undefined) {
    cachedServicesMod = await import(pathToFileURL(resolve(CONFIG.programRoot, 'tune.services.mjs')).href);
  }
  return cachedServicesMod;
}

export default {
  id: CONFIG.id,
  program: { root: CONFIG.programRoot, id: CONFIG.programId, entry: CONFIG.entry },
  components: CONFIG.components,
  cases: CONFIG.cases,
  executorIdentity: CONFIG.executorIdentity,
  budget: CONFIG.budget,
  ...(CONFIG.models ? { models: CONFIG.models } : {}),
  fixture: {
    async create(testCase, context) {
      const fnPath = resolve(CONFIG.programRoot, testCase.input.function);
      const callable = loadNatlang(fnPath);
      const servicesMod = await loadServicesMod();
      const extraServices = typeof servicesMod?.default === 'function' ? await servicesMod.default(testCase.input) : undefined;
      return {
        async execute() {
          const def = callable?.definition;
          const args = Array.isArray(def?.params)
            ? def.params.map((param) => testCase.input.inputs?.[param.name])
            : Object.values(testCase.input.inputs ?? {});
          return context.runtime.run(() => callable(...args), extraServices ? { services: extraServices } : undefined);
        },
      };
    },
  },
  async score(testCase, observation) {
    if (observation.outcome !== 'done') {
      return { quality: 0, gates: { completed: false, correct: false } };
    }
    const rewardFn = await loadRewardFn();
    if (rewardFn) {
      const raw = await rewardFn(observation.result, {
        ...testCase.input,
        expected: testCase.expected,
        group: testCase.group,
      });
      const quality = typeof raw === 'boolean' ? (raw ? 1 : 0) : Math.max(0, Math.min(1, Number(raw) || 0));
      return { quality, gates: { completed: true, correct: quality >= 1 } };
    }
    const correct = stableJson(observation.result) === stableJson(testCase.expected);
    return { quality: correct ? 1 : 0, gates: { completed: true, correct } };
  },
};
`;
}

/** Build a standard `PreparedSuite` directly from an ordinary NatLang project directory (`examples.json`). */
export async function loadProjectEvaluationSuite(
  projectDir: string,
  options: ProjectSuiteOptions = {},
): Promise<PreparedSuite> {
  const root = resolve(projectDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`Project directory does not exist: ${projectDir}`);
  }
  const examples = readExamples(root);
  const cases = partitionExamplesIntoCases(examples, { includeProtected: options.includeProtected });
  const programId = readProjectName(root);
  const entry = resolveProjectEntry(root, examples);
  const hasReward = existsSync(join(root, 'tune.reward.mjs'));
  const hasServices = existsSync(join(root, 'tune.services.mjs'));

  // Validate project compiles cleanly before emitting the generated suite.
  const check = buildProject({ project: root, files: evaluationProjectFiles, programId, emit: false, write: false });
  if (!check.ok) throw new Error(formatDiagnostics(check.diagnostics));

  const executorIdentity: ExecutorIdentity = options.executorIdentity ?? {
    id: options.executorProfile ?? 'project-executor',
    configuration: { source: 'project-examples' },
  };
  const models: EvaluationSuite['models'] | undefined =
    options.executorProfile
      ? {
          executor: options.executorProfile,
          ...(options.reflectionProfile ? { reflection: options.reflectionProfile } : {}),
          ...(options.decisionProfile ? { decision: options.decisionProfile } : {}),
        }
      : undefined;

  const suiteDir = join(root, '.natlang', 'adaptation');
  mkdirSync(suiteDir, { recursive: true });
  const generatedPath = join(suiteDir, 'project-suite.generated.mjs');
  const nodeIndexUrl = new URL('../index.js', import.meta.url).href;
  const source = generatedSuiteSource({
    id: `${programId}-examples-v1`,
    programId,
    programRoot: root,
    entry,
    components: options.components ?? 'lambda-only',
    cases,
    executorIdentity,
    budget: options.budget ?? DEFAULT_PROJECT_BUDGET,
    models,
    hasReward,
    hasServices,
    nodeIndexUrl,
  });
  writeFileSync(generatedPath, source, 'utf8');
  const moduleURL = `${pathToFileURL(generatedPath).href}?v=${fingerprint(source).slice(0, 12)}`;
  const imported = await import(moduleURL);
  return prepareEvaluationSuite(imported.default as EvaluationSuite, pathToFileURL(generatedPath).href);
}

/** Load either a custom evaluation suite module (`suite.ts`/`suite.mjs`) OR a project directory (`examples.json`). */
export async function loadEvaluationTarget(
  pathOrDir: string,
  options: ProjectSuiteOptions = {},
): Promise<PreparedSuite> {
  const abs = resolve(pathOrDir);
  if (existsSync(abs) && statSync(abs).isDirectory()) {
    return loadProjectEvaluationSuite(abs, options);
  }
  return loadEvaluationSuite(abs);
}
