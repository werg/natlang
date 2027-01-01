/**
 * Per-package / per-call Disk-Backed MoE adapter routing and API-configured soft prompts.
 *
 * Replaces single-global-adapter serving (`NATLANG_PROGRAM_WEIGHTS`) and env-only soft prompts
 * (`NATLANG_NEURALESE_PROMPT_STATES`) with first-class, per-request adapter selection and
 * domain/package/API soft-prompt configuration usable by ALL ordinary NatLang programs.
 *
 * Platform-neutral: zero Node-only imports, safe in Node, browser, and workerd core builds.
 */
import type { DecisionRequest, DecisionScores, ModelTurn, ModelTurnOptions, ModelTurnRequest } from '../protocol/model.js';
import { hexDigest } from '../native/hash.js';
import {
  neuraleseRef,
  type NeuraleseRef,
  type NeuraleseRuntimeOptions,
} from '../native/neuralese.js';
import {
  PIECE_SCOPE,
  promptPieces,
  SYSTEM_PROMPT_TYPE,
  systemPromptBank,
  type PromptPiece,
  type SystemPromptBank,
} from '../native/system-prompts.js';
import { wrapDecisionScorer, wrapDriver } from '../runtime/driver.js';
import type { ModelDriver } from '../runtime/runtime.js';

export type PackageAdapterEntry = {
  /** Native tensor artifact ID (`nnt1_...`) or server-registered adapter handle. */
  readonly id: string;
  /** Adapter scale multiplier (default 1.0). */
  readonly scale?: number;
  /** Optional path/handle to packed FP32 `{module}.C` shared-basis cores (`shared_basis_core_fp32.safetensors`). */
  readonly sharedBasisCores?: string;
};

export type SoftPromptPieceSpec = {
  /** Runtime prompt piece ID (e.g. `system`, `view`, `decision`, `compaction-notice`). */
  readonly pieceId: string;
  /** Trained `nzs1` native-state ID for this prompt piece. */
  readonly stateId: string;
  /** Optional site scope suffix (`@compact-value`, etc.). */
  readonly scope?: string;
  /** Optional SHA-256 of the piece text when primed; validated against live runtime pieces when supplied. */
  readonly textSha256?: string;
};

export type SoftPromptConfig = {
  /** Direct API/package list of trained prompt-piece soft states. */
  readonly pieces?: readonly SoftPromptPieceSpec[];
  /** Standard `natlang.adapters/v1` / `result.json` `softStates` entries (`binding: 'prompt:<piece>'`, package `SKILL.md` skills, or `.nl` instruction bindings). */
  readonly softStates?: ReadonlyArray<{
    readonly binding: string;
    readonly kind: string;
    readonly target?: string | null;
    readonly state: string;
    readonly textSha256?: string;
    /** Exact prompt/skill/procedure text hydrated from disk for non-runtime (`pkg:...`) soft states. */
    readonly text?: string;
  }>;
  /** Pre-built `SystemPromptBank` map. */
  readonly bank?: SystemPromptBank;
};

export type PackageMoERoute = {
  /** Package identifier (e.g. `lang-python`, `net-http-tls`). */
  readonly packageId: string;
  /** One or more adapters attached when calls execute inside this package. */
  readonly adapters: readonly PackageAdapterEntry[];
  /** Optional route-level shared-basis core paths applied when individual adapter entries omit `sharedBasisCores`. */
  readonly sharedBasisCores?: readonly string[] | string;
  /** Optional trained soft prompts scoped to this package/domain (reachable via API/config, not env vars). */
  readonly softPrompts?: SoftPromptConfig;
  /** Optional function/site names owned by this package (for automatic site -> package routing). */
  readonly sites?: readonly string[];
  /** Optional priority when multiple routes match (higher wins; default 0). */
  readonly priority?: number;
};

export type ResolvedPackageRoute = {
  readonly packageId: string | null;
  readonly adapters: readonly { readonly id: string; readonly scale: number; readonly shared_basis_cores?: string }[];
  readonly sharedBasisCores: readonly string[];
  readonly softPromptBank?: SystemPromptBank;
  readonly matchedBy: 'explicit' | 'scope' | 'site' | 'message' | 'default' | 'none';
};

export type PackageMoERoutingStats = {
  readonly totalRequests: number;
  readonly routedByPackage: Readonly<Record<string, number>>;
  readonly unroutedRequests: number;
  readonly registeredPackages: readonly string[];
  readonly activeSoftPromptPieces: readonly string[];
};

const PROMPT_BINDING_PREFIX = 'prompt:';

/**
 * Build a runtime `SystemPromptBank` directly from domain/package config or API options
 * (no `NATLANG_NEURALESE_PROMPT_STATES` environment variable required).
 */
export function buildSoftPromptBank(
  config: SoftPromptConfig | undefined,
  pieces: readonly PromptPiece[] = promptPieces(),
): SystemPromptBank | undefined {
  if (!config) return undefined;
  const knownTexts = new Map(pieces.map((p) => [p.id, p.text]));
  const merged = new Map<string, { readonly text: string; readonly value: NeuraleseRef }>();

  if (config.bank) {
    for (const [k, v] of config.bank.entries()) {
      merged.set(k, v);
    }
  }

  const recordEntry = (pieceKey: string, stateId: string, expectedSha?: string): void => {
    const cleanKey = pieceKey.trim();
    const cleanState = stateId.trim();
    if (!cleanKey || !cleanState) return;
    const at = cleanKey.lastIndexOf(PIECE_SCOPE);
    const basePiece = at > 0 ? cleanKey.slice(0, at) : cleanKey;
    const text = knownTexts.get(basePiece);
    if (text === undefined) {
      throw new Error(`soft-prompt-unknown-piece: "${cleanKey}" is not a known runtime prompt piece.`);
    }
    if (expectedSha && expectedSha !== hexDigest(text)) {
      throw new Error(
        `soft-prompt-stale: soft state "${cleanState}" for "${cleanKey}" was primed from different prompt text.`,
      );
    }
    merged.set(cleanKey, { text, value: neuraleseRef(SYSTEM_PROMPT_TYPE, cleanState) });
  };

  for (const item of config.pieces ?? []) {
    const key = item.scope?.trim()
      ? `${item.pieceId.trim()}${PIECE_SCOPE}${item.scope.trim()}`
      : item.pieceId.trim();
    recordEntry(key, item.stateId, item.textSha256);
  }

  const extraPieces: PromptPiece[] = [];
  for (const item of config.softStates ?? []) {
    if (item.binding.startsWith(PROMPT_BINDING_PREFIX) && item.kind === 'instructions') {
      const key = item.binding.slice(PROMPT_BINDING_PREFIX.length);
      recordEntry(key, item.state, item.textSha256);
      continue;
    }
    if (typeof item.text === 'string' && item.text.length > 0 && item.state.trim()) {
      if (item.textSha256 && item.textSha256 !== hexDigest(item.text)) {
        // Stale package/domain soft state (text edited after priming): skip cleanly so it falls back to text.
        continue;
      }
      const key = `${item.binding}:${item.kind}${item.target ? `:${item.target}` : ''}`;
      merged.set(key, { text: item.text, value: neuraleseRef(SYSTEM_PROMPT_TYPE, item.state.trim()) });
      extraPieces.push({ id: key, text: item.text, scope: 'program' });
    }
  }

  if (merged.size === 0) return undefined;
  const refs: Record<string, NeuraleseRef> = {};
  for (const [k, v] of merged.entries()) {
    refs[k] = v.value;
  }
  return systemPromptBank(refs, extraPieces.length ? [...pieces, ...extraPieces] : pieces);
}

/** Merge two `SystemPromptBank` maps (entries in `override` win on conflict). */
export function mergeSoftPromptBanks(
  base: SystemPromptBank | undefined,
  override: SystemPromptBank | undefined,
): SystemPromptBank | undefined {
  if (!base && !override) return undefined;
  if (!base) return override;
  if (!override) return base;
  const out = new Map(base);
  for (const [k, v] of override.entries()) {
    out.set(k, v);
  }
  return out;
}

/**
 * Parse per-package MoE adapter & soft-prompt config directly from a domain or package `natlang.json`
 * (or `manifest.json` / `result.json`) object — making trained adapters and soft prompts first-class
 * package config rather than env-var-only wiring.
 */
export function parseDomainPackageAdapterConfig(
  manifest: Record<string, unknown>,
  fallbackPackageId?: string,
): PackageMoERoute | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const domPkg =
    manifest.domainPackage && typeof manifest.domainPackage === 'object'
      ? (manifest.domainPackage as Record<string, unknown>)
      : undefined;
  const pkgId =
    (typeof domPkg?.id === 'string' && domPkg.id.trim()) ||
    (typeof manifest.packageId === 'string' && manifest.packageId.trim()) ||
    (typeof manifest.name === 'string' && manifest.name.trim()) ||
    fallbackPackageId?.trim() ||
    '';
  if (!pkgId) return null;

  const adapters: PackageAdapterEntry[] = [];
  const pushAdapter = (raw: unknown): void => {
    if (typeof raw === 'string' && raw.trim()) {
      adapters.push({ id: raw.trim(), scale: 1.0 });
      return;
    }
    if (!raw || typeof raw !== 'object') return;
    const obj = raw as Record<string, unknown>;
    const id =
      (typeof obj.id === 'string' && obj.id.trim()) ||
      (typeof obj.artifact === 'string' && obj.artifact.trim()) ||
      '';
    if (!id) return;
    const scale = typeof obj.scale === 'number' && Number.isFinite(obj.scale) ? obj.scale : 1.0;
    const sharedBasisCores =
      typeof obj.sharedBasisCores === 'string' && obj.sharedBasisCores.trim()
        ? obj.sharedBasisCores.trim()
        : typeof obj.shared_basis_cores === 'string' && obj.shared_basis_cores.trim()
          ? obj.shared_basis_cores.trim()
          : undefined;
    adapters.push({ id, scale, ...(sharedBasisCores ? { sharedBasisCores } : {}) });
  };

  for (const source of [domPkg?.adapters, manifest.adapters, manifest.artifacts]) {
    if (Array.isArray(source)) {
      for (const item of source) pushAdapter(item);
    }
  }

  let softPrompts: SoftPromptConfig | undefined;
  const rawSoft = domPkg?.softPrompts ?? manifest.softPrompts ?? manifest.softStates;
  if (Array.isArray(rawSoft)) {
    const pieces: SoftPromptPieceSpec[] = [];
    const softStates: Array<{ binding: string; kind: string; target?: string | null; state: string; textSha256?: string }> = [];
    for (const item of rawSoft) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.pieceId === 'string' && typeof obj.stateId === 'string') {
        pieces.push({
          pieceId: obj.pieceId,
          stateId: obj.stateId,
          ...(typeof obj.scope === 'string' ? { scope: obj.scope } : {}),
          ...(typeof obj.textSha256 === 'string' ? { textSha256: obj.textSha256 } : {}),
        });
      } else if (typeof obj.binding === 'string' && typeof obj.state === 'string') {
        softStates.push({
          binding: obj.binding,
          kind: typeof obj.kind === 'string' ? obj.kind : 'instructions',
          ...(typeof obj.target === 'string' || obj.target === null ? { target: obj.target as string | null } : {}),
          state: obj.state,
          ...(typeof obj.textSha256 === 'string' ? { textSha256: obj.textSha256 } : {}),
        });
      }
    }
    if (pieces.length || softStates.length) {
      softPrompts = {
        ...(pieces.length ? { pieces } : {}),
        ...(softStates.length ? { softStates } : {}),
      };
    }
  } else if (rawSoft && typeof rawSoft === 'object') {
    softPrompts = rawSoft as SoftPromptConfig;
  }

  const sites: string[] = [];
  for (const rawSites of [domPkg?.sites, domPkg?.provides, manifest.sites]) {
    if (Array.isArray(rawSites)) {
      for (const s of rawSites) {
        if (typeof s === 'string' && s.trim() && !sites.includes(s.trim())) sites.push(s.trim());
      }
    }
  }

  if (!adapters.length && !softPrompts) return null;
  return {
    packageId: pkgId,
    adapters,
    ...(softPrompts ? { softPrompts } : {}),
    ...(sites.length ? { sites } : {}),
  };
}

function normalizePackageName(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith('pkg:') ? trimmed.slice(4).trim() : trimmed;
}

/** Infer package or call-site hints from request metadata or message headers. */
export function inferPackageAndSiteFromRequest(
  request: { messages?: readonly unknown[] } & Record<string, unknown>,
): { explicitPackage: string | null; site: string | null; messagePackage: string | null } {
  let explicitPackage: string | null = null;
  for (const key of ['x_natlang_package', 'packageId', 'package_id', 'package']) {
    const val = request[key];
    if (typeof val === 'string' && val.trim()) {
      explicitPackage = normalizePackageName(val);
      break;
    }
  }
  const natlangField = request.natlang;
  if (!explicitPackage && natlangField && typeof natlangField === 'object') {
    const pkg = (natlangField as Record<string, unknown>).package;
    if (typeof pkg === 'string' && pkg.trim()) explicitPackage = normalizePackageName(pkg);
  }

  let site: string | null = null;
  for (const key of ['site_id', 'siteId', 'component', 'functionName']) {
    const val = request[key];
    if (typeof val === 'string' && val.trim()) {
      site = val.trim();
      break;
    }
  }
  const occ = request.native_execution_occurrence;
  if (!site && occ && typeof occ === 'object') {
    const defId = (occ as Record<string, unknown>).definition_id;
    if (typeof defId === 'string' && defId.trim()) site = defId.trim();
  }

  let messagePackage: string | null = null;
  for (const rawMsg of request.messages ?? []) {
    if (!rawMsg || typeof rawMsg !== 'object') continue;
    const content = (rawMsg as Record<string, unknown>).content;
    if (typeof content !== 'string') continue;
    if (!messagePackage) {
      const m =
        /(?:^|[\s\[(\/])pkg:([A-Za-z0-9_.-]+)/.exec(content) ??
        /\bpackages\/([A-Za-z0-9_.-]+)\//.exec(content) ??
        /(?:^|\n)\s*(?:\/\/\s*)?package\s*[:=]\s*([A-Za-z0-9_.-]+)/i.exec(content);
      if (m?.[1]) messagePackage = m[1].trim();
    }
    if (!site) {
      const sm =
        /(?:^|\n)\s*(?:\/\/\s*)?(?:site|component|function)\s*[:=]\s*([A-Za-z0-9_.:/-]+)/i.exec(content) ??
        /(?:^|\n)\s*declare\s+function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/.exec(content);
      if (sm?.[1]) site = sm[1].trim();
    }
    if (messagePackage && site) break;
  }

  return { explicitPackage, site, messagePackage };
}

type WireAdapterEntry = { id: string; scale: number; shared_basis_cores?: string };

function mergeAdapters(
  existing: readonly ({ id: string; scale: number; shared_basis_cores?: string; sharedBasisCores?: string })[] | undefined,
  routed: readonly ({ id: string; scale: number; shared_basis_cores?: string; sharedBasisCores?: string })[],
): WireAdapterEntry[] {
  const seen = new Set<string>();
  const out: WireAdapterEntry[] = [];
  for (const item of [...routed, ...(existing ?? [])]) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    const cores = item.shared_basis_cores ?? item.sharedBasisCores;
    out.push({ id: item.id, scale: item.scale, ...(cores ? { shared_basis_cores: cores } : {}) });
  }
  return out;
}

/**
 * Per-package / per-call Disk-Backed MoE adapter router.
 *
 * Allows a single NatLang program or multi-package domain to dynamically attach each package's
 * own LoRA / shared-basis adapter and soft prompts per request, instead of pinning one global
 * adapter for the whole program.
 */
export class PerCallPackageAdapterRouter {
  private readonly routes = new Map<string, PackageMoERoute>();
  private readonly siteBindings = new Map<string, string>();
  private readonly packageStack: string[] = [];
  private defaultPackageId: string | null = null;
  private globalSoftPrompts?: SystemPromptBank;

  private totalRequests = 0;
  private unroutedRequests = 0;
  private readonly routedCounts = new Map<string, number>();

  constructor(
    options: {
      routes?: readonly PackageMoERoute[];
      siteToPackage?: Readonly<Record<string, string>>;
      defaultPackageId?: string;
      softPrompts?: SoftPromptConfig;
    } = {},
  ) {
    for (const route of options.routes ?? []) {
      this.registerPackage(route);
    }
    for (const [site, pkg] of Object.entries(options.siteToPackage ?? {})) {
      this.bindSite(site, pkg);
    }
    if (options.defaultPackageId) {
      this.defaultPackageId = normalizePackageName(options.defaultPackageId);
    }
    if (options.softPrompts) {
      this.globalSoftPrompts = buildSoftPromptBank(options.softPrompts);
    }
  }

  registerPackage(route: PackageMoERoute): void {
    const pkgId = normalizePackageName(route.packageId);
    if (!pkgId) throw new Error('PackageMoERoute requires a non-empty packageId.');
    this.routes.set(pkgId, { ...route, packageId: pkgId });
    for (const site of route.sites ?? []) {
      this.bindSite(site, pkgId);
    }
  }

  unregisterPackage(packageId: string): boolean {
    const pkgId = normalizePackageName(packageId);
    const removed = this.routes.delete(pkgId);
    for (const [site, target] of [...this.siteBindings.entries()]) {
      if (target === pkgId) this.siteBindings.delete(site);
    }
    if (this.defaultPackageId === pkgId) this.defaultPackageId = null;
    return removed;
  }

  bindSite(siteId: string, packageId: string): void {
    const cleanSite = siteId.trim();
    const pkgId = normalizePackageName(packageId);
    if (cleanSite && pkgId) {
      this.siteBindings.set(cleanSite, pkgId);
      const noExt = cleanSite.replace(/\.nl$/, '');
      if (noExt && noExt !== cleanSite) this.siteBindings.set(noExt, pkgId);
    }
  }

  setDefaultPackage(packageId: string | null): void {
    this.defaultPackageId = packageId ? normalizePackageName(packageId) : null;
  }

  setSoftPrompts(config: SoftPromptConfig | undefined): void {
    this.globalSoftPrompts = buildSoftPromptBank(config);
  }

  listPackages(): string[] {
    return [...this.routes.keys()].sort();
  }

  /** Current lexically scoped package from `withActivePackage`, or null if outside one. */
  activePackage(): string | null {
    return this.packageStack.length ? this.packageStack[this.packageStack.length - 1]! : null;
  }

  /** Run `fn` with `packageId` bound as the active MoE package for all nested model calls. */
  async withActivePackage<T>(packageId: string, fn: () => Promise<T> | T): Promise<T> {
    const pkgId = normalizePackageName(packageId);
    this.packageStack.push(pkgId);
    try {
      return await fn();
    } finally {
      this.packageStack.pop();
    }
  }

  /** Combined soft-prompt bank across global config and any registered package soft prompts. */
  resolvedSoftPromptBank(packageId?: string | null): SystemPromptBank | undefined {
    let bank = this.globalSoftPrompts;
    if (packageId) {
      const route = this.routes.get(normalizePackageName(packageId));
      if (route?.softPrompts) {
        bank = mergeSoftPromptBanks(bank, buildSoftPromptBank(route.softPrompts));
      }
      return bank;
    }
    for (const route of this.routes.values()) {
      if (route.softPrompts) {
        bank = mergeSoftPromptBanks(bank, buildSoftPromptBank(route.softPrompts));
      }
    }
    return bank;
  }

  resolveForRequest(
    request: ({ messages?: readonly unknown[] } & Record<string, unknown>) | ModelTurnRequest | DecisionRequest,
    explicitPackageId?: string | null,
  ): ResolvedPackageRoute {
    const rawReq = request as { messages?: readonly unknown[] } & Record<string, unknown>;
    const inferred = inferPackageAndSiteFromRequest(rawReq);
    const lookupSitePackage = (site: string | null): string | null => {
      if (!site) return null;
      const direct = this.siteBindings.get(site) ?? this.siteBindings.get(site.replace(/\.nl$/, ''));
      if (direct) return direct;
      const m = /(?:^|\/)packages\/([A-Za-z0-9_.-]+)(?:\/|$)/.exec(site);
      if (m?.[1] && this.routes.has(m[1])) return m[1];
      const base = site.replace(/\.nl$/, '').split('/').pop();
      if (base && this.siteBindings.has(base)) return this.siteBindings.get(base)!;
      return null;
    };

    const candidates: Array<{ pkg: string | null; by: ResolvedPackageRoute['matchedBy'] }> = [
      { pkg: explicitPackageId ? normalizePackageName(explicitPackageId) : null, by: 'explicit' },
      { pkg: inferred.explicitPackage, by: 'explicit' },
      { pkg: this.activePackage(), by: 'scope' },
      { pkg: lookupSitePackage(inferred.site), by: 'site' },
      { pkg: inferred.messagePackage, by: 'message' },
      { pkg: this.defaultPackageId, by: 'default' },
    ];

    for (const cand of candidates) {
      if (!cand.pkg) continue;
      const route = this.routes.get(cand.pkg);
      if (!route) continue;
      const routeCores =
        typeof route.sharedBasisCores === 'string'
          ? [route.sharedBasisCores]
          : Array.isArray(route.sharedBasisCores)
            ? route.sharedBasisCores.filter((p): p is string => typeof p === 'string' && p.length > 0)
            : [];
      const adapters = route.adapters.map((a, idx) => {
        const cores = a.sharedBasisCores ?? routeCores[idx] ?? routeCores[0];
        return {
          id: a.id,
          scale: a.scale ?? 1.0,
          ...(cores ? { shared_basis_cores: cores } : {}),
        };
      });
      const sharedBasisCores = [
        ...new Set([
          ...route.adapters
            .map((a) => a.sharedBasisCores)
            .filter((p): p is string => typeof p === 'string' && p.length > 0),
          ...routeCores,
        ]),
      ];
      const softPromptBank = this.resolvedSoftPromptBank(route.packageId);
      return {
        packageId: route.packageId,
        adapters,
        sharedBasisCores,
        ...(softPromptBank ? { softPromptBank } : {}),
        matchedBy: cand.by,
      };
    }

    const fallbackSoft = this.globalSoftPrompts;
    return {
      packageId: null,
      adapters: [],
      sharedBasisCores: [],
      ...(fallbackSoft ? { softPromptBank: fallbackSoft } : {}),
      matchedBy: 'none',
    };
  }

  recordRoute(resolved: ResolvedPackageRoute): void {
    this.totalRequests += 1;
    if (resolved.packageId) {
      this.routedCounts.set(resolved.packageId, (this.routedCounts.get(resolved.packageId) ?? 0) + 1);
    } else {
      this.unroutedRequests += 1;
    }
  }

  stats(): PackageMoERoutingStats {
    const bank = this.resolvedSoftPromptBank();
    return {
      totalRequests: this.totalRequests,
      routedByPackage: Object.fromEntries([...this.routedCounts.entries()].sort(([a], [b]) => a.localeCompare(b))),
      unroutedRequests: this.unroutedRequests,
      registeredPackages: this.listPackages(),
      activeSoftPromptPieces: bank ? [...bank.keys()].sort() : [],
    };
  }
}

export type MoERoutedDriver = ModelDriver & {
  readonly router: PerCallPackageAdapterRouter;
  readonly moeStats: () => PackageMoERoutingStats;
};

/**
 * Wrap any `ModelDriver` with true per-package / per-call Disk-Backed MoE adapter routing and
 * API-configured soft prompts.
 *
 * Every model turn and decision scoring request dynamically attaches the active package's adapter
 * stack via `request.adapters` (plus `natlang` metadata carrying the package ID and optional
 * SGLang `shared_basis_cores` paths), and `neuraleseRuntime()` exposes configured soft prompts
 * without requiring environment variables.
 */
export function wrapDriverWithPackageMoERouting(
  baseDriver: ModelDriver,
  routerOrOptions:
    | PerCallPackageAdapterRouter
    | {
        routes?: readonly PackageMoERoute[];
        siteToPackage?: Readonly<Record<string, string>>;
        defaultPackageId?: string;
        softPrompts?: SoftPromptConfig;
      },
): MoERoutedDriver {
  const router =
    routerOrOptions instanceof PerCallPackageAdapterRouter
      ? routerOrOptions
      : new PerCallPackageAdapterRouter(routerOrOptions);

  const enrichTurnRequest = (request: ModelTurnRequest): ModelTurnRequest => {
    const resolved = router.resolveForRequest(request);
    router.recordRoute(resolved);
    if (!resolved.adapters.length && !resolved.packageId) return request;
    const mergedAdapters = mergeAdapters(request.adapters, resolved.adapters);
    const existingNatlang =
      (request as Record<string, unknown>).natlang && typeof (request as Record<string, unknown>).natlang === 'object'
        ? ((request as Record<string, unknown>).natlang as Record<string, unknown>)
        : {};
    return {
      ...request,
      ...(mergedAdapters.length ? { adapters: mergedAdapters } : {}),
      ...(resolved.packageId
        ? {
            natlang: {
              ...existingNatlang,
              package: resolved.packageId,
              adapters: mergedAdapters,
              ...(resolved.sharedBasisCores.length ? { shared_basis_cores: [...resolved.sharedBasisCores] } : {}),
            },
          }
        : {}),
    } as ModelTurnRequest;
  };

  const enrichDecisionRequest = (request: DecisionRequest): DecisionRequest => {
    const resolved = router.resolveForRequest(request);
    router.recordRoute(resolved);
    if (!resolved.adapters.length) return request;
    const mergedAdapters = mergeAdapters(request.adapters, resolved.adapters);
    return {
      ...request,
      adapters: mergedAdapters,
    };
  };

  const wrapped = wrapDriver(baseDriver, {
    turn: (request: ModelTurnRequest, signal?: AbortSignal, options?: ModelTurnOptions): Promise<ModelTurn> | ModelTurn =>
      baseDriver(enrichTurnRequest(request), signal, options),
    decide: (inner) =>
      wrapDecisionScorer(inner, {
        score: (request: DecisionRequest, next, signal?: AbortSignal): Promise<DecisionScores> =>
          next(enrichDecisionRequest(request), signal),
        scoreMany: (items: DecisionRequest[], next, signal?: AbortSignal) =>
          next(items.map(enrichDecisionRequest), signal),
      }),
  });

  if (baseDriver.neuraleseRuntime || router.resolvedSoftPromptBank()) {
    const origNeuralese = baseDriver.neuraleseRuntime?.bind(baseDriver);
    wrapped.neuraleseRuntime = async (): Promise<NeuraleseRuntimeOptions | undefined> => {
      const baseOpts = origNeuralese ? await origNeuralese() : undefined;
      const bank = router.resolvedSoftPromptBank(router.activePackage());
      if (!baseOpts) return undefined;
      if (!bank) return baseOpts;
      return {
        ...baseOpts,
        systemPrompts: mergeSoftPromptBanks(baseOpts.systemPrompts, bank),
      };
    };
  }

  return Object.assign(wrapped, {
    router,
    moeStats: () => router.stats(),
  });
}
