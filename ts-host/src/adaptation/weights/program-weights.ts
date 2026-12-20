/**
 * Load a compiled program's weight binding (program-scoped adapters and/or `binding: 'program'` soft states) from
 * either a sealed `natlang.adapters/v1` manifest file or a `natlang_neuralese.tune.build` output directory.
 *
 * Distinct from `model/prompt-states.ts` (`NATLANG_NEURALESE_PROMPT_STATES`), which serves `prompt:*` system pieces:
 * program-level soft states (`binding: 'program'`) belong to a `WeightBinding` so `kernel.ts` / `NodeNativeRuntime`
 * replaces `node.body` (and disclosed skill documents) with the native state sentinel when `hexDigest(text) === textSha256`.
 */
import {
  archiveNativeArtifactFrom,
  decodeNativeTensorArtifact,
  type NativeArtifactSource,
  type NativeModelIdentity,
  type NeuraleseStore,
} from '../../native/neuralese-store.js';
import { WeightBinding } from './binding.js';
import {
  parseManifest,
  sealManifest,
  softStateFile,
  WEIGHTS_SCHEMA,
  type ScopeNode,
  type SoftState,
  type WeightArtifact,
  type WeightBindingEntry,
  type WeightManifest,
} from './manifest.js';

const PROMPT_BINDING_PREFIX = 'prompt:';

export type LoadProgramWeightsOptions = {
  /** Native store to hydrate `.nzs` soft-state wires into when present on disk. */
  readonly store?: NeuraleseStore;
  /** Live executing base identity; used for compatibility check and as base fallback for build fragments. */
  readonly executor?: NativeModelIdentity;
  /** Whether the serving backend imports native states (defaults to true when soft states are present). */
  readonly nativeState?: boolean;
  /** Artifact IDs already attached via request controls (omitted from the WeightBinding to avoid double-application). */
  readonly excludeArtifacts?: ReadonlySet<string>;
  /** Strict WeightBinding resolution. */
  readonly strict?: boolean;
  /** The release publisher already admitted every object to the remote store. */
  readonly publishedOnly?: boolean;
};

type TuneBuildResult = {
  schema?: string;
  program?: { id?: string; buildHash?: string };
  tree?: ScopeNode[];
  bindings?: WeightBindingEntry[];
  scales?: Record<string, number>;
  artifacts?: Array<{
    node?: string;
    artifact: string;
    rank?: number;
    parameterization?: 'native-subspace' | 'free-lora';
    requires?: string[];
  }>;
  softStates?: Array<{
    binding: string;
    kind: 'instructions' | 'skill';
    target?: string | null;
    state: string;
    textSha256: string;
    tokens?: number;
  }>;
  softStateFiles?: Record<string, string>;
  receipt?: { base_native_identity?: NativeModelIdentity };
};

function isNativeIdentity(value: unknown): value is NativeModelIdentity {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return ['architecture', 'checkpoint_sha256', 'embedding_weight_sha256', 'tokenizer_fingerprint']
    .every(key => typeof candidate[key] === 'string' && (candidate[key] as string).length > 0);
}

async function hydrateReleaseObjects(
  baseDir: string,
  softStates: readonly SoftState[],
  softStateFiles: Readonly<Record<string, string>> | undefined,
  artifacts: readonly WeightArtifact[],
  families: readonly { readonly artifact: string }[],
  store: NeuraleseStore | undefined,
  publishedOnly = false,
): Promise<void> {
  if (publishedOnly) {
    if (!store) throw new Error('published program weights require a native store');
    for (const state of softStates) if (!(await store.hasNativeState(state.state)))
      throw new Error(`program-weights-unpublished: ${state.state}`);
    return;
  }
  const artifactIds = [...new Set([...artifacts.map(item => item.artifact), ...families.map(item => item.artifact)])];
  const needsSoft = softStates.length > 0 && Boolean(store?.putNativeStateWire);
  const needsTensors = artifactIds.length > 0 && Boolean(store?.putNativeTensorArtifact);
  if ((!needsSoft && !needsTensors) || !store) return;
  const { existsSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const resolveStatePath = (id: string): string | undefined => {
    const rel = softStateFiles?.[id] ?? softStateFile({ state: id });
    const full = join(baseDir, rel);
    if (existsSync(full)) return full;
    const fallback = join(baseDir, softStateFile({ state: id }));
    return existsSync(fallback) ? fallback : undefined;
  };
  const source: NativeArtifactSource = {
    async getNativeStateWire(id: string) {
      const full = resolveStatePath(id);
      return full ? new Uint8Array(readFileSync(full)) : undefined;
    },
    async getNativeTensorArtifactWire(id: string) {
      const full = join(baseDir, 'artifacts', `${id}.nnt`);
      return existsSync(full) ? new Uint8Array(readFileSync(full)) : undefined;
    },
    async getNativeTensorArtifact(id: string) {
      const full = join(baseDir, 'artifacts', `${id}.nnt`);
      return existsSync(full) ? decodeNativeTensorArtifact(new Uint8Array(readFileSync(full)), id) : undefined;
    },
  };
  if (needsSoft) {
    for (const stateId of new Set(softStates.map(item => item.state))) {
      const full = resolveStatePath(stateId);
      if (!full) continue;
      const saved = await archiveNativeArtifactFrom(source, store, stateId);
      if (saved.id !== stateId) {
        throw new Error(`neuralese-block-integrity: ${full} does not hold state ${stateId}`);
      }
    }
  }
  if (needsTensors) {
    for (const artifactId of artifactIds) {
      const full = join(baseDir, 'artifacts', `${artifactId}.nnt`);
      if (!existsSync(full)) continue;
      const saved = await archiveNativeArtifactFrom(source, store, artifactId);
      if (saved.id !== artifactId) {
        throw new Error(`neuralese-block-integrity: ${full} does not hold artifact ${artifactId}`);
      }
    }
  }
}

/**
 * Load a `WeightBinding` from a sealed `natlang.adapters/v1` manifest JSON file or a `tune.build` output directory.
 * Ignores `prompt:*` soft states (those belong to `NATLANG_NEURALESE_PROMPT_STATES` / `model/prompt-states.ts`).
 */
export async function loadProgramWeights(
  sourcePath: string,
  options: LoadProgramWeightsOptions = {},
): Promise<WeightBinding> {
  const { existsSync, readFileSync, statSync } = await import('node:fs');
  const { dirname, join } = await import('node:path');
  const isDir = statSync(sourcePath).isDirectory();
  const baseDir = isDir ? sourcePath : dirname(sourcePath);
  const resolveDirJson = (dir: string): string => {
    for (const name of ['result.json', 'manifest.json', 'natlang.adapters.json']) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
    return join(dir, 'result.json');
  };
  const jsonPath = isDir ? resolveDirJson(sourcePath) : sourcePath;
  const rawText = readFileSync(jsonPath, 'utf8');
  const parsed = JSON.parse(rawText) as Record<string, unknown>;

  const checkPublished = async (manifest: WeightManifest) => {
    if (!options.publishedOnly) return;
    if (!options.store) throw new Error('published program weights require a native store');
    const ids = new Set([...manifest.artifacts.map(item => item.artifact), ...manifest.families.map(item => item.artifact)]);
    for (const id of ids) if (!(await options.store.hasNativeTensorArtifact(id)))
      throw new Error(`program-weights-unpublished: ${id}`);
  };
  if (parsed.schema === WEIGHTS_SCHEMA) {
    let manifest: WeightManifest = parseManifest(rawText);
    if (options.excludeArtifacts?.size) {
      const kept = manifest.artifacts.filter(item => !options.excludeArtifacts!.has(item.artifact));
      const keptIds = new Set(kept.map(item => item.artifact));
      const { digest: _digest, ...rest } = manifest;
      manifest = sealManifest({
        ...rest,
        artifacts: kept.map(item => ({ ...item, requires: item.requires.filter(dep => keptIds.has(dep)) })),
      });
    }
    await hydrateReleaseObjects(baseDir, manifest.softStates, undefined, manifest.artifacts, manifest.families, options.store, options.publishedOnly);
    await checkPublished(manifest);
    return new WeightBinding(manifest, {
      ...(options.executor ? { executor: options.executor } : {}),
      nativeState: options.nativeState ?? manifest.softStates.length > 0,
      ...(options.strict ? { strict: true } : {}),
    });
  }

  const result = parsed as TuneBuildResult;
  const rawSoft = (result.softStates ?? []).filter(item => !item.binding.startsWith(PROMPT_BINDING_PREFIX));
  const softStates: SoftState[] = rawSoft.map(item => ({
    binding: item.binding,
    kind: item.kind,
    target: item.kind === 'skill' ? (item.target ?? null) : null,
    state: item.state,
    textSha256: item.textSha256,
    tokens: Number.isInteger(item.tokens) && (item.tokens as number) >= 1 ? (item.tokens as number) : 1,
  }));

  const rawArtifacts = (result.artifacts ?? []).filter(item => !options.excludeArtifacts?.has(item.artifact));
  const keptArtifactIds = new Set(rawArtifacts.map(item => item.artifact));
  const artifacts: WeightArtifact[] = rawArtifacts.map(item => ({
    node: item.node ?? 'tree:',
    artifact: item.artifact,
    rank: Number.isInteger(item.rank) && (item.rank as number) >= 1 ? (item.rank as number) : 1,
    parameterization: item.parameterization === 'free-lora' ? 'free-lora' : 'native-subspace',
    requires: (item.requires ?? []).filter(dep => keptArtifactIds.has(dep)),
  }));

  if (!softStates.length && !artifacts.length) {
    throw new Error(`program-weights-empty: ${sourcePath} holds no program adapters or program soft states`);
  }

  const base = isNativeIdentity(result.receipt?.base_native_identity)
    ? result.receipt!.base_native_identity!
    : isNativeIdentity(options.executor)
      ? options.executor
      : undefined;
  if (!base) {
    throw new Error(`program-weights-base-missing: ${sourcePath} lacks a base_native_identity and no executor identity was provided`);
  }

  const hasHierarchy = Array.isArray(result.tree) && result.tree.length > 0 &&
    Array.isArray(result.bindings) && result.bindings.length > 0;
  const tree: ScopeNode[] = hasHierarchy
    ? result.tree!.map(node => ({
      id: node.id,
      level: node.level,
      path: typeof node.path === 'string' ? node.path : '',
      parent: node.parent ?? null,
    }))
    : [{ id: 'tree:', level: 'tree', path: '', parent: null }];
  const treeNodeIds = new Set(tree.map(node => node.id));
  const bindings: WeightBindingEntry[] = hasHierarchy
    ? result.bindings!
      .filter(entry => !entry.id.startsWith(PROMPT_BINDING_PREFIX))
      .map(entry => ({
        id: entry.id,
        component: entry.component,
        ...(entry.site ? { site: entry.site } : {}),
        definitionId: entry.definitionId ?? null,
        contextId: entry.contextId ?? null,
        origin: entry.origin === 'authored-inline' ? 'authored-inline' : 'named',
        ancestry: [...entry.ancestry],
        semanticHash: entry.semanticHash,
      }))
    : [...new Set([...softStates.map(item => item.binding), ...(artifacts.length ? ['program'] : [])])].map(id => ({
      id,
      component: `program::${id}`,
      definitionId: id === 'program' ? 'tree:' : id,
      contextId: null,
      origin: 'named' as const,
      ancestry: ['tree:'],
      semanticHash: id,
    }));
  const scales: Record<string, number> = {};
  if (result.scales && typeof result.scales === 'object') {
    for (const [node, value] of Object.entries(result.scales)) {
      if (treeNodeIds.has(node) && typeof value === 'number' && Number.isFinite(value)) {
        scales[node] = value;
      }
    }
  }
  const program = result.program && typeof result.program.id === 'string' && result.program.id &&
    typeof result.program.buildHash === 'string' && result.program.buildHash
    ? { id: result.program.id, buildHash: result.program.buildHash }
    : { id: 'program:compiled', buildHash: 'compiled' };

  const manifest = sealManifest({
    schema: WEIGHTS_SCHEMA,
    program,
    base: {
      architecture: base.architecture,
      checkpoint_sha256: base.checkpoint_sha256,
      embedding_weight_sha256: base.embedding_weight_sha256,
      tokenizer_fingerprint: base.tokenizer_fingerprint,
    },
    tree,
    bindings,
    artifacts,
    families: [],
    memberships: [],
    softStates,
    scales,
    validatedReductions: [],
    fallback: 'base',
    receipts: {},
  });

  await hydrateReleaseObjects(baseDir, manifest.softStates, result.softStateFiles, manifest.artifacts, manifest.families, options.store, options.publishedOnly);
  await checkPublished(manifest);
  return new WeightBinding(manifest, {
    ...(options.executor ? { executor: options.executor } : {}),
    nativeState: options.nativeState ?? true,
    ...(options.strict ? { strict: true } : {}),
  });
}

/** Program weights manifest or tune.build directory from `NATLANG_PROGRAM_WEIGHTS`, unset or `off` for none. */
export function programWeightsPath(env?: Record<string, string | undefined>): string | undefined {
  const source = env ?? (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const value = source?.NATLANG_PROGRAM_WEIGHTS;
  return value && value !== 'off' ? value : undefined;
}
