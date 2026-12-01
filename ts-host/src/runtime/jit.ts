/**
 * Multi-tier JIT compiler controller & runtime closure cache (`plans/NATLANG_COMPILER.md` §5, §6, W2.3).
 *
 * Portable across Node, Workerd, and Browser (`@noble/hashes/sha256`, no Node built-ins).
 * Tier choice is a `pluggable` policy (crisp default + natural-language override).
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { pluggable, suppliedNl, type PluggableSetting } from './pluggable.js';

export type JitTier = '0' | '0.5' | '1' | '1.5' | '2' | 'crisp';

export interface SiteStats {
  siteId: string;
  callCount: number;
  verifiedExampleCount: number;
  refinementFailureRate: number;
  meanDecisionConfidence: number | null;
  repairRate: number;
  isSynthesizedLiteral: boolean;
  hasCrispFastPath: boolean;
  hasCompiledWeights: boolean;
  hasTier15Weights: boolean;
  hasTier2Weights: boolean;
  compilerAvailable: boolean;
}

export interface TierThresholds {
  /** Minimum calls before promoting from Tier 0 -> Tier 0.5 primed state. */
  primedMinCalls?: number;
  /** Minimum calls before promoting to Tier 1 compiled weights (synthesized literals compile at 0). */
  compileMinCalls?: number;
  /** Minimum verified examples to recommend Tier 1.5 latent-manifold TTT. */
  refineMinExamples?: number;
  /** Minimum verified examples to recommend Tier 2 full tune. */
  tuneMinExamples?: number;
  /** Refinement failure rate above which a site escalates toward refinement/tuning. */
  failureRateThreshold?: number;
  /** Decision confidence floor below which a site escalates toward refinement/tuning. */
  confidenceFloor?: number;
}

export interface CompiledProvenance {
  siteId: string;
  headerSha: string;
  compilerSha: string;
  policySha: string;
  baseGgufSha256?: string;
  kbGeneration?: string;
}

export interface VariationalRolloutRecord {
  query_key?: number[];
  query_text?: string;
  query_taps?: number[][];
  sample_variational: boolean;
  sample_retrieval: boolean;
  retrieval_temperature: number;
  entries: Array<Record<string, unknown>>;
}

export interface CompiledSiteEntry {
  cacheKey: string;
  tier: '0.5' | '1' | '1.5' | '2';
  provenance: CompiledProvenance;
  adapterId: string | null;
  nativeStateId: string | null;
  createdAtMs: number;
  hits: number;
  variationalRollout?: VariationalRolloutRecord;
}

const textEncoder = new TextEncoder();

/** Deterministic SHA-256 hex digest of UTF-8 text (browser/workerd/Node portable). */
export function sha256Hex(text: string): string {
  return bytesToHex(sha256(textEncoder.encode(text)));
}

/** Exact provenance cache key binding site, header, compiler, policy, base GGUF, and optional KB generation. */
export function compiledCacheKey(p: CompiledProvenance): string {
  const canonical = JSON.stringify({
    baseGgufSha256: p.baseGgufSha256 ?? '',
    compilerSha: p.compilerSha,
    headerSha: p.headerSha,
    ...(p.kbGeneration !== undefined && p.kbGeneration !== '' ? { kbGeneration: p.kbGeneration } : {}),
    policySha: p.policySha,
    siteId: p.siteId,
  });
  return sha256Hex(canonical);
}

/** Crisp tier-selection policy (hot-path twin of `chooseTier.nl`). */
export function chooseTierCrisp(stats: SiteStats, thresholds: TierThresholds = {}): JitTier {
  const primedMin = thresholds.primedMinCalls ?? 2;
  const compileMin = thresholds.compileMinCalls ?? 3;
  const refineMin = thresholds.refineMinExamples ?? 5;
  const tuneMin = thresholds.tuneMinExamples ?? 100;
  const failThresh = thresholds.failureRateThreshold ?? 0.15;
  const confFloor = thresholds.confidenceFloor ?? 0.75;

  if (stats.hasCrispFastPath) return 'crisp';
  if (stats.hasTier2Weights) return '2';
  if (stats.hasTier15Weights) return '1.5';

  const struggling =
    stats.refinementFailureRate >= failThresh ||
    stats.repairRate >= failThresh ||
    (stats.meanDecisionConfidence !== null && stats.meanDecisionConfidence < confFloor);

  if (stats.verifiedExampleCount >= tuneMin && struggling) return '2';
  if (stats.compilerAvailable && stats.verifiedExampleCount >= refineMin && (struggling || !stats.hasCompiledWeights)) {
    return '1.5';
  }
  if (stats.hasCompiledWeights) return '1';
  if (stats.compilerAvailable && (stats.isSynthesizedLiteral || stats.callCount >= compileMin)) {
    return '1';
  }
  if (stats.callCount >= primedMin) return '0.5';
  return '0';
}

export interface ChooseTierPolicyOptions {
  mode?: PluggableSetting;
  nl?: (stats: SiteStats, thresholds?: TierThresholds) => Promise<JitTier> | JitTier;
  thresholds?: TierThresholds;
}

/** Create the pluggable `chooseTier` policy (crisp default; supports `nl` and `shadow` modes). */
export function createChooseTierPolicy(options: ChooseTierPolicyOptions = {}): (stats: SiteStats) => Promise<JitTier> {
  const thresholds = options.thresholds ?? {};
  const crisp = (stats: SiteStats): JitTier => chooseTierCrisp(stats, thresholds);
  const nl = suppliedNl(options.nl, options.mode, 'crisp', 'jit:chooseTier');
  return pluggable({ crisp, nl }, options.mode, { default: 'crisp', name: 'jit:chooseTier' });
}

/** Bounded LRU cache for compiled site/closure artifacts keyed by exact provenance. */
export class CompiledSiteCache {
  private readonly entries = new Map<string, CompiledSiteEntry>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 1024, ttlMs = 0) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError(`maxEntries must be a positive integer, got ${maxEntries}`);
    }
    this.maxEntries = maxEntries;
    this.ttlMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 0;
  }

  get size(): number {
    return this.entries.size;
  }

  get(provenance: CompiledProvenance, nowMs = Date.now()): CompiledSiteEntry | undefined {
    const key = compiledCacheKey(provenance);
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (this.ttlMs > 0 && (nowMs - hit.createdAtMs) >= this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.entries.delete(key);
    hit.hits += 1;
    this.entries.set(key, hit);
    return hit;
  }

  put(entry: Omit<CompiledSiteEntry, 'cacheKey' | 'hits'>): CompiledSiteEntry {
    const key = compiledCacheKey(entry.provenance);
    const full: CompiledSiteEntry = { ...entry, cacheKey: key, hits: 0 };
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, full);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    return full;
  }

  invalidateAll(): number {
    const removed = this.entries.size;
    this.entries.clear();
    return removed;
  }

  invalidatePolicy(policySha: string): number {
    let removed = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (entry.provenance.policySha === policySha) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

export interface CompileClosureRequest {
  siteId: string;
  resolvedHeaderText: string;
  partialArgsJson?: string;
  compilerSha: string;
  policySha: string;
  baseGgufSha256?: string;
  kbGeneration?: string;
  sampleVariational?: boolean;
  sampleRetrieval?: boolean;
  retrievalTemperature?: number;
  sampleSeed?: number;
}

/**
 * Compile-on-creation hook for runtime-synthesized NL literals (`nl\`...\`` with captures)
 * and static partial applications (`.partial(arg)`, `.in(ctx)`).
 */
const inflightCompiles = new WeakMap<CompiledSiteCache, Map<string, Promise<CompiledSiteEntry>>>();

export async function compileOnCreateClosure(
  cache: CompiledSiteCache,
  req: CompileClosureRequest,
  compileFn: (req: CompileClosureRequest, headerSha: string) => Promise<{
    adapterId: string | null;
    nativeStateId: string | null;
    variationalRollout?: VariationalRolloutRecord;
  }>,
): Promise<CompiledSiteEntry> {
  const combined = req.partialArgsJson
    ? `${req.resolvedHeaderText}\n__NATLANG_PARTIAL__:${req.partialArgsJson}`
    : req.resolvedHeaderText;
  const headerSha = sha256Hex(combined);
  const provenance: CompiledProvenance = {
    siteId: req.siteId,
    headerSha,
    compilerSha: req.compilerSha,
    policySha: req.policySha,
    baseGgufSha256: req.baseGgufSha256,
    ...(req.kbGeneration !== undefined && req.kbGeneration !== '' ? { kbGeneration: req.kbGeneration } : {}),
  };
  const stochastic = Boolean(req.sampleVariational || req.sampleRetrieval);
  if (stochastic) {
    // Bypass LRU cache & inflight deduplication whenever variational/retrieval RL sampling is active
    // so every call / rollout draws fresh latent samples and preserves exact variationalRollout telemetry.
    const built = await compileFn(req, headerSha);
    const seedTag = req.sampleSeed !== undefined ? String(req.sampleSeed) : `${Date.now()}:${Math.random()}`;
    const cacheKey = sha256Hex(`${compiledCacheKey(provenance)}:stoch:${seedTag}`);
    return {
      cacheKey,
      tier: '1',
      provenance,
      adapterId: built.adapterId,
      nativeStateId: built.nativeStateId,
      createdAtMs: Date.now(),
      hits: 0,
      ...(built.variationalRollout !== undefined ? { variationalRollout: built.variationalRollout } : {}),
    };
  }
  const cached = cache.get(provenance);
  if (cached) return cached;

  let pendingMap = inflightCompiles.get(cache);
  if (!pendingMap) {
    pendingMap = new Map();
    inflightCompiles.set(cache, pendingMap);
  }
  const key = `${provenance.siteId}:${provenance.headerSha}:${provenance.compilerSha}:${provenance.policySha}:${provenance.baseGgufSha256 ?? ''}`;
  const existing = pendingMap.get(key);
  if (existing) return existing;

  const task = (async () => {
    const built = await compileFn(req, headerSha);
    return cache.put({
      tier: '1',
      provenance,
      adapterId: built.adapterId,
      nativeStateId: built.nativeStateId,
      createdAtMs: Date.now(),
      ...(built.variationalRollout !== undefined ? { variationalRollout: built.variationalRollout } : {}),
    });
  })();
  pendingMap.set(key, task);
  try {
    return await task;
  } finally {
    pendingMap.delete(key);
  }
}

export interface HttpJitCompilerOptions {
  scopes?: readonly string[];
  excludeTasks?: readonly string[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sampleVariational?: boolean;
  sampleRetrieval?: boolean;
  retrievalTemperature?: number;
  sampleSeed?: number;
  onKbMeta?: (meta: { kbGeneration?: string; kbReloadCount?: number }) => void;
}

export interface JitCompilerConfig {
  cache: CompiledSiteCache;
  compilerSha: string;
  policySha: string;
  baseGgufSha256?: string;
  sampleVariational?: boolean;
  sampleRetrieval?: boolean;
  retrievalTemperature?: number;
  sampleSeed?: number;
  compile: (args: {
    siteId: string;
    resolvedHeaderText: string;
    partialArgsJson?: string;
    messages?: readonly unknown[];
    tools?: readonly unknown[];
    queryText?: string;
    excludeTasks?: readonly string[];
    supportTraces?: readonly string[];
    sampleVariational?: boolean;
    sampleRetrieval?: boolean;
    retrievalTemperature?: number;
    sampleSeed?: number;
  }) => Promise<{
    adapterId: string | null;
    nativeStateId: string | null;
    variationalRollout?: VariationalRolloutRecord;
  }>;
}

export interface HttpJitConfigOptions extends HttpJitCompilerOptions {
  compilerSha?: string;
  policySha?: string;
  baseGgufSha256?: string;
  cache?: CompiledSiteCache;
  cacheMaxEntries?: number;
  /** Cache entry TTL in ms when a live KB is attached (default 30000 ms when server reports hasKb; 0 disables expiry). */
  cacheTtlMs?: number;
}

export interface CompileSiteEnvConfig {
  endpoint: string;
  scopes?: readonly string[];
  excludeTasks?: readonly string[];
  timeoutMs?: number;
  sampleVariational?: boolean;
  sampleRetrieval?: boolean;
  retrievalTemperature?: number;
  sampleSeed?: number;
}

function splitCsvEnv(raw: string | undefined): string[] | undefined {
  if (!raw) return undefined;
  const items = raw.split(',').map(part => part.trim()).filter(Boolean);
  return items.length ? items : undefined;
}

function parseBoolEnv(raw: string | undefined): boolean | undefined {
  const v = raw?.trim().toLowerCase();
  if (!v) return undefined;
  if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
  return undefined;
}

/**
 * Parse live HTTP JIT compile-site settings from an environment map (`NATLANG_COMPILE_SITE_URL`,
 * `NATLANG_COMPILE_SITE_SCOPES`, `NATLANG_COMPILE_SITE_EXCLUDE_TASKS`, `NATLANG_COMPILE_SITE_TIMEOUT_MS`,
 * `NATLANG_COMPILE_SITE_SAMPLE_VARIATIONAL`, `NATLANG_COMPILE_SITE_SAMPLE_RETRIEVAL`,
 * `NATLANG_COMPILE_SITE_RETRIEVAL_TEMPERATURE`, `NATLANG_COMPILE_SITE_SAMPLE_SEED`).
 * Off by default when `NATLANG_COMPILE_SITE_URL` is unset/empty or `NATLANG_COMPILE_SITE=0|off|false`.
 */
export function parseCompileSiteEnv(env: Readonly<Record<string, string | undefined>>): CompileSiteEnvConfig | undefined {
  const toggle = env.NATLANG_COMPILE_SITE?.trim().toLowerCase();
  if (toggle === '0' || toggle === 'off' || toggle === 'false') return undefined;
  const endpoint = env.NATLANG_COMPILE_SITE_URL?.trim();
  if (!endpoint) return undefined;
  const scopes = splitCsvEnv(env.NATLANG_COMPILE_SITE_SCOPES);
  const excludeTasks = splitCsvEnv(env.NATLANG_COMPILE_SITE_EXCLUDE_TASKS);
  const rawTimeout = env.NATLANG_COMPILE_SITE_TIMEOUT_MS?.trim();
  const parsedTimeout = rawTimeout ? Number(rawTimeout) : undefined;
  const timeoutMs = parsedTimeout !== undefined && Number.isFinite(parsedTimeout) && parsedTimeout > 0
    ? parsedTimeout : undefined;
  const sampleVariational = parseBoolEnv(env.NATLANG_COMPILE_SITE_SAMPLE_VARIATIONAL);
  const sampleRetrieval = parseBoolEnv(env.NATLANG_COMPILE_SITE_SAMPLE_RETRIEVAL);
  const rawTemp = env.NATLANG_COMPILE_SITE_RETRIEVAL_TEMPERATURE?.trim();
  const parsedTemp = rawTemp ? Number(rawTemp) : undefined;
  const retrievalTemperature = parsedTemp !== undefined && Number.isFinite(parsedTemp) && parsedTemp > 0
    ? parsedTemp : undefined;
  const rawSeed = env.NATLANG_COMPILE_SITE_SAMPLE_SEED?.trim();
  const parsedSeed = rawSeed ? Number(rawSeed) : undefined;
  const sampleSeed = parsedSeed !== undefined && Number.isInteger(parsedSeed) ? parsedSeed : undefined;
  return {
    endpoint,
    ...(scopes ? { scopes } : {}),
    ...(excludeTasks ? { excludeTasks } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(sampleVariational !== undefined ? { sampleVariational } : {}),
    ...(sampleRetrieval !== undefined ? { sampleRetrieval } : {}),
    ...(retrievalTemperature !== undefined ? { retrievalTemperature } : {}),
    ...(sampleSeed !== undefined ? { sampleSeed } : {}),
  };
}

/**
 * Create a live Mode-P T3 HTTP JIT compiler callback backed by `natlang_neuralese.compiler.t3_server`
 * (`POST /v1/natlang/compile-site`). Plugs directly into `NatlangRuntimeOptions.compiler.jit.compile`.
 */
export function createHttpJitCompiler(
  endpoint: string,
  options: HttpJitCompilerOptions = {},
): JitCompilerConfig['compile'] {
  const baseUrl = endpoint.replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  return async args => {
    const controller = timeoutMs > 0 ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      const mergedExcludeTasks = (options.excludeTasks?.length || args.excludeTasks?.length)
        ? [...new Set([...(options.excludeTasks ?? []), ...(args.excludeTasks ?? [])])]
        : undefined;
      const sampleVariational = args.sampleVariational ?? options.sampleVariational;
      const sampleRetrieval = args.sampleRetrieval ?? options.sampleRetrieval;
      const retrievalTemperature = args.retrievalTemperature ?? options.retrievalTemperature
        ?? ((sampleVariational || sampleRetrieval) ? 0.25 : undefined);
      const sampleSeed = args.sampleSeed ?? options.sampleSeed;
      const response = await doFetch(`${baseUrl}/v1/natlang/compile-site`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          site_id: args.siteId,
          header: args.resolvedHeaderText,
          ...(args.messages ? { messages: args.messages } : {}),
          ...(args.tools ? { tools: args.tools } : {}),
          ...(args.queryText ? { query_text: args.queryText } : {}),
          ...(args.partialArgsJson ? { partial_args_json: args.partialArgsJson } : {}),
          ...(options.scopes ? { scopes: options.scopes } : {}),
          ...(mergedExcludeTasks ? { exclude_tasks: mergedExcludeTasks } : {}),
          ...(args.supportTraces?.length ? { support_traces: args.supportTraces } : {}),
          ...(sampleVariational !== undefined ? { sample_variational: sampleVariational } : {}),
          ...(sampleRetrieval !== undefined ? { sample_retrieval: sampleRetrieval } : {}),
          ...(retrievalTemperature !== undefined ? { retrieval_temperature: retrievalTemperature } : {}),
          ...(sampleSeed !== undefined ? { sample_seed: sampleSeed } : {}),
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`T3 compile-site failed (${response.status}): ${text.slice(0, 200)}`);
      }
      const payload = await response.json() as {
        adapterId?: string | null;
        nativeStateId?: string | null;
        kbGeneration?: string | number | null;
        kbReloadCount?: number | null;
        variationalRollout?: VariationalRolloutRecord;
      };
      const kbGen = payload.kbGeneration !== undefined && payload.kbGeneration !== null
        ? String(payload.kbGeneration)
        : undefined;
      const kbReloadCount = typeof payload.kbReloadCount === 'number' ? payload.kbReloadCount : undefined;
      if (options.onKbMeta) options.onKbMeta({ kbGeneration: kbGen, kbReloadCount });
      return {
        adapterId: payload.adapterId ?? null,
        nativeStateId: payload.nativeStateId ?? null,
        ...(payload.variationalRollout !== undefined ? { variationalRollout: payload.variationalRollout } : {}),
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

async function probeHealthEndpoint(
  url: string,
  doFetch: typeof fetch,
  timeoutMs: number,
): Promise<{
  compilerSha?: string;
  policySha?: string;
  hasKb?: boolean;
  kbGeneration?: string;
  kbReloadCount?: number;
} | null> {
  const controller = timeoutMs > 0 ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const response = await doFetch(url, {
      method: 'GET',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) return null;
    const payload = await response.json() as {
      compilerSha?: unknown;
      policySha?: unknown;
      hasKb?: unknown;
      kbGeneration?: unknown;
      kbReloadCount?: unknown;
    };
    const compilerSha = typeof payload?.compilerSha === 'string' && payload.compilerSha ? payload.compilerSha : undefined;
    const policySha = typeof payload?.policySha === 'string' && payload.policySha ? payload.policySha : undefined;
    if (!compilerSha && !policySha) return null;
    const hasKb = typeof payload?.hasKb === 'boolean' ? payload.hasKb : undefined;
    const kbGeneration = (payload?.kbGeneration !== undefined && payload?.kbGeneration !== null)
      ? String(payload.kbGeneration) : undefined;
    const kbReloadCount = typeof payload?.kbReloadCount === 'number' ? payload.kbReloadCount : undefined;
    return {
      ...(compilerSha ? { compilerSha } : {}),
      ...(policySha ? { policySha } : {}),
      ...(hasKb !== undefined ? { hasKb } : {}),
      ...(kbGeneration !== undefined ? { kbGeneration } : {}),
      ...(kbReloadCount !== undefined ? { kbReloadCount } : {}),
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Build a complete `NatlangRuntimeOptions.compiler.jit` config for a live Mode-P T3 compile-site server.
 *
 * Auto-discovers `compilerSha` and `policySha` by probing `GET ${baseUrl}/v1/natlang/compile-site/health`
 * (co-hosted on `serve_native_checkpoint.py`) and falling back to `GET ${baseUrl}/health` (standalone
 * `t3_server.py`), unless both SHAs are explicitly provided in `options`.
 */
export async function createHttpJitConfig(
  endpoint: string,
  options: HttpJitConfigOptions = {},
): Promise<JitCompilerConfig> {
  const baseUrl = endpoint.replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  let compilerSha = options.compilerSha;
  let policySha = options.policySha;
  let discoveredHasKb = false;
  let lastKbGen: string | undefined;
  let lastKbReload: number | undefined;
  if (!compilerSha || !policySha) {
    const discovered =
      (await probeHealthEndpoint(`${baseUrl}/v1/natlang/compile-site/health`, doFetch, timeoutMs))
      ?? (await probeHealthEndpoint(`${baseUrl}/health`, doFetch, timeoutMs));
    compilerSha ??= discovered?.compilerSha;
    policySha ??= discovered?.policySha;
    discoveredHasKb = Boolean(discovered?.hasKb);
    lastKbGen = discovered?.kbGeneration;
    lastKbReload = discovered?.kbReloadCount;
  }
  if (!compilerSha || !policySha) {
    throw new Error(
      `T3 compile-site health discovery at ${baseUrl} did not provide compilerSha and policySha `
      + '(probed /v1/natlang/compile-site/health and /health)',
    );
  }
  // When a live KB is attached, expire cached site artifacts periodically (default 30s) AND invalidate immediately
  // whenever the server reports a newer kbGeneration or kbReloadCount so post-reload artifacts are never shadowed.
  const effectiveTtlMs = options.cacheTtlMs ?? (discoveredHasKb ? 30_000 : 0);
  const cache = options.cache ?? new CompiledSiteCache(options.cacheMaxEntries ?? 1024, effectiveTtlMs);
  const compile = createHttpJitCompiler(baseUrl, {
    ...(options.scopes ? { scopes: options.scopes } : {}),
    ...(options.excludeTasks ? { excludeTasks: options.excludeTasks } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.sampleVariational !== undefined ? { sampleVariational: options.sampleVariational } : {}),
    ...(options.sampleRetrieval !== undefined ? { sampleRetrieval: options.sampleRetrieval } : {}),
    ...(options.retrievalTemperature !== undefined ? { retrievalTemperature: options.retrievalTemperature } : {}),
    ...(options.sampleSeed !== undefined ? { sampleSeed: options.sampleSeed } : {}),
    onKbMeta: meta => {
      const genChanged = meta.kbGeneration !== undefined && lastKbGen !== undefined && meta.kbGeneration !== lastKbGen;
      const reloadChanged = meta.kbReloadCount !== undefined && lastKbReload !== undefined && meta.kbReloadCount !== lastKbReload;
      if (genChanged || reloadChanged) {
        cache.invalidateAll();
      }
      if (meta.kbGeneration !== undefined) lastKbGen = meta.kbGeneration;
      if (meta.kbReloadCount !== undefined) lastKbReload = meta.kbReloadCount;
      if (options.onKbMeta) options.onKbMeta(meta);
    },
  });
  return {
    cache,
    compilerSha,
    policySha,
    ...(options.baseGgufSha256 ? { baseGgufSha256: options.baseGgufSha256 } : {}),
    ...(options.sampleVariational !== undefined ? { sampleVariational: options.sampleVariational } : {}),
    ...(options.sampleRetrieval !== undefined ? { sampleRetrieval: options.sampleRetrieval } : {}),
    ...(options.retrievalTemperature !== undefined ? { retrievalTemperature: options.retrievalTemperature } : {}),
    ...(options.sampleSeed !== undefined ? { sampleSeed: options.sampleSeed } : {}),
    compile,
  };
}

function normalizeServerBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
}

function isCompileSiteOptedOut(env: Readonly<Record<string, string | undefined>>): boolean {
  const toggle = env.NATLANG_COMPILE_SITE?.trim().toLowerCase();
  return toggle === '0' || toggle === 'off' || toggle === 'false';
}

/**
 * Resolve `NatlangRuntimeOptions.compiler.jit` from environment (`NATLANG_COMPILE_SITE_URL`, etc.), explicit overrides
 * (e.g. CLI `--compile-site-url`), or automatic discovery on the connected model server (`fallbackEndpoint`).
 *
 * Behaviour:
 * - Explicit opt-out (`NATLANG_COMPILE_SITE=0|off|false`): always returns `undefined`.
 * - Explicit endpoint (`overrides.endpoint` or `NATLANG_COMPILE_SITE_URL`): connects to it and fails fast if unhealthy.
 * - Otherwise, if `fallbackEndpoint` (the model server URL) is provided: probes
 *   `GET ${base}/v1/natlang/compile-site/health` once; when the model server co-hosts a live compiler, compile-on-the-fly
 *   enables automatically by default, and when absent (plain model server) it quietly returns `undefined`.
 */
export async function resolveHttpJitConfigFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  overrides: HttpJitConfigOptions & { endpoint?: string; fallbackEndpoint?: string } = {},
): Promise<JitCompilerConfig | undefined> {
  if (isCompileSiteOptedOut(env)) return undefined;
  const fromEnv = parseCompileSiteEnv(env);
  const explicitEndpoint = overrides.endpoint?.trim() || fromEnv?.endpoint;
  const { endpoint: _ignored, fallbackEndpoint, ...rest } = overrides;
  const shared = {
    ...(fromEnv?.scopes ? { scopes: fromEnv.scopes } : {}),
    ...(fromEnv?.excludeTasks ? { excludeTasks: fromEnv.excludeTasks } : {}),
    ...(fromEnv?.timeoutMs !== undefined ? { timeoutMs: fromEnv.timeoutMs } : {}),
    ...(fromEnv?.sampleVariational !== undefined ? { sampleVariational: fromEnv.sampleVariational } : {}),
    ...(fromEnv?.sampleRetrieval !== undefined ? { sampleRetrieval: fromEnv.sampleRetrieval } : {}),
    ...(fromEnv?.retrievalTemperature !== undefined ? { retrievalTemperature: fromEnv.retrievalTemperature } : {}),
    ...(fromEnv?.sampleSeed !== undefined ? { sampleSeed: fromEnv.sampleSeed } : {}),
    ...rest,
  };
  if (explicitEndpoint) {
    return createHttpJitConfig(normalizeServerBaseUrl(explicitEndpoint), shared);
  }
  const candidate = fallbackEndpoint?.trim();
  if (!candidate) return undefined;
  const baseUrl = normalizeServerBaseUrl(candidate);
  const doFetch = shared.fetchImpl ?? globalThis.fetch;
  const probeTimeoutMs = Math.min(shared.timeoutMs ?? 1_500, 3_000);
  const discovered = await probeHealthEndpoint(`${baseUrl}/v1/natlang/compile-site/health`, doFetch, probeTimeoutMs);
  if (!discovered?.compilerSha || !discovered?.policySha) return undefined;
  return createHttpJitConfig(baseUrl, {
    ...shared,
    compilerSha: shared.compilerSha ?? discovered.compilerSha,
    policySha: shared.policySha ?? discovered.policySha,
    ...(shared.cacheTtlMs === undefined && discovered.hasKb ? { cacheTtlMs: 30_000 } : {}),
  });
}
