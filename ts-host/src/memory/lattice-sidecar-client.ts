/**
 * HTTP+JSON client for the local Differentiable Lattice Memory KB Sidecar
 * (`scripts/neuralese_data/serve_lattice_kb_sidecar.py`, backed by `werg/lattice-memory`).
 *
 * Activation & safety contract:
 *  - Set `NATLANG_LATTICE_KB_URL` (e.g. `http://127.0.0.1:8765`) or pass an explicit
 *    `LatticeKbConfig` to enable directly.
 *  - Set `NATLANG_LATTICE_KB_URL=0|off|false` or `NATLANG_LATTICE_KB_DISABLE=1` to disable.
 *  - Outside test runners (`!process.env.NODE_TEST_CONTEXT`), when `NATLANG_LATTICE_KB_URL` is
 *    unset, `resolveActiveLatticeKbClient` performs a fast (150 ms) cached health probe on
 *    `http://127.0.0.1:8765/health` so live `natlang evolve` and pulse eval use the sidecar
 *    automatically whenever it is running while offline unit tests remain 100% hermetic.
 *  - Every operation fails open cleanly so callers can fall back to local neural/hybrid KB.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ExperienceScope, RetrievedExperience } from './experience-kb.js';

export const DEFAULT_LATTICE_KB_URL = 'http://127.0.0.1:8765';
export const LATTICE_STATE_RELATIVE_PATH = '.natlang/kb/lattice_state.pt' as const;

const DEFAULT_LATTICE_TIMEOUT_MS = 5_000;
const DEFAULT_MERGE_TIMEOUT_MS = 20_000;
const AUTO_PROBE_TIMEOUT_MS = 150;
const AUTO_PROBE_CACHE_TTL_MS = 30_000;

export type LatticeKbConfig = {
  /** Base URL of the lattice KB sidecar (e.g. `http://127.0.0.1:8765`). */
  url: string;
  /** Request timeout in milliseconds (default 5_000 for query/write, 20_000 for merge). */
  timeoutMs?: number;
  /** Optional custom fetch implementation (useful for unit tests). */
  fetchImpl?: typeof fetch;
};

export type LatticeKbEntryPayload = {
  recordId: string;
  scope: ExperienceScope;
  kind: 'success' | 'repair' | 'doc' | 'guidance';
  text: string;
  taskIds: readonly string[];
  sourceGroups: readonly string[];
  weight: number;
  uses: number;
  observedLift: number;
  createdAt: string;
  updatedAt: string;
  embedding?: readonly number[];
};

export type LatticeKbHit = RetrievedExperience & {
  latticeScore?: number;
  latticeCosine?: number;
  embedCosine?: number;
  lexicalScore?: number;
};

export type LatticeKbTelemetry = {
  schema: string;
  kbHitRate: number;
  latticeConfidence: number;
  occupancy: number;
  latticeHit: boolean;
  activeNodes: number;
  activeSlots: number;
  totalSlots: number;
  loadFactor: number;
  queryMs: number;
  entryCount: number;
  eligibleCount: number;
};

export type LatticeKbHealthResult = {
  ok: boolean;
  status: string;
  version: string;
  schema: string;
  stateSchema?: string;
  dtype?: string;
  keyDim?: number;
  simplexDim?: number;
  depths?: number[];
  neuralWalker?: boolean;
  scratchpadDim?: number;
  pid: number;
  rssMb: number;
  loadedBanks: number;
  maxBanks: number;
  activeNodesTotal: number;
  kbHitRate: number;
  totalQueries: number;
  totalWrites: number;
  totalMerges: number;
  routerFingerprint: string;
  embedderVersion: string;
  uptimeS: number;
};

export type LatticeKbWriteRequest = {
  namespace?: string;
  domainRoot?: string;
  entries?: readonly LatticeKbEntryPayload[];
  removeIds?: readonly string[];
  replaceAll?: boolean;
  compact?: boolean;
  persist?: boolean;
  savePath?: string;
};

export type LatticeKbWriteResult = {
  ok: boolean;
  namespace: string;
  written: number;
  removed: number;
  entryCount: number;
  entriesDigest: string;
  activeNodes: number;
  activeSlots: number;
  totalSlots: number;
  loadFactor: number;
  writeMs: number;
  savedPath: string | null;
};

export type LatticeKbQueryRequest = {
  namespace?: string;
  domainRoot?: string;
  query: string;
  scopes?: readonly ExperienceScope[];
  domain?: string;
  activePackages?: readonly string[];
  repoSha?: string;
  excludeTasks?: readonly string[];
  excludeSourceGroups?: readonly string[];
  topK?: number;
  minSimilarity?: number;
  queryEmbedding?: readonly number[];
  entries?: readonly LatticeKbEntryPayload[];
  entriesDigest?: string;
  autoHydrate?: boolean;
};

export type LatticeKbQueryResult = {
  ok: boolean;
  namespace: string;
  retrievalMode: 'lattice';
  hits: LatticeKbHit[];
  telemetry: LatticeKbTelemetry;
};

export type LatticeMergeMode = 'pushdown' | 'residual' | 'mass_weighted';

export type LatticeMergeDiagnostics = {
  activeSlotsBefore: number;
  activeSlotsAfter: number;
  totalSlots: number;
  pushedLevels: number;
  sourcesMerged: number;
  mergeMode: LatticeMergeMode;
};

export type LatticeKbMergeRequest = {
  target: string;
  sources: readonly string[];
  mergeMode?: LatticeMergeMode;
  excludeTasks?: readonly string[];
  excludeSourceGroups?: readonly string[];
  targetEntries?: readonly LatticeKbEntryPayload[];
  sourceEntriesMap?: Readonly<Record<string, readonly LatticeKbEntryPayload[]>>;
  persist?: boolean;
  savePath?: string;
};

export type LatticeKbMergeResult = {
  ok: boolean;
  target: string;
  sourcesMerged: string[];
  mergeMode: LatticeMergeMode;
  entriesAdded: number;
  entriesUpdated: number;
  skippedExcluded: number;
  entryCount: number;
  activeNodes: number;
  activeSlots: number;
  totalSlots: number;
  mergeMs: number;
  savedPath: string | null;
  mergeDiagnostics: LatticeMergeDiagnostics;
};

export type LatticeKbSaveResult = {
  ok: boolean;
  namespace: string;
  savedPath: string;
  sizeBytes: number;
  entryCount: number;
  activeNodes: number;
};

export type LatticeKbLoadResult = {
  ok: boolean;
  namespace: string;
  loadedFrom: string;
  hydratedFromStore: boolean;
  rebuiltForRouter: boolean;
  entryCount: number;
  entriesDigest: string;
  activeNodes: number;
  loadMs: number;
};

export type LatticeKbStatsResult = {
  ok: boolean;
  namespace?: string;
  loaded?: boolean;
  rssMb?: number;
  loadedBanks?: number;
  activeNodesTotal?: number;
  activeNodes?: number;
  kbHitRate?: number;
  avgQueryMs?: number;
  entryCount?: number;
  totalQueries?: number;
  totalWrites?: number;
  totalMerges?: number;
  raw: Record<string, unknown>;
};

function isDisabledValue(raw: string | undefined): boolean {
  if (!raw) return false;
  const norm = raw.trim().toLowerCase();
  return norm === '0' || norm === 'false' || norm === 'off' || norm === 'no' || norm === 'disabled';
}

function isTestRunnerEnv(env: Readonly<Record<string, string | undefined>>): boolean {
  return Boolean(
    env.NODE_TEST_CONTEXT ||
      env.VITEST ||
      env.JEST_WORKER_ID ||
      env.NATLANG_DISABLE_LATTICE_AUTO_PROBE === '1',
  );
}

/**
 * Resolve an explicitly configured Lattice KB sidecar URL from options or `NATLANG_LATTICE_KB_URL`.
 * Returns `undefined` when explicitly disabled or unconfigured.
 */
export function resolveLatticeKbConfig(
  explicit?: LatticeKbConfig,
  env: Readonly<Record<string, string | undefined>> = process.env,
): LatticeKbConfig | undefined {
  if (isDisabledValue(env.NATLANG_LATTICE_KB_DISABLE === '1' ? '0' : env.NATLANG_LATTICE_KB_URL)) {
    return undefined;
  }
  if (explicit?.url?.trim()) {
    return {
      ...explicit,
      url: explicit.url.trim().replace(/\/+$/, ''),
    };
  }
  const envUrl = env.NATLANG_LATTICE_KB_URL?.trim();
  if (!envUrl) return undefined;
  return {
    url: envUrl.replace(/\/+$/, ''),
    ...(explicit?.timeoutMs !== undefined ? { timeoutMs: explicit.timeoutMs } : {}),
    ...(explicit?.fetchImpl ? { fetchImpl: explicit.fetchImpl } : {}),
  };
}

let autoProbeCache: { url: string; available: boolean; checkedAt: number } | null = null;

/** Reset the cached localhost auto-discovery probe (primarily for tests). */
export function resetLatticeKbProbeCache(): void {
  autoProbeCache = null;
}

/**
 * Fast synchronous check indicating whether a Lattice KB sidecar is explicitly configured
 * or (outside test runners) potentially running on `DEFAULT_LATTICE_KB_URL`.
 */
export function isLatticeKbConfiguredOrMaybeLive(
  explicit?: LatticeKbConfig,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (resolveLatticeKbConfig(explicit, env)) return true;
  if (isDisabledValue(env.NATLANG_LATTICE_KB_DISABLE === '1' ? '0' : env.NATLANG_LATTICE_KB_URL)) {
    return false;
  }
  if (isTestRunnerEnv(env)) return false;
  if (
    autoProbeCache &&
    autoProbeCache.url === DEFAULT_LATTICE_KB_URL &&
    Date.now() - autoProbeCache.checkedAt < AUTO_PROBE_CACHE_TTL_MS
  ) {
    return autoProbeCache.available;
  }
  return true;
}

/**
 * Resolve an active `LatticeKbSidecarClient`:
 *  1. Uses explicit `config` or `NATLANG_LATTICE_KB_URL` directly when set.
 *  2. Outside test runners, probes `http://127.0.0.1:8765/health` (150 ms timeout, cached 30 s)
 *     so live `natlang evolve` & pulse eval automatically attach whenever the sidecar is up.
 */
export async function resolveActiveLatticeKbClient(
  explicit?: LatticeKbConfig,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<LatticeKbSidecarClient | undefined> {
  const configured = resolveLatticeKbConfig(explicit, env);
  if (configured) return new LatticeKbSidecarClient(configured);
  if (isDisabledValue(env.NATLANG_LATTICE_KB_DISABLE === '1' ? '0' : env.NATLANG_LATTICE_KB_URL)) {
    return undefined;
  }
  if (isTestRunnerEnv(env)) return undefined;

  const probeUrl = DEFAULT_LATTICE_KB_URL;
  const now = Date.now();
  if (autoProbeCache && autoProbeCache.url === probeUrl && now - autoProbeCache.checkedAt < AUTO_PROBE_CACHE_TTL_MS) {
    return autoProbeCache.available
      ? new LatticeKbSidecarClient({ url: probeUrl, fetchImpl: explicit?.fetchImpl, timeoutMs: explicit?.timeoutMs })
      : undefined;
  }

  const probeClient = new LatticeKbSidecarClient({
    url: probeUrl,
    timeoutMs: AUTO_PROBE_TIMEOUT_MS,
    fetchImpl: explicit?.fetchImpl,
  });
  try {
    const health = await probeClient.health();
    const available = Boolean(health.ok);
    autoProbeCache = { url: probeUrl, available, checkedAt: Date.now() };
    return available
      ? new LatticeKbSidecarClient({ url: probeUrl, fetchImpl: explicit?.fetchImpl, timeoutMs: explicit?.timeoutMs })
      : undefined;
  } catch {
    autoProbeCache = { url: probeUrl, available: false, checkedAt: Date.now() };
    return undefined;
  }
}

export function createLatticeKbClient(
  explicit?: LatticeKbConfig,
  env: Readonly<Record<string, string | undefined>> = process.env,
): LatticeKbSidecarClient | undefined {
  const cfg = resolveLatticeKbConfig(explicit, env);
  return cfg ? new LatticeKbSidecarClient(cfg) : undefined;
}

export function latticeStatePath(projectRoot: string): string {
  return join(resolve(projectRoot), LATTICE_STATE_RELATIVE_PATH);
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function parseMergeMode(raw: unknown): LatticeMergeMode {
  if (raw === 'mass_weighted' || raw === 'residual') return raw;
  return 'pushdown';
}

function parseMergeDiagnostics(raw: Record<string, unknown> | undefined): LatticeMergeDiagnostics {
  const d = raw ?? {};
  return {
    activeSlotsBefore: asNum(d.active_slots_before),
    activeSlotsAfter: asNum(d.active_slots_after),
    totalSlots: asNum(d.total_slots),
    pushedLevels: asNum(d.pushed_levels),
    sourcesMerged: asNum(d.sources_merged),
    mergeMode: parseMergeMode(d.merge_mode),
  };
}

export class LatticeKbSidecarClient {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(config: LatticeKbConfig) {
    this.baseUrl = config.url.trim().replace(/\/+$/, '');
    this.timeoutMs = Math.max(100, Math.floor(config.timeoutMs ?? DEFAULT_LATTICE_TIMEOUT_MS));
    this.fetchFn = config.fetchImpl ?? globalThis.fetch;
    if (typeof this.fetchFn !== 'function') {
      throw new Error('fetch is unavailable in this runtime for LatticeKbSidecarClient.');
    }
  }

  private async requestJson<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    timeoutMsOverride?: number,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const timeoutMs = Math.max(100, Math.floor(timeoutMsOverride ?? this.timeoutMs));
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error(`Lattice KB sidecar ${method} ${path} timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
    try {
      const resp = await this.fetchFn(url, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
      const text = await resp.text();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new Error(`Lattice KB sidecar ${method} ${path} returned non-JSON (${resp.status}): ${text.slice(0, 200)}`);
      }
      if (!resp.ok || parsed.ok === false) {
        const errMsg = typeof parsed.error === 'string' ? parsed.error : `HTTP ${resp.status}`;
        throw new Error(`Lattice KB sidecar ${method} ${path} failed: ${errMsg}`);
      }
      return parsed as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async health(): Promise<LatticeKbHealthResult> {
    const raw = await this.requestJson<Record<string, unknown>>('GET', '/health');
    return {
      ok: Boolean(raw.ok),
      status: String(raw.status ?? 'ok'),
      version: String(raw.version ?? ''),
      schema: String(raw.schema ?? ''),
      ...(typeof raw.state_schema === 'string' ? { stateSchema: raw.state_schema } : {}),
      ...(typeof raw.dtype === 'string' ? { dtype: raw.dtype } : {}),
      ...(typeof raw.key_dim === 'number' ? { keyDim: raw.key_dim } : {}),
      ...(typeof raw.simplex_dim === 'number' ? { simplexDim: raw.simplex_dim } : {}),
      ...(Array.isArray(raw.depths) ? { depths: raw.depths.map((d) => asNum(d)) } : {}),
      ...(typeof raw.neural_walker === 'boolean' ? { neuralWalker: raw.neural_walker } : {}),
      ...(typeof raw.scratchpad_dim === 'number' ? { scratchpadDim: raw.scratchpad_dim } : {}),
      pid: asNum(raw.pid),
      rssMb: asNum(raw.rss_mb),
      loadedBanks: asNum(raw.loaded_banks),
      maxBanks: asNum(raw.max_banks),
      activeNodesTotal: asNum(raw.active_nodes_total),
      kbHitRate: asNum(raw.kb_hit_rate),
      totalQueries: asNum(raw.total_queries),
      totalWrites: asNum(raw.total_writes),
      totalMerges: asNum(raw.total_merges),
      routerFingerprint: String(raw.router_fingerprint ?? ''),
      embedderVersion: String(raw.embedder_version ?? ''),
      uptimeS: asNum(raw.uptime_s),
    };
  }

  async write(req: LatticeKbWriteRequest): Promise<LatticeKbWriteResult> {
    const raw = await this.requestJson<Record<string, unknown>>('POST', '/v1/kb/write', {
      ...(req.namespace ? { namespace: req.namespace } : {}),
      ...(req.domainRoot ? { domain_root: resolve(req.domainRoot) } : {}),
      ...(req.entries ? { entries: req.entries } : {}),
      ...(req.removeIds?.length ? { remove_ids: [...req.removeIds] } : {}),
      ...(req.replaceAll !== undefined ? { replace_all: req.replaceAll } : {}),
      ...(req.compact !== undefined ? { compact: req.compact } : {}),
      ...(req.persist !== undefined ? { persist: req.persist } : {}),
      ...(req.savePath ? { save_path: resolve(req.savePath) } : {}),
    });
    return {
      ok: Boolean(raw.ok),
      namespace: String(raw.namespace ?? ''),
      written: asNum(raw.written),
      removed: asNum(raw.removed),
      entryCount: asNum(raw.entry_count),
      entriesDigest: String(raw.entries_digest ?? ''),
      activeNodes: asNum(raw.active_nodes),
      activeSlots: asNum(raw.active_slots ?? raw.active_nodes),
      totalSlots: asNum(raw.total_slots),
      loadFactor: asNum(raw.load_factor),
      writeMs: asNum(raw.write_ms),
      savedPath: typeof raw.saved_path === 'string' ? raw.saved_path : null,
    };
  }

  async query(req: LatticeKbQueryRequest): Promise<LatticeKbQueryResult> {
    const raw = await this.requestJson<Record<string, unknown>>('POST', '/v1/kb/query', {
      ...(req.namespace ? { namespace: req.namespace } : {}),
      ...(req.domainRoot ? { domain_root: resolve(req.domainRoot) } : {}),
      query: req.query,
      ...(req.scopes?.length ? { scopes: [...req.scopes] } : {}),
      ...(req.domain ? { domain: req.domain } : {}),
      ...(req.activePackages !== undefined ? { activePackages: [...req.activePackages] } : {}),
      ...(req.repoSha ? { repoSha: req.repoSha } : {}),
      ...(req.excludeTasks?.length ? { excludeTasks: [...req.excludeTasks] } : {}),
      ...(req.excludeSourceGroups?.length ? { excludeSourceGroups: [...req.excludeSourceGroups] } : {}),
      ...(req.topK !== undefined ? { topK: req.topK } : {}),
      ...(req.minSimilarity !== undefined ? { minSimilarity: req.minSimilarity } : {}),
      ...(req.queryEmbedding?.length ? { queryEmbedding: [...req.queryEmbedding] } : {}),
      ...(req.entries ? { entries: req.entries } : {}),
      ...(req.entriesDigest ? { entriesDigest: req.entriesDigest } : {}),
      ...(req.autoHydrate !== undefined ? { autoHydrate: req.autoHydrate } : {}),
    });
    const rawHits = Array.isArray(raw.hits) ? (raw.hits as Record<string, unknown>[]) : [];
    const hits: LatticeKbHit[] = rawHits.map((h) => ({
      recordId: String(h.recordId ?? ''),
      scope: String(h.scope ?? 'natlang:global') as ExperienceScope,
      kind: (h.kind === 'success' || h.kind === 'repair' || h.kind === 'doc' || h.kind === 'guidance'
        ? h.kind
        : 'repair') as LatticeKbHit['kind'],
      text: String(h.text ?? ''),
      taskIds: Array.isArray(h.taskIds) ? h.taskIds.map(String) : [],
      similarity: asNum(h.similarity),
      weight: asNum(h.weight, 1),
      ...(typeof h.latticeScore === 'number' ? { latticeScore: h.latticeScore } : {}),
      ...(typeof h.latticeCosine === 'number' ? { latticeCosine: h.latticeCosine } : {}),
      ...(typeof h.embedCosine === 'number' ? { embedCosine: h.embedCosine } : {}),
      ...(typeof h.lexicalScore === 'number' ? { lexicalScore: h.lexicalScore } : {}),
    }));
    const t = (raw.telemetry ?? {}) as Record<string, unknown>;
    return {
      ok: Boolean(raw.ok),
      namespace: String(raw.namespace ?? ''),
      retrievalMode: 'lattice',
      hits,
      telemetry: {
        schema: String(t.schema ?? ''),
        kbHitRate: asNum(t.kb_hit_rate),
        latticeConfidence: asNum(t.lattice_confidence),
        occupancy: asNum(t.occupancy),
        latticeHit: Boolean(t.lattice_hit),
        activeNodes: asNum(t.active_nodes),
        activeSlots: asNum(t.active_slots ?? t.active_nodes),
        totalSlots: asNum(t.total_slots),
        loadFactor: asNum(t.load_factor),
        queryMs: asNum(t.query_ms),
        entryCount: asNum(t.entry_count),
        eligibleCount: asNum(t.eligible_count),
      },
    };
  }

  async merge(req: LatticeKbMergeRequest): Promise<LatticeKbMergeResult> {
    const raw = await this.requestJson<Record<string, unknown>>(
      'POST',
      '/v1/kb/merge',
      {
        target: req.target.startsWith('/') || req.target.startsWith('.') ? resolve(req.target) : req.target,
        sources: req.sources.map((s) => (s.startsWith('/') || s.startsWith('.') ? resolve(s) : s)),
        merge_mode: req.mergeMode ?? 'pushdown',
        ...(req.excludeTasks?.length ? { exclude_tasks: [...req.excludeTasks] } : {}),
        ...(req.excludeSourceGroups?.length ? { exclude_source_groups: [...req.excludeSourceGroups] } : {}),
        ...(req.targetEntries ? { target_entries: req.targetEntries } : {}),
        ...(req.sourceEntriesMap ? { source_entries_map: req.sourceEntriesMap } : {}),
        persist: req.persist ?? true,
        ...(req.savePath ? { save_path: resolve(req.savePath) } : {}),
      },
      Math.max(this.timeoutMs, DEFAULT_MERGE_TIMEOUT_MS),
    );
    return {
      ok: Boolean(raw.ok),
      target: String(raw.target ?? ''),
      sourcesMerged: Array.isArray(raw.sources_merged) ? raw.sources_merged.map(String) : [],
      mergeMode: parseMergeMode(raw.merge_mode),
      entriesAdded: asNum(raw.entries_added),
      entriesUpdated: asNum(raw.entries_updated),
      skippedExcluded: asNum(raw.skipped_excluded),
      entryCount: asNum(raw.entry_count),
      activeNodes: asNum(raw.active_nodes),
      activeSlots: asNum(raw.active_slots ?? raw.active_nodes),
      totalSlots: asNum(raw.total_slots),
      mergeMs: asNum(raw.merge_ms),
      savedPath: typeof raw.saved_path === 'string' ? raw.saved_path : null,
      mergeDiagnostics: parseMergeDiagnostics(raw.merge_diagnostics as Record<string, unknown> | undefined),
    };
  }

  async save(namespaceOrRoot: string, path?: string): Promise<LatticeKbSaveResult> {
    const isFsPath = namespaceOrRoot.startsWith('/') || namespaceOrRoot.startsWith('.');
    const resolved = isFsPath ? resolve(namespaceOrRoot) : namespaceOrRoot;
    const raw = await this.requestJson<Record<string, unknown>>('POST', '/v1/kb/save', {
      namespace: resolved,
      ...(isFsPath ? { domain_root: resolved } : {}),
      ...(path ? { path: resolve(path) } : {}),
    });
    return {
      ok: Boolean(raw.ok),
      namespace: String(raw.namespace ?? ''),
      savedPath: String(raw.saved_path ?? ''),
      sizeBytes: asNum(raw.size_bytes),
      entryCount: asNum(raw.entry_count),
      activeNodes: asNum(raw.active_nodes),
    };
  }

  async load(
    namespaceOrRoot: string,
    options: { path?: string; hydrateStoreJson?: boolean; persistIfHydrated?: boolean } = {},
  ): Promise<LatticeKbLoadResult> {
    const isFsPath = namespaceOrRoot.startsWith('/') || namespaceOrRoot.startsWith('.');
    const resolved = isFsPath ? resolve(namespaceOrRoot) : namespaceOrRoot;
    const raw = await this.requestJson<Record<string, unknown>>('POST', '/v1/kb/load', {
      namespace: resolved,
      ...(isFsPath ? { domain_root: resolved } : {}),
      ...(options.path ? { path: resolve(options.path) } : {}),
      hydrate_store_json: options.hydrateStoreJson ?? true,
      persist_if_hydrated: options.persistIfHydrated ?? false,
    });
    return {
      ok: Boolean(raw.ok),
      namespace: String(raw.namespace ?? ''),
      loadedFrom: String(raw.loaded_from ?? ''),
      hydratedFromStore: Boolean(raw.hydrated_from_store),
      rebuiltForRouter: Boolean(raw.rebuilt_for_router),
      entryCount: asNum(raw.entry_count),
      entriesDigest: String(raw.entries_digest ?? ''),
      activeNodes: asNum(raw.active_nodes),
      loadMs: asNum(raw.load_ms),
    };
  }

  async stats(namespace?: string): Promise<LatticeKbStatsResult> {
    const queryStr = namespace ? `?namespace=${encodeURIComponent(namespace)}` : '';
    const raw = await this.requestJson<Record<string, unknown>>('GET', `/v1/kb/stats${queryStr}`);
    return {
      ok: Boolean(raw.ok),
      ...(typeof raw.namespace === 'string' ? { namespace: raw.namespace } : {}),
      ...(typeof raw.loaded === 'boolean' ? { loaded: raw.loaded } : {}),
      ...(typeof raw.rss_mb === 'number' ? { rssMb: raw.rss_mb } : {}),
      ...(typeof raw.loaded_banks === 'number' ? { loadedBanks: raw.loaded_banks } : {}),
      ...(typeof raw.active_nodes_total === 'number' ? { activeNodesTotal: raw.active_nodes_total } : {}),
      ...(typeof raw.active_nodes === 'number' ? { activeNodes: raw.active_nodes } : {}),
      ...(typeof raw.kb_hit_rate === 'number' ? { kbHitRate: raw.kb_hit_rate } : {}),
      ...(typeof raw.avg_query_ms === 'number' ? { avgQueryMs: raw.avg_query_ms } : {}),
      ...(typeof raw.entry_count === 'number' ? { entryCount: raw.entry_count } : {}),
      ...(typeof raw.total_queries === 'number' ? { totalQueries: raw.total_queries } : {}),
      ...(typeof raw.total_writes === 'number' ? { totalWrites: raw.total_writes } : {}),
      ...(typeof raw.total_merges === 'number' ? { totalMerges: raw.total_merges } : {}),
      raw,
    };
  }
}

export type ArenaLatticeMergeReport =
  | ({ skipped: false } & LatticeKbMergeResult)
  | { skipped: true; reason: string };

/**
 * Merge one or more parallel evolve arena lattice memories into `targetRoot` via the live
 * Lattice KB sidecar's analytical dyadic pushdown merger. Fails open cleanly when unavailable.
 */
export async function mergeArenaLattices(options: {
  targetRoot: string;
  sourceRoots: readonly string[];
  excludeTasks?: readonly string[];
  excludeSourceGroups?: readonly string[];
  mergeMode?: LatticeMergeMode;
  persist?: boolean;
  config?: LatticeKbConfig;
  env?: Readonly<Record<string, string | undefined>>;
}): Promise<ArenaLatticeMergeReport> {
  const client = await resolveActiveLatticeKbClient(options.config, options.env);
  if (!client) {
    return { skipped: true, reason: 'lattice KB sidecar not configured or unreachable' };
  }
  const absTarget = resolve(options.targetRoot);
  const absSources = [...new Set(options.sourceRoots.map((r) => resolve(r)).filter((r) => r !== absTarget && existsSync(r)))];
  if (!absSources.length) {
    return { skipped: true, reason: 'no distinct existing source arena roots to merge' };
  }
  try {
    const res = await client.merge({
      target: absTarget,
      sources: absSources,
      mergeMode: options.mergeMode ?? 'pushdown',
      excludeTasks: options.excludeTasks,
      excludeSourceGroups: options.excludeSourceGroups,
      persist: options.persist ?? true,
    });
    return { skipped: false, ...res };
  } catch (err) {
    return {
      skipped: true,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}
