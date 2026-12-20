/**
 * Unified Memory Facade (`ts-host/src/memory/unified-store.ts`).
 *
 * Bridges NatLang's three memory subsystems behind one cohesive interface:
 *  - Layer-1 `ProjectKbStore` (`.natlang/kb/store.json`, hybrid semantic + IDF retrieval, atomic rollback)
 *  - Durable JIT support memory (`DurableJitSupportStore`, `.natlang/jit-support.jsonl`, versioned rules)
 *  - Layer-2/3 scope & admission policies (`experience-kb.ts`: `whichScopes`, `worthRemembering`)
 *
 * When a verified positive-lift lesson is curated or graduated into `ProjectKbStore` and JIT persistence
 * is enabled (respecting `NATLANG_JIT_SUPPORT_PERSIST=0`), `UnifiedMemoryFacade` mirrors it atomically
 * into `DurableJitSupportStore` with versioned `rule_id = recordId`. When a negative-lift entry is retired
 * or pruned, a `failed_negative` retraction revision supersedes it cleanly.
 */
import { join, resolve } from 'node:path';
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
  type ProjectKbRetrieveOptions,
  type ProjectKbStore,
} from './project-kb.js';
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
};

export type UnifiedCurateResult = ProjectKbCurateResult & {
  mirroredToJit: boolean;
  jitRecord?: DurableSupportRecord;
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

function defaultSiteIdForScope(scope: ExperienceScope, explicitSiteId?: string): string {
  if (explicitSiteId?.trim()) return explicitSiteId.trim();
  if (scope.startsWith('fn:')) {
    const inner = scope.slice('fn:'.length).trim();
    if (inner) return inner;
  }
  return '*';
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
    this.projectKb = openProjectKb(this.root);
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

  /** Layer-2/3 scope policy (`experience-kb.ts`). */
  resolveScopes(ctx: ScopeSelectionContext): Promise<ExperienceScope[]> {
    return this.whichScopesFn(ctx);
  }

  /** Layer-2/3 admission policy (`experience-kb.ts`). */
  shouldRemember(candidate: AdmissionCandidate): Promise<boolean> {
    return this.worthRememberingFn(candidate);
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
   * Retract a previously mirrored KB lesson from `DurableJitSupportStore` (e.g. when pruned for negative lift)
   * by appending a superseding `failed_negative` revision for `rule_id = recordId`.
   */
  retractLessonFromJit(
    recordId: string,
    options: { siteId?: string; scope?: ExperienceScope; modelIdentity?: string } = {},
  ): DurableSupportRecord | null {
    if (!this.jitStore || !recordId.trim()) return null;
    const siteId = options.scope ? defaultSiteIdForScope(options.scope, options.siteId) : (options.siteId?.trim() || '*');
    const modelIdentity = options.modelIdentity?.trim() ?? this.modelIdentity;
    const prev = this.jitStore.resolveRuleRevision?.(siteId, recordId, modelIdentity || undefined);
    if (!prev || prev.verification_outcome === 'failed_negative') return null;
    const record: DurableSupportRecord = {
      schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
      record_id: recordId,
      site_id: siteId,
      header_hash: '',
      model_identity: modelIdentity,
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
    return record;
  }

  /**
   * Curate a lesson into Layer-1 `ProjectKbStore` and (when verified / positive-lift and not held-excluded)
   * mirror it atomically into `DurableJitSupportStore`.
   */
  curate(request: UnifiedCurateRequest): UnifiedCurateResult {
    const res = this.projectKb.curate(request);
    if (!res.recordId || request.action === 'SKIP') {
      return { ...res, mirroredToJit: false };
    }
    const lift = request.observedLift;
    if (lift !== undefined && Number.isFinite(lift) && request.recordOutcome !== false) {
      this.projectKb.recordOutcome(res.recordId, lift);
    }
    const entry = this.projectKb.list().find((e) => e.recordId === res.recordId);
    const qualifies =
      !request.heldExcluded &&
      Boolean(entry) &&
      ((lift !== undefined && Number.isFinite(lift) && lift > 0) ||
        (request.verified === true && (entry?.observedLift ?? 0) >= 0));
    if (!qualifies || !entry) {
      return { ...res, mirroredToJit: false };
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
    };
  }

  /**
   * Graduate a proven KB lesson into a function-local `SKILL.md` AND mirror it into `DurableJitSupportStore`
   * when positive-lift and JIT persistence is enabled.
   */
  graduateToSkill(
    recordId: string,
    options: GraduateSkillOptions & { mirrorToJit?: boolean; siteId?: string; modelIdentity?: string },
  ): GraduateSkillResult & { mirroredToJit: boolean } {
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
    }
    return { ...result, mirroredToJit };
  }
}

export function openUnifiedMemory(projectRoot: string, options: UnifiedMemoryOptions = {}): UnifiedMemoryFacade {
  return new UnifiedMemoryFacade(projectRoot, options);
}
