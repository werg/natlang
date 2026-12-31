/**
 * Unified Memory Facade (`ts-host/src/memory/unified-store.ts`).
 *
 * Bridges all NatLang domain/project memory subsystems behind one cohesive interface:
 *  - Layer-1 `ProjectKbStore` (`.natlang/kb/store.json`, hybrid semantic + IDF retrieval, atomic rollback)
 *  - Durable JIT support memory (`DurableJitSupportStore`, `.natlang/jit-support.jsonl`, versioned rules)
 *  - Live `CapabilityGraph` (`.natlang/capabilities/graph.json`, outcome recording, weak ranking & pruning)
 *  - Compiled project artifacts (`.natlang/compiled/`, load/inspect/invalidate on skill or KB mutations)
 *  - Layer-2/3 scope & admission policies (`experience-kb.ts`: `whichScopes`, `worthRemembering`)
 *
 * Every KB mutation (`addLesson`/`curate`, `recordKbOutcomes`, `retireLesson`, `graduateLesson`,
 * `compactLessons`, `mergeLessonsFrom`, `rollbackLessons`, `retractRetiredLessons`) automatically
 * keeps `DurableJitSupportStore` synchronized (mirroring positive-lift verified lessons and
 * appending superseding `failed_negative` retractions whenever lessons are retired, pruned, merged,
 * or rolled back) and invalidates stale compiled-site artifacts when relevant.
 */
import { basename, join, resolve } from 'node:path';
import {
  createWhichScopesPolicy,
  createWorthRememberingPolicy,
  type AdmissionCandidate,
  type ExperienceScope,
  type RetrievedExperience,
  type ScopeSelectionContext,
} from './experience-kb.js';
import {
  openProjectKb,
  type GraduateSkillOptions,
  type GraduateSkillResult,
  type ProjectKbCurateRequest,
  type ProjectKbCurateResult,
  type ProjectKbEntry,
  type ProjectKbMergeOptions,
  type ProjectKbMergeResult,
  type ProjectKbRetrieveAsyncResult,
  type ProjectKbRetrieveOptions,
  type ProjectKbStore,
} from './project-kb.js';
import type { LatticeKbConfig, LatticeKbWriteResult } from './lattice-sidecar-client.js';
import {
  capabilityGraphPath,
  loadCapabilityGraph,
  rankWeakCapabilities,
  recordCapabilityObservation,
  saveCapabilityGraph,
  type CapabilityContract,
  type CapabilityGraph,
  type CapabilityObservation,
  type WeakCapabilitySummary,
} from '../package/domain-packages.js';
import {
  clearProjectCompiledArtifacts,
  inspectProjectCompiledArtifacts,
  loadProjectCompiledArtifacts,
  type LoadedProjectCompiledArtifacts,
  type ProjectCompiledInspection,
} from '../runtime/compiled-artifacts.js';
import {
  DURABLE_SUPPORT_SCHEMA_VERSION,
  parseDurableSupportStoreEnv,
  type DurableJitSupportStore,
  type DurableSupportRecord,
} from '../runtime/jit.js';
import { resolveNodeJitSupportStore } from '../runtime/jit-support-store-node.js';
import type { PluggableSetting } from '../runtime/pluggable.js';

export const DEFAULT_UNIFIED_JIT_SUPPORT_RELATIVE_PATH = join('.natlang', 'jit-support.jsonl');

export type UnifiedMemoryOptions = {
  /** Explicit durable JIT support store (overrides file resolution; `false` disables JIT mirroring). */
  jitStore?: DurableJitSupportStore | string | false;
  /** Explicit boolean toggle for durable JIT mirroring (defaults to env `NATLANG_JIT_SUPPORT_PERSIST`, true unless `0`). */
  jitPersist?: boolean;
  /** Environment variables used to check `NATLANG_JIT_SUPPORT_PERSIST` / `NATLANG_JIT_SUPPORT_STORE`. */
  env?: Readonly<Record<string, string | undefined>>;
  /** Optional model identity stamped onto mirrored durable JIT support records. */
  modelIdentity?: string;
  /** Optional pluggable policy settings for `whichScopes` / `worthRemembering`. */
  scopePolicyMode?: PluggableSetting;
  admissionPolicyMode?: PluggableSetting;
  /** Optional Differentiable Lattice Memory KB sidecar config forwarded to `ProjectKbStore`. */
  lattice?: LatticeKbConfig;
};

export type UnifiedCurateRequest = ProjectKbCurateRequest & {
  /** Mark this lesson as externally/oracle verified. */
  verified?: boolean;
  /** Positive observed lift (e.g. from counterfactual retry or clean pass); mirrored to JIT when > 0. */
  observedLift?: number;
  /** When true (e.g. held-out task), never mirror to durable JIT support. */
  heldExcluded?: boolean;
  /** Optional site ID override for JIT mirroring (defaults to `fn:<id>` from scope or wildcard `'*'`). */
  siteId?: string;
  /** Optional model identity override for JIT mirroring. */
  modelIdentity?: string;
  /** Optional query text context stored alongside the mirrored JIT record. */
  queryText?: string;
  /** When true, also calls `projectKb.recordOutcome(recordId, observedLift)`. Default: true when `observedLift` is finite. */
  recordOutcome?: boolean;
  /** Invalidate matching site compiled artifacts (default true for `fn:*` scopes; `'all'` clears all compiled artifacts). */
  invalidateCompiled?: boolean | 'all';
};

export type UnifiedCurateResult = ProjectKbCurateResult & {
  mirroredToJit: boolean;
  jitRecord?: DurableSupportRecord;
  invalidatedArtifacts: string[];
};

export type UnifiedRetrieveOptions = ProjectKbRetrieveOptions & {
  siteId?: string;
  modelIdentity?: string;
  jitLimit?: number;
};

export type UnifiedRetrieveResult = {
  kbHits: RetrievedExperience[];
  jitRecords: DurableSupportRecord[];
};

export type MirrorLessonInput = Pick<
  ProjectKbEntry,
  'recordId' | 'scope' | 'kind' | 'text' | 'taskIds' | 'sourceGroups' | 'observedLift'
>;

export type MirrorLessonOptions = {
  siteId?: string;
  modelIdentity?: string;
  queryText?: string;
  /** Mirror even if `observedLift <= 0` (e.g. explicitly verified lesson prior to multi-use lift). */
  force?: boolean;
  /** Skip mirroring if this entry is from an excluded held-out task/group. */
  heldExcluded?: boolean;
};

export type UnifiedRecordOutcomesOptions = {
  queryText?: string;
  modelIdentity?: string;
  heldExcluded?: boolean;
  /** Minimum uses before negative-lift outcomes retract from `DurableJitSupportStore` (default 2). */
  minUsesToRetract?: number;
  /** Maximum observedLift (inclusive) at/below which outcomes retract from `DurableJitSupportStore` (default -0.05). */
  maxLiftToRetract?: number;
};

export type UnifiedRecordOutcomesResult = {
  updated: number;
  mirrored: number;
  retracted: number;
};

export type UnifiedRetireLessonOptions = {
  scope?: ExperienceScope;
  siteId?: string;
  modelIdentity?: string;
  /** Invalidate matching compiled artifacts (default true for `fn:*` scopes; `'all'` clears all compiled artifacts). */
  invalidateCompiled?: boolean | 'all';
};

export type UnifiedRetireLessonResult = {
  removed: boolean;
  entryCount: number;
  digest: string;
  retractedFromJit: boolean;
  invalidatedArtifacts: string[];
};

export type UnifiedGraduateOptions = GraduateSkillOptions & {
  mirrorToJit?: boolean;
  siteId?: string;
  modelIdentity?: string;
  /** Invalidate compiled artifacts for the graduated function site (default true; `'all'` clears all compiled artifacts). */
  invalidateCompiled?: boolean | 'all';
};

export type UnifiedGraduateResult = GraduateSkillResult & {
  mirroredToJit: boolean;
  invalidatedArtifacts: string[];
};

export type UnifiedCompactOptions = Parameters<ProjectKbStore['compact']>[0] & {
  modelIdentity?: string;
  invalidateCompiled?: boolean | 'all';
};

export type UnifiedCompactResult = ReturnType<ProjectKbStore['compact']> & {
  retractedRecordIds: string[];
  retractedFromJit: number;
  invalidatedArtifacts: string[];
};

export type UnifiedMergeOptions = ProjectKbMergeOptions & {
  mirrorPositiveLift?: boolean;
  modelIdentity?: string;
  invalidateCompiled?: boolean | 'all';
};

export type UnifiedMergeResult = ProjectKbMergeResult & {
  mirroredToJit: number;
  invalidatedArtifacts: string[];
};

export type UnifiedRollbackResult = ReturnType<ProjectKbStore['rollback']> & {
  retractedFromJit: number;
  remirroredToJit: number;
  invalidatedArtifacts: string[];
};

export type UnifiedPruneCapabilitiesOptions = {
  /** Explicit capability IDs to remove. */
  removeIds?: readonly string[];
  /** Remove capabilities with 0 attempts when `true`. */
  dropUnused?: boolean;
  /** Remove capabilities with at least `minAttempts` attempts and passRate <= `maxPassRate`. */
  minAttempts?: number;
  maxPassRate?: number;
  /** Remove capabilities whose `updatedAt` is older than `maxStaleDays`. */
  maxStaleDays?: number;
};

function defaultSiteIdForScope(scope: ExperienceScope, explicitSiteId?: string): string {
  if (explicitSiteId?.trim()) return explicitSiteId.trim();
  if (scope.startsWith('fn:')) {
    const inner = scope.slice('fn:'.length).trim();
    if (inner) return inner;
  }
  return '*';
}

function specificSiteIdForScope(scope?: ExperienceScope, explicitSiteId?: string): string | undefined {
  if (explicitSiteId?.trim() && explicitSiteId.trim() !== '*') return explicitSiteId.trim();
  if (scope?.startsWith('fn:')) {
    const inner = scope.slice('fn:'.length).trim();
    if (inner) return inner;
  }
  return undefined;
}

function siteIdVariants(siteId: string): string[] {
  const trimmed = siteId.trim();
  if (!trimmed || trimmed === '*') return [];
  const variants = new Set<string>([trimmed]);
  const noExt = trimmed.replace(/\.nl$/, '');
  variants.add(noExt);
  variants.add(`${noExt}.nl`);
  const leaf = noExt.split('/').pop();
  if (leaf) {
    variants.add(leaf);
    variants.add(`${leaf}.nl`);
  }
  return [...variants];
}

export class UnifiedMemoryFacade {
  readonly root: string;
  readonly projectKb: ProjectKbStore;
  readonly jitStore: DurableJitSupportStore | undefined;
  readonly modelIdentity: string;
  private readonly whichScopesFn: (ctx: ScopeSelectionContext) => Promise<ExperienceScope[]>;
  private readonly worthRememberingFn: (cand: AdmissionCandidate) => Promise<boolean>;

  constructor(projectRoot: string, options: UnifiedMemoryOptions = {}) {
    this.root = resolve(projectRoot);
    this.projectKb = openProjectKb(this.root, options.lattice ? { lattice: options.lattice } : undefined);
    this.modelIdentity = options.modelIdentity?.trim() ?? '';
    this.whichScopesFn = createWhichScopesPolicy({ mode: options.scopePolicyMode });
    this.worthRememberingFn = createWorthRememberingPolicy({ mode: options.admissionPolicyMode });

    const env = options.env ?? process.env;
    const envCfg = parseDurableSupportStoreEnv(env);
    if (options.jitStore === false || options.jitPersist === false || !envCfg.persist) {
      this.jitStore = undefined;
    } else if (options.jitStore && typeof options.jitStore === 'object') {
      this.jitStore = options.jitStore;
    } else {
      const explicitPath =
        typeof options.jitStore === 'string' && options.jitStore.trim()
          ? options.jitStore.trim()
          : envCfg.storePath || join(this.root, DEFAULT_UNIFIED_JIT_SUPPORT_RELATIVE_PATH);
      this.jitStore = resolveNodeJitSupportStore(explicitPath, env);
    }
  }

  /**
   * Open a child facade for a nested package root (e.g. `packages/<pkg>`) that shares this domain's
   * `DurableJitSupportStore` and `modelIdentity` so package-level KB mutations stay unified.
   */
  forSubRoot(subRoot: string): UnifiedMemoryFacade {
    const resolved = resolve(subRoot);
    if (resolved === this.root) return this;
    return new UnifiedMemoryFacade(resolved, {
      jitStore: this.jitStore ?? false,
      modelIdentity: this.modelIdentity,
    });
  }

  /** Layer-2/3 scope policy (`experience-kb.ts`). */
  resolveScopes(ctx: ScopeSelectionContext): Promise<ExperienceScope[]> {
    return this.whichScopesFn(ctx);
  }

  /** Layer-2/3 admission policy (`experience-kb.ts`). */
  shouldRemember(candidate: AdmissionCandidate): Promise<boolean> {
    return this.worthRememberingFn(candidate);
  }

  /** List Layer-1 `ProjectKbStore` entries. */
  listLessons(filter: { scope?: ExperienceScope; siteId?: string } = {}): ProjectKbEntry[] {
    return this.projectKb.list(filter);
  }

  /** Retrieve across both Layer-1 hybrid semantic+IDF `ProjectKbStore` and verified `DurableJitSupportStore`. */
  retrieve(options: UnifiedRetrieveOptions): UnifiedRetrieveResult {
    const kbHits = this.projectKb.retrieve(options);
    const jitRecords = this.jitStore
      ? this.jitStore.loadVerified({
          siteId: options.siteId?.trim() || '*',
          ...(options.modelIdentity ?? this.modelIdentity
            ? { modelIdentity: options.modelIdentity ?? this.modelIdentity }
            : {}),
          ...(options.excludeTasks?.length ? { excludeTaskIds: options.excludeTasks } : {}),
          ...(options.excludeSourceGroups?.length ? { excludeSourceGroups: options.excludeSourceGroups } : {}),
          limit: options.jitLimit ?? options.topK ?? 8,
        })
      : [];
    return { kbHits, jitRecords };
  }

  /**
   * Async lattice-first / neural-second retrieval across Layer-1 `ProjectKbStore`
   * (Differentiable Lattice Memory sidecar when active, else `/v1/embeddings` or hybrid fallback)
   * paired with verified `DurableJitSupportStore` rules.
   */
  async retrieveAsync(
    options: UnifiedRetrieveOptions,
  ): Promise<UnifiedRetrieveResult & { kbResult: ProjectKbRetrieveAsyncResult }> {
    const kbResult = await this.projectKb.retrieveAsync(options);
    const jitRecords = this.jitStore
      ? this.jitStore.loadVerified({
          siteId: options.siteId?.trim() || '*',
          ...(options.modelIdentity ?? this.modelIdentity
            ? { modelIdentity: options.modelIdentity ?? this.modelIdentity }
            : {}),
          ...(options.excludeTasks?.length ? { excludeTaskIds: options.excludeTasks } : {}),
          ...(options.excludeSourceGroups?.length ? { excludeSourceGroups: options.excludeSourceGroups } : {}),
          limit: options.jitLimit ?? options.topK ?? 8,
        })
      : [];
    return { kbHits: kbResult.hits, jitRecords, kbResult };
  }

  /**
   * Mirror a verified positive-lift `ProjectKbEntry` into `DurableJitSupportStore` as a versioned rule
   * (`rule_id = entry.recordId`). Returns the appended record or `null` when JIT persistence is disabled
   * or the entry does not qualify.
   */
  mirrorLessonToJit(entry: MirrorLessonInput, options: MirrorLessonOptions = {}): DurableSupportRecord | null {
    if (!this.jitStore || options.heldExcluded) return null;
    const text = String(entry.text ?? '').trim();
    if (!text) return null;
    if (!options.force && !(Number.isFinite(entry.observedLift) && entry.observedLift > 0)) {
      return null;
    }

    const siteId = defaultSiteIdForScope(entry.scope, options.siteId);
    const modelIdentity = options.modelIdentity?.trim() ?? this.modelIdentity;
    const prev = this.jitStore.resolveRuleRevision?.(siteId, entry.recordId, modelIdentity || undefined);
    if (
      prev &&
      prev.verification_outcome !== 'failed_negative' &&
      prev.lesson_text.trim() === text &&
      prev.scope === entry.scope
    ) {
      return prev;
    }
    const revision = (prev?.revision ?? 0) + 1;
    const record: DurableSupportRecord = {
      schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
      record_id: entry.recordId,
      site_id: siteId,
      header_hash: '',
      model_identity: modelIdentity,
      evidence_source: entry.kind === 'repair' ? 'matched_repair' : 'oracle_verified',
      query_text: (options.queryText ?? text).trim().slice(0, 480),
      verified_result: text,
      lesson_text: text,
      verification_outcome: entry.kind === 'repair' ? 'repaired' : 'passed',
      ...(entry.taskIds[0] ? { task_id: entry.taskIds[0] } : {}),
      ...(entry.sourceGroups[0] ? { source_group: entry.sourceGroups[0] } : {}),
      rule_id: entry.recordId,
      revision,
      scope: entry.scope,
      timestamp: new Date().toISOString(),
    };
    this.jitStore.append(record);
    return record;
  }

  /**
   * Retract a previously mirrored KB lesson from `DurableJitSupportStore` (e.g. when pruned or retired)
   * by appending a superseding `failed_negative` revision for `rule_id = recordId`.
   */
  retractLessonFromJit(
    recordId: string,
    options: { siteId?: string; scope?: ExperienceScope; modelIdentity?: string } = {},
  ): DurableSupportRecord | null {
    if (!this.jitStore || typeof recordId !== 'string' || !recordId.trim()) return null;
    const explicitModel = options.modelIdentity?.trim() ?? this.modelIdentity;
    const candidateSiteIds = new Set<string>();
    if (options.siteId?.trim()) candidateSiteIds.add(options.siteId.trim());
    if (options.scope) candidateSiteIds.add(defaultSiteIdForScope(options.scope));
    candidateSiteIds.add('*');

    const targets = new Map<string, DurableSupportRecord>();
    for (const siteId of candidateSiteIds) {
      const prev = this.jitStore.resolveRuleRevision?.(siteId, recordId, explicitModel || undefined);
      if (prev && prev.verification_outcome !== 'failed_negative') {
        targets.set(`${prev.site_id}\0${prev.model_identity}`, prev);
      }
      if (!explicitModel) {
        for (const rec of this.jitStore.loadVerified({ siteId, limit: 1000 })) {
          if (rec.rule_id === recordId && rec.verification_outcome !== 'failed_negative') {
            targets.set(`${rec.site_id}\0${rec.model_identity}`, rec);
          }
        }
      }
    }

    let appended: DurableSupportRecord | null = null;
    for (const prev of targets.values()) {
      const record: DurableSupportRecord = {
        schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
        record_id: recordId,
        site_id: prev.site_id,
        header_hash: '',
        model_identity: explicitModel || prev.model_identity,
        evidence_source: 'oracle_verified',
        query_text: prev.query_text,
        verified_result: '',
        lesson_text: '',
        verification_outcome: 'failed_negative',
        rule_id: recordId,
        revision: (prev.revision ?? 0) + 1,
        ...(options.scope ?? prev.scope ? { scope: options.scope ?? prev.scope } : {}),
        timestamp: new Date().toISOString(),
      };
      this.jitStore.append(record);
      appended = record;
    }
    return appended;
  }

  /**
   * Curate / add / replace / merge a lesson in Layer-1 `ProjectKbStore`, mirror qualifying verified
   * positive-lift lessons into `DurableJitSupportStore`, and invalidate stale compiled-site artifacts.
   */
  curate(request: UnifiedCurateRequest): UnifiedCurateResult {
    const prevTarget = request.targetRecordId
      ? this.projectKb.list().find((e) => e.recordId === request.targetRecordId)
      : undefined;
    const res = this.projectKb.curate(request);
    if (!res.recordId || request.action === 'SKIP') {
      return { ...res, mirroredToJit: false, invalidatedArtifacts: [] };
    }
    const lift = request.observedLift;
    if (lift !== undefined && Number.isFinite(lift) && request.recordOutcome !== false) {
      this.projectKb.recordOutcome(res.recordId, lift);
    }
    const entry = this.projectKb.list().find((e) => e.recordId === res.recordId);

    // If a REPLACE/MERGE moved an existing mirrored lesson to a new scope/site, retract the old site's rule.
    if (prevTarget && entry && prevTarget.scope !== entry.scope) {
      this.retractLessonFromJit(prevTarget.recordId, {
        scope: prevTarget.scope,
        modelIdentity: request.modelIdentity,
      });
    }

    const invalidatedArtifacts = this.maybeInvalidateCompiledForMutation(
      entry?.scope ?? request.scope,
      request.siteId,
      request.invalidateCompiled,
    );

    const qualifies =
      !request.heldExcluded &&
      Boolean(entry) &&
      ((lift !== undefined && Number.isFinite(lift) && lift > 0) ||
        (request.verified === true && (entry?.observedLift ?? 0) >= 0) ||
        (Boolean(prevTarget) && (entry?.observedLift ?? 0) > 0));
    if (!qualifies || !entry) {
      return { ...res, mirroredToJit: false, invalidatedArtifacts };
    }
    const jitRecord = this.mirrorLessonToJit(
      {
        ...entry,
        observedLift: lift !== undefined && Number.isFinite(lift) ? Math.max(entry.observedLift, lift) : entry.observedLift,
      },
      {
        siteId: request.siteId,
        modelIdentity: request.modelIdentity,
        queryText: request.queryText,
        force: Boolean(request.verified && (lift === undefined || lift > 0)),
        heldExcluded: request.heldExcluded,
      },
    );
    return {
      ...res,
      mirroredToJit: Boolean(jitRecord),
      ...(jitRecord ? { jitRecord } : {}),
      invalidatedArtifacts,
    };
  }

  /** Alias for `curate(...)` — add, merge, or replace a KB lesson through the unified facade. */
  addLesson(request: UnifiedCurateRequest): UnifiedCurateResult {
    return this.curate(request);
  }

  /**
   * Async curation helper that commits through `curate(...)` (keeping `DurableJitSupportStore` and
   * compiled-artifact invalidation synchronized) and mirrors the saved lesson into the live
   * Differentiable Lattice Memory KB sidecar when active.
   */
  async curateAsync(
    request: UnifiedCurateRequest,
    options: { lattice?: LatticeKbConfig; persist?: boolean } = {},
  ): Promise<UnifiedCurateResult & { latticeSynced: boolean }> {
    const base = this.curate(request);
    if (base.action === 'SKIP' || !base.recordId) {
      return { ...base, latticeSynced: false };
    }
    const saved = this.projectKb.list().find((e) => e.recordId === base.recordId);
    if (!saved) return { ...base, latticeSynced: false };
    const res = await this.projectKb.syncToLattice({
      config: options.lattice,
      persist: options.persist ?? true,
    });
    return { ...base, latticeSynced: !res.skipped };
  }

  /**
   * Push the current `ProjectKbStore` entries to the live Differentiable Lattice Memory KB sidecar
   * (`POST /v1/kb/write`) and persist `.natlang/kb/lattice_state.pt`. Fails open cleanly if unreachable.
   */
  async syncToLattice(
    options: { config?: LatticeKbConfig; persist?: boolean } = {},
  ): Promise<({ skipped: false } & LatticeKbWriteResult) | { skipped: true; reason: string }> {
    return this.projectKb.syncToLattice(options);
  }

  /**
   * Record usage & observed-lift outcomes for KB records atomically, mirroring positive-lift entries
   * into `DurableJitSupportStore` and retracting negative-lift entries that cross the pruning threshold.
   */
  recordKbOutcomes(
    updates: ReadonlyArray<{ recordId: string; lift: number }>,
    options: UnifiedRecordOutcomesOptions = {},
  ): UnifiedRecordOutcomesResult {
    const updated = this.projectKb.recordOutcomesBatch(updates);
    if (updated === 0 || !this.jitStore) {
      return { updated, mirrored: 0, retracted: 0 };
    }
    const minUses = options.minUsesToRetract ?? 2;
    const maxLift = options.maxLiftToRetract ?? -0.05;
    const touchedIds = new Set(updates.map((u) => u.recordId).filter(Boolean));
    let mirrored = 0;
    let retracted = 0;
    for (const entry of this.projectKb.list()) {
      if (!touchedIds.has(entry.recordId)) continue;
      if (entry.uses >= minUses && entry.observedLift <= maxLift) {
        if (this.retractLessonFromJit(entry.recordId, { scope: entry.scope, modelIdentity: options.modelIdentity })) {
          retracted += 1;
        }
      } else if (!options.heldExcluded && entry.observedLift > 0) {
        if (
          this.mirrorLessonToJit(entry, {
            queryText: options.queryText,
            modelIdentity: options.modelIdentity,
            heldExcluded: options.heldExcluded,
          })
        ) {
          mirrored += 1;
        }
      }
    }
    return { updated, mirrored, retracted };
  }

  /** Convenience wrapper for recording a single KB lesson outcome. */
  recordKbOutcome(
    recordId: string,
    lift: number,
    options: UnifiedRecordOutcomesOptions = {},
  ): UnifiedRecordOutcomesResult {
    return this.recordKbOutcomes([{ recordId, lift }], options);
  }

  /**
   * Retire (remove) a KB lesson from `ProjectKbStore`, retract its rule from `DurableJitSupportStore`,
   * and invalidate any stale compiled-site artifacts tied to that lesson's scope.
   */
  retireLesson(recordId: string, options: UnifiedRetireLessonOptions = {}): UnifiedRetireLessonResult {
    const cleanId = typeof recordId === 'string' ? recordId.trim() : '';
    if (!cleanId) {
      return { ...this.projectKb.remove(''), retractedFromJit: false, invalidatedArtifacts: [] };
    }
    const existing = this.projectKb.list().find((e) => e.recordId === cleanId);
    const scope = options.scope ?? existing?.scope;
    const removedRes = this.projectKb.remove(cleanId);
    const retracted = this.retractLessonFromJit(cleanId, {
      scope,
      siteId: options.siteId,
      modelIdentity: options.modelIdentity,
    });
    const invalidatedArtifacts = this.maybeInvalidateCompiledForMutation(
      scope,
      options.siteId,
      options.invalidateCompiled,
    );
    return {
      ...removedRes,
      retractedFromJit: Boolean(retracted),
      invalidatedArtifacts,
    };
  }

  /**
   * Retract a batch of already-retired/merged KB lessons from `DurableJitSupportStore` (e.g. after
   * transactional architectural consolidation publishes a candidate domain workspace) and invalidate
   * any stale compiled-site artifacts tied to those lessons.
   */
  retractRetiredLessons(
    entries: ReadonlyArray<Pick<ProjectKbEntry, 'recordId' | 'scope'>>,
    options: { modelIdentity?: string; invalidateCompiled?: boolean | 'all' } = {},
  ): { retracted: number; invalidatedArtifacts: string[] } {
    let retracted = 0;
    const invalidated = new Set<string>();
    for (const entry of entries) {
      if (this.retractLessonFromJit(entry.recordId, { scope: entry.scope, modelIdentity: options.modelIdentity })) {
        retracted += 1;
      }
      for (const path of this.maybeInvalidateCompiledForMutation(entry.scope, undefined, options.invalidateCompiled)) {
        invalidated.add(path);
      }
    }
    return { retracted, invalidatedArtifacts: [...invalidated] };
  }

  /**
   * Graduate a proven KB lesson into a function-local `SKILL.md`, mirror it into `DurableJitSupportStore`
   * when positive-lift and JIT persistence is enabled, and invalidate stale compiled artifacts for that site.
   */
  graduateToSkill(recordId: string, options: UnifiedGraduateOptions): UnifiedGraduateResult {
    const entry = this.projectKb.list().find((e) => e.recordId === recordId);
    const result = this.projectKb.graduateToSkill(recordId, options);
    let mirroredToJit = false;
    if (entry && options.mirrorToJit !== false) {
      const mirrored = this.mirrorLessonToJit(entry, {
        siteId: options.siteId,
        modelIdentity: options.modelIdentity,
        force: entry.observedLift > 0,
      });
      mirroredToJit = Boolean(mirrored);
    } else if (entry && options.mirrorToJit === false && result.removedFromKb) {
      this.retractLessonFromJit(recordId, {
        scope: entry.scope,
        siteId: options.siteId,
        modelIdentity: options.modelIdentity,
      });
    }
    const targetSite =
      options.siteId?.trim() ||
      specificSiteIdForScope(entry?.scope) ||
      basename(options.functionFile, '.nl');
    const invalidatedArtifacts =
      options.invalidateCompiled === false
        ? []
        : options.invalidateCompiled === 'all'
          ? this.invalidateCompiledArtifacts({ kind: 'all' }).removed
          : this.invalidateCompiledArtifacts({ kind: 'all', siteId: targetSite }).removed;
    return { ...result, mirroredToJit, invalidatedArtifacts };
  }

  /** Alias for `graduateToSkill(...)`. */
  graduateLesson(recordId: string, options: UnifiedGraduateOptions): UnifiedGraduateResult {
    return this.graduateToSkill(recordId, options);
  }

  /**
   * Compact `ProjectKbStore` (deduplicating, dropping diaries, pruning negative-lift entries, and
   * re-homing phantom scopes) while retracting every removed/merged `recordId` from `DurableJitSupportStore`
   * and refreshing any surviving positive-lift entries whose text or scope changed.
   */
  compactLessons(options: UnifiedCompactOptions = {}): UnifiedCompactResult {
    const before = this.projectKb.list();
    const beforeById = new Map(before.map((e) => [e.recordId, e]));
    const compactResult = this.projectKb.compact(options);
    const after = this.projectKb.list();
    const afterIds = new Set(after.map((e) => e.recordId));

    const removed = before.filter((e) => !afterIds.has(e.recordId));
    const { retracted: retractedFromJit, invalidatedArtifacts } = this.retractRetiredLessons(removed, {
      modelIdentity: options.modelIdentity,
      invalidateCompiled: options.invalidateCompiled,
    });

    const invalidated = new Set(invalidatedArtifacts);
    for (const entry of after) {
      const prev = beforeById.get(entry.recordId);
      if (!prev) continue;
      if (prev.scope !== entry.scope) {
        this.retractLessonFromJit(prev.recordId, { scope: prev.scope, modelIdentity: options.modelIdentity });
      }
      if ((prev.scope !== entry.scope || prev.text !== entry.text) && entry.observedLift > 0) {
        this.mirrorLessonToJit(entry, { modelIdentity: options.modelIdentity });
        for (const p of this.maybeInvalidateCompiledForMutation(entry.scope, undefined, options.invalidateCompiled)) {
          invalidated.add(p);
        }
      }
    }

    return {
      ...compactResult,
      retractedRecordIds: removed.map((e) => e.recordId),
      retractedFromJit,
      invalidatedArtifacts: [...invalidated],
    };
  }

  /**
   * Merge entries from another KB into `ProjectKbStore` and mirror qualifying positive-lift entries
   * into `DurableJitSupportStore`.
   */
  mergeLessonsFrom(entries: readonly ProjectKbEntry[], options: UnifiedMergeOptions = {}): UnifiedMergeResult {
    const mergeRes = this.projectKb.mergeFrom(entries, options);
    let mirroredToJit = 0;
    const invalidated = new Set<string>();
    const excludedTasks = new Set((options.excludeTasks ?? []).map(String).filter(Boolean));
    const excludedGroups = new Set((options.excludeSourceGroups ?? []).map(String).filter(Boolean));
    if (options.mirrorPositiveLift !== false && (mergeRes.added > 0 || mergeRes.updated > 0)) {
      const incomingIds = new Set(entries.map((e) => e.recordId));
      for (const entry of this.projectKb.list()) {
        if (!incomingIds.has(entry.recordId)) continue;
        const excluded =
          entry.taskIds.some((id) => excludedTasks.has(id)) ||
          entry.sourceGroups.some((grp) => excludedGroups.has(grp));
        if (!excluded && entry.observedLift > 0) {
          if (this.mirrorLessonToJit(entry, { modelIdentity: options.modelIdentity })) {
            mirroredToJit += 1;
          }
        }
        for (const p of this.maybeInvalidateCompiledForMutation(entry.scope, undefined, options.invalidateCompiled)) {
          invalidated.add(p);
        }
      }
    }
    return { ...mergeRes, mirroredToJit, invalidatedArtifacts: [...invalidated] };
  }

  /**
   * Roll back the most recent `ProjectKbStore` snapshot and reconcile `DurableJitSupportStore`
   * (retracting lessons undone by the rollback and re-mirroring restored positive-lift lessons).
   */
  rollbackLessons(): UnifiedRollbackResult {
    const before = this.projectKb.list();
    const res = this.projectKb.rollback();
    if (!res.rolledBack) {
      return { ...res, retractedFromJit: 0, remirroredToJit: 0, invalidatedArtifacts: [] };
    }
    const after = this.projectKb.list();
    const afterIds = new Set(after.map((e) => e.recordId));
    const undone = before.filter((e) => !afterIds.has(e.recordId));
    const { retracted: retractedFromJit, invalidatedArtifacts } = this.retractRetiredLessons(undone);
    const invalidated = new Set(invalidatedArtifacts);
    let remirroredToJit = 0;
    for (const entry of after) {
      if (entry.observedLift > 0 && this.mirrorLessonToJit(entry)) {
        remirroredToJit += 1;
      }
      for (const p of this.maybeInvalidateCompiledForMutation(entry.scope)) {
        invalidated.add(p);
      }
    }
    return {
      ...res,
      retractedFromJit,
      remirroredToJit,
      invalidatedArtifacts: [...invalidated],
    };
  }

  // --- CapabilityGraph (`.natlang/capabilities/graph.json`) ---------------------------------------------------------

  capabilityGraphPath(): string {
    return capabilityGraphPath(this.root);
  }

  loadCapabilityGraph(): CapabilityGraph {
    return loadCapabilityGraph(this.root);
  }

  saveCapabilityGraph(graph: CapabilityGraph): string {
    return saveCapabilityGraph(this.root, graph);
  }

  /** Record one capability outcome into the domain's live `CapabilityGraph` (persisting by default). */
  recordCapabilityOutcome(
    observation: CapabilityObservation,
    options: { persist?: boolean; graph?: CapabilityGraph } = {},
  ): { contract: CapabilityContract; graph: CapabilityGraph } {
    const graph = options.graph ?? this.loadCapabilityGraph();
    const contract = recordCapabilityObservation(graph, observation);
    if (options.persist !== false) {
      this.saveCapabilityGraph(graph);
    }
    return { contract, graph };
  }

  /** Record multiple capability outcomes atomically in a single save. */
  recordCapabilityOutcomes(
    observations: readonly CapabilityObservation[],
    options: { persist?: boolean; graph?: CapabilityGraph } = {},
  ): { contracts: CapabilityContract[]; graph: CapabilityGraph } {
    const graph = options.graph ?? this.loadCapabilityGraph();
    const contracts = observations.map((obs) => recordCapabilityObservation(graph, obs));
    if (options.persist !== false) {
      this.saveCapabilityGraph(graph);
    }
    return { contracts, graph };
  }

  /** Rank weak capabilities from the live `CapabilityGraph` by practice priority. */
  rankWeakCapabilities(graph?: CapabilityGraph): WeakCapabilitySummary[] {
    return rankWeakCapabilities(graph ?? this.loadCapabilityGraph());
  }

  /**
   * Prune stale, unused, weak, or explicitly named capabilities from `.natlang/capabilities/graph.json`.
   */
  pruneCapabilities(
    criteria: ((cap: CapabilityContract) => boolean) | UnifiedPruneCapabilitiesOptions = {},
    options: { persist?: boolean; graph?: CapabilityGraph } = {},
  ): { removedIds: string[]; remainingCount: number; graph: CapabilityGraph } {
    const graph = options.graph ?? this.loadCapabilityGraph();
    const removedIds: string[] = [];
    const nowMs = Date.now();

    const shouldRemove =
      typeof criteria === 'function'
        ? criteria
        : (cap: CapabilityContract): boolean => {
            if (criteria.removeIds?.includes(cap.id)) return true;
            if (criteria.dropUnused && cap.attempts === 0) return true;
            if (
              criteria.minAttempts !== undefined &&
              criteria.maxPassRate !== undefined &&
              cap.attempts >= criteria.minAttempts &&
              cap.passes / Math.max(1, cap.attempts) <= criteria.maxPassRate
            ) {
              return true;
            }
            if (criteria.maxStaleDays !== undefined && Number.isFinite(criteria.maxStaleDays)) {
              const updatedMs = Date.parse(cap.updatedAt);
              if (Number.isFinite(updatedMs) && nowMs - updatedMs > criteria.maxStaleDays * 86_400_000) {
                return true;
              }
            }
            return false;
          };

    for (const [id, cap] of Object.entries(graph.capabilities)) {
      if (shouldRemove(cap)) {
        delete graph.capabilities[id];
        removedIds.push(id);
      }
    }
    if (removedIds.length > 0 && options.persist !== false) {
      this.saveCapabilityGraph(graph);
    }
    return {
      removedIds: removedIds.sort(),
      remainingCount: Object.keys(graph.capabilities).length,
      graph,
    };
  }

  // --- CompiledArtifacts (`.natlang/compiled/`) ---------------------------------------------------------------------

  /** Load verified compiled decisions, crisp fast paths, and KB from `.natlang/compiled/`. */
  loadCompiledArtifacts(): LoadedProjectCompiledArtifacts {
    return loadProjectCompiledArtifacts(this.root);
  }

  /** Inspect `.natlang/compiled/` decisions, crisp fast paths, and KB metadata without executing compiled code. */
  inspectCompiledArtifacts(): ProjectCompiledInspection {
    return inspectProjectCompiledArtifacts(this.root);
  }

  /**
   * Invalidate stale compiled artifacts under `.natlang/compiled/`. When `siteId` is supplied, clears
   * both `<site>` and `<site>.nl` filename variants so compiled decisions and crisp fast paths never
   * linger across extension forms.
   */
  invalidateCompiledArtifacts(
    options: { kind?: 'all' | 'decisions' | 'crisp'; siteId?: string } = {},
  ): { removed: string[] } {
    if (!options.siteId || options.siteId.trim() === '*') {
      return clearProjectCompiledArtifacts(this.root, { kind: options.kind ?? 'all' });
    }
    const removed = new Set<string>();
    for (const variant of siteIdVariants(options.siteId)) {
      const res = clearProjectCompiledArtifacts(this.root, { kind: options.kind ?? 'all', siteId: variant });
      for (const path of res.removed) removed.add(path);
    }
    return { removed: [...removed].sort() };
  }

  private maybeInvalidateCompiledForMutation(
    scope?: ExperienceScope,
    explicitSiteId?: string,
    mode?: boolean | 'all',
  ): string[] {
    if (mode === false) return [];
    if (mode === 'all') {
      return this.invalidateCompiledArtifacts({ kind: 'all' }).removed;
    }
    const siteId = specificSiteIdForScope(scope, explicitSiteId);
    if (siteId) {
      return this.invalidateCompiledArtifacts({ kind: 'all', siteId }).removed;
    }
    if (mode === true) {
      return this.invalidateCompiledArtifacts({ kind: 'all' }).removed;
    }
    return [];
  }
}

export function openUnifiedMemory(projectRoot: string, options: UnifiedMemoryOptions = {}): UnifiedMemoryFacade {
  return new UnifiedMemoryFacade(projectRoot, options);
}
