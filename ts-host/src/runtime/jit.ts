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
  querySha?: string;
  supportTracesSha?: string;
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
  rolloutId?: string;
  variationalRollout?: VariationalRolloutRecord;
}

const textEncoder = new TextEncoder();

/** Deterministic SHA-256 hex digest of UTF-8 text (browser/workerd/Node portable). */
export function sha256Hex(text: string): string {
  return bytesToHex(sha256(textEncoder.encode(text)));
}

/** Exact provenance cache key binding site, header, compiler, policy, base GGUF, optional KB generation, and live context/support hashes. */
export function compiledCacheKey(p: CompiledProvenance): string {
  const canonical = JSON.stringify({
    baseGgufSha256: p.baseGgufSha256 ?? '',
    compilerSha: p.compilerSha,
    headerSha: p.headerSha,
    ...(p.kbGeneration !== undefined && p.kbGeneration !== '' ? { kbGeneration: p.kbGeneration } : {}),
    policySha: p.policySha,
    ...(p.querySha !== undefined && p.querySha !== '' ? { querySha: p.querySha } : {}),
    siteId: p.siteId,
    ...(p.supportTracesSha !== undefined && p.supportTracesSha !== '' ? { supportTracesSha: p.supportTracesSha } : {}),
  });
  return sha256Hex(canonical);
}

const DEFAULT_MAX_QUERY_CHARS = 1024;
const DEFAULT_MAX_SUPPORT_TRACE_CHARS = 512;
const DEFAULT_MAX_SUPPORT_TRACES = 3;
const DEFAULT_MAX_SITES_IN_BUFFER = 256;

function compactText(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  if (maxChars <= 1) return normalized.slice(0, Math.max(0, maxChars));
  return `${normalized.slice(0, maxChars - 1)}…`;
}

function previewValue(value: unknown, maxChars: number, depth = 0, seen = new Set<object>()): string {
  if (maxChars <= 0) return '';
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  const kind = typeof value;
  if (kind === 'boolean' || kind === 'number') return compactText(String(value), maxChars);
  if (kind === 'bigint') return compactText(`${value}n`, maxChars);
  if (kind === 'string') {
    const innerBudget = Math.max(4, maxChars - 2);
    return JSON.stringify(compactText(value as string, innerBudget));
  }
  if (kind === 'symbol' || kind === 'function') return `[${kind}]`;
  if (value instanceof Error) {
    return compactText(`${value.name || 'Error'}(${value.message})`, maxChars);
  }
  const obj = value as object;
  if (seen.has(obj)) return '[circular]';
  if (depth >= 2) return Array.isArray(obj) ? `[Array(${obj.length})]` : '[Object]';
  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const limit = Math.min(obj.length, 6);
      const itemBudget = Math.max(16, Math.floor(maxChars / Math.max(1, limit)));
      const items: string[] = [];
      for (let i = 0; i < limit; i += 1) {
        items.push(previewValue(obj[i], itemBudget, depth + 1, seen));
      }
      if (obj.length > limit) items.push(`+${obj.length - limit}`);
      return compactText(`[${items.join(', ')}]`, maxChars);
    }
    const keys = Object.keys(obj as Record<string, unknown>).sort();
    const limit = Math.min(keys.length, 8);
    const itemBudget = Math.max(16, Math.floor(maxChars / Math.max(1, limit)));
    const pairs: string[] = [];
    for (let i = 0; i < limit; i += 1) {
      const key = keys[i]!;
      let fieldVal: unknown;
      try {
        fieldVal = (obj as Record<string, unknown>)[key];
      } catch {
        fieldVal = '[unreadable]';
      }
      pairs.push(`${key}:${previewValue(fieldVal, itemBudget, depth + 1, seen)}`);
    }
    if (keys.length > limit) pairs.push(`+${keys.length - limit}`);
    return compactText(`{${pairs.join(', ')}}`, maxChars);
  } finally {
    seen.delete(obj);
  }
}

export interface JitCallContextInput {
  siteId: string;
  name?: string;
  resolvedHeaderText: string;
  args?: ReadonlyArray<{ name: string; value: unknown }>;
  partialArgsJson?: string;
  callChain?: readonly string[];
  handoff?: string;
  recentError?: string;
  maxChars?: number;
}

/**
 * Build a compact, deterministic, bounded live call-context `queryText` combining the call site header summary,
 * live bound arguments, active invocation context, and any recent same-site error evidence.
 */
export function buildJitCallContextQuery(input: JitCallContextInput): string {
  const maxChars = Math.max(64, Math.min(4096, Math.floor(input.maxChars ?? DEFAULT_MAX_QUERY_CHARS)));
  const headerBudget = Math.min(360, Math.floor(maxChars * 0.4));
  const rawHeader = compactText(input.resolvedHeaderText || input.siteId, headerBudget);
  const namePrefix = input.name && !rawHeader.toLowerCase().includes(input.name.toLowerCase()) ? `${input.name}: ` : '';
  let headerLine = compactText(`${namePrefix}${rawHeader}`, headerBudget);

  const tailSections: string[] = [];
  if (input.args?.length) {
    const perArgBudget = Math.max(24, Math.min(180, Math.floor(380 / input.args.length)));
    const renderedArgs = input.args.map(({ name, value }) => `${name}=${previewValue(value, perArgBudget)}`).join(', ');
    tailSections.push(`Args: ${compactText(renderedArgs, Math.min(440, Math.floor(maxChars * 0.48)))}`);
  }
  if (input.partialArgsJson?.trim()) {
    tailSections.push(`Partial: ${compactText(input.partialArgsJson, 160)}`);
  }
  const contextParts: string[] = [];
  if (input.callChain?.length) {
    contextParts.push(`chain=${input.callChain.slice(-4).join('>')}`);
  }
  if (input.handoff?.trim()) {
    contextParts.push(`handoff=${compactText(input.handoff, 120)}`);
  }
  if (contextParts.length) {
    tailSections.push(`Context: ${compactText(contextParts.join('; '), 180)}`);
  }
  if (input.recentError?.trim()) {
    tailSections.push(`Prior error: ${compactText(input.recentError, 200)}`);
  }

  const tail = tailSections.join('\n');
  if (!tail) return compactText(headerLine, maxChars);
  const joined = `${headerLine}\n${tail}`;
  if (joined.length <= maxChars) return joined;

  // Prefer keeping live args / error context intact by shrinking the static header summary first.
  const remainingForHeader = maxChars - tail.length - 1;
  if (remainingForHeader >= 24) {
    headerLine = compactText(headerLine, remainingForHeader);
    return `${headerLine}\n${tail}`;
  }
  return compactText(joined, maxChars);
}

export interface JitSupportTraceInput {
  siteId: string;
  name?: string;
  resolvedHeaderText: string;
  args?: ReadonlyArray<{ name: string; value: unknown }>;
  output?: unknown;
  hasOutput?: boolean;
  toolNames?: readonly string[];
  maxChars?: number;
}

/**
 * Build a compact, bounded verified same-site execution summary recorded on successful completion and forwarded
 * as `support_traces` to subsequent live JIT compiles for the same site.
 */
export function buildJitSupportTraceSummary(input: JitSupportTraceInput): string {
  const maxChars = Math.max(64, Math.min(2048, Math.floor(input.maxChars ?? DEFAULT_MAX_SUPPORT_TRACE_CHARS)));
  const firstLine = (input.resolvedHeaderText || input.siteId).split(/\r?\n/).find(line => line.trim().length > 0) ?? input.siteId;
  const head = compactText(input.name ? `${input.name}: ${firstLine}` : firstLine, 120);
  const parts: string[] = [head];
  if (input.args?.length) {
    const perArgBudget = Math.max(20, Math.min(90, Math.floor(160 / input.args.length)));
    const rendered = input.args.map(({ name, value }) => `${name}=${previewValue(value, perArgBudget)}`).join(', ');
    parts.push(`Input: ${compactText(rendered, 180)}`);
  }
  if (input.toolNames?.length) {
    const uniqueTools = [...new Set(input.toolNames.filter(Boolean))].slice(0, 6);
    if (uniqueTools.length) parts.push(`Tools: ${compactText(uniqueTools.join(', '), 100)}`);
  }
  if (input.hasOutput) {
    parts.push(`Result: ${previewValue(input.output, 180)}`);
  }
  const joined = parts.join('\n');
  return joined.length <= maxChars ? joined : compactText(joined, maxChars);
}

export const DURABLE_SUPPORT_SCHEMA_VERSION = 1 as const;

export type EvidenceSource =
  | 'postcondition'
  | 'oracle_verified'
  | 'human_correction'
  | 'matched_repair';

export type VerificationOutcome = 'passed' | 'repaired' | 'failed_negative';

export interface DurableSupportRecord {
  schema_version: typeof DURABLE_SUPPORT_SCHEMA_VERSION;
  record_id?: string;
  trace_id?: string;
  site_id: string;
  header_hash: string;
  model_identity: string;
  evidence_source: EvidenceSource;
  query_text: string;
  verified_result: string;
  lesson_text: string;
  verification_outcome: VerificationOutcome;
  task_id?: string;
  source_group?: string;
  rule_id?: string;
  revision?: number;
  scope?: string;
  timestamp: string;
}

export interface PendingCallTraceRecord {
  schema_version: typeof DURABLE_SUPPORT_SCHEMA_VERSION;
  trace_id: string;
  site_id: string;
  name?: string;
  header_hash: string;
  model_identity: string;
  query_text: string;
  default_summary: string;
  outcome: string;
  detail?: string;
  task_id?: string;
  source_group?: string;
  timestamp: string;
}

export interface DurableSupportQuery {
  siteId: string;
  modelIdentity?: string;
  headerHash?: string;
  excludeTaskIds?: readonly string[];
  excludeSourceGroups?: readonly string[];
  limit?: number;
}

export interface DelayedOutcomeInput {
  verified: boolean;
  reward?: number;
  verificationOutcome?: VerificationOutcome;
  evidenceSource?: EvidenceSource;
  lessonText?: string;
  verifiedResult?: string;
  taskId?: string;
  sourceGroup?: string;
  ruleId?: string;
  revision?: number;
  scope?: string;
  modelIdentity?: string;
  cacheKey?: string;
  rolloutId?: string;
  split?: string;
  pushToKb?: boolean;
}

export interface RecordVerifiedSupportOptions {
  headerHash?: string;
  modelIdentity?: string;
  evidenceSource?: EvidenceSource;
  queryText?: string;
  verifiedResult?: string;
  verificationOutcome?: VerificationOutcome;
  taskId?: string;
  sourceGroup?: string;
  ruleId?: string;
  revision?: number;
  scope?: string;
  traceId?: string;
  pushToKb?: boolean;
}

export interface DomainRuleRevisionInput {
  siteId: string;
  ruleId: string;
  revision?: number;
  lessonText: string;
  verifiedResult?: string;
  queryText?: string;
  headerHash?: string;
  modelIdentity?: string;
  evidenceSource?: EvidenceSource;
  verificationOutcome?: VerificationOutcome;
  taskId?: string;
  sourceGroup?: string;
  scope?: string;
  pushToKb?: boolean;
}

export interface RecordRemoteSupportResult {
  ok: boolean;
  admitted?: boolean;
  kbWritten?: boolean;
  retracted?: boolean;
  superseded?: boolean;
  recordId?: string | null;
  ruleId?: string | null;
  revision?: number | null;
  kbGeneration?: string | number | null;
  kbReloadCount?: number | null;
}

export interface CompileSiteOutcomeInput {
  reward: number;
  passed?: boolean;
  cacheKey?: string;
  rolloutId?: string;
  siteId?: string;
  taskId?: string;
  group?: string;
  split?: string;
  variationalRollout?: VariationalRolloutRecord;
}

export interface RecordRemoteOutcomeResult {
  ok: boolean;
  logged?: number;
  reason?: string;
  split?: string;
  reward?: number;
}

/**
 * Durable cross-session store interface for verified JIT support records, versioned domain rules,
 * and pending call traces awaiting delayed post-execution verification.
 *
 * Portable interface: `MemoryDurableJitSupportStore` runs anywhere; `FileDurableJitSupportStore`
 * (`runtime/jit-support-store-node.ts`) provides atomic file-backed JSONL persistence on Node.
 */
export interface DurableJitSupportStore {
  append(record: DurableSupportRecord): void;
  loadVerified(query: DurableSupportQuery): DurableSupportRecord[];
  allRecords?(): DurableSupportRecord[];
  recordPendingTrace?(trace: PendingCallTraceRecord): void;
  getPendingTrace?(traceId: string): PendingCallTraceRecord | undefined;
  resolveRuleRevision?(siteId: string, ruleId: string, modelIdentity?: string): DurableSupportRecord | undefined;
}

const VALID_EVIDENCE_SOURCES = new Set<string>([
  'postcondition',
  'oracle_verified',
  'human_correction',
  'matched_repair',
]);

const VALID_VERIFICATION_OUTCOMES = new Set<string>([
  'passed',
  'repaired',
  'failed_negative',
]);

export function isValidDurableSupportRecord(raw: unknown): raw is DurableSupportRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (r.schema_version !== DURABLE_SUPPORT_SCHEMA_VERSION) return false;
  if (typeof r.site_id !== 'string' || !r.site_id.trim()) return false;
  if (typeof r.header_hash !== 'string') return false;
  if (typeof r.model_identity !== 'string') return false;
  if (typeof r.evidence_source !== 'string' || !VALID_EVIDENCE_SOURCES.has(r.evidence_source)) return false;
  if (typeof r.verification_outcome !== 'string' || !VALID_VERIFICATION_OUTCOMES.has(r.verification_outcome)) return false;
  if (typeof r.query_text !== 'string') return false;
  if (typeof r.verified_result !== 'string' || typeof r.lesson_text !== 'string') return false;
  if (typeof r.timestamp !== 'string' || !r.timestamp) return false;
  if (r.revision !== undefined && (typeof r.revision !== 'number' || !Number.isFinite(r.revision))) return false;
  return true;
}

/**
 * Resolve active verified support records from a raw append-only log:
 * 1. Filters by `site_id` (or wildcard `'*'`), `model_identity`, and optional `header_hash`.
 * 2. Collapses versioned `rule_id` groups to the highest `revision` (ties broken by log order),
 *    so a revised or retracted rule cleanly supersedes all older revisions.
 * 3. Rejects any `failed_negative` records so failed/unverified calls never enter positive support.
 * 4. Excludes records matching `excludeTaskIds` or `excludeSourceGroups` to prevent task/sibling leakage.
 * 5. Deduplicates identical support text keeping the most recent entry and caps to `limit`.
 */
export function selectActiveVerifiedSupportRecords(
  records: readonly DurableSupportRecord[],
  query: DurableSupportQuery,
): DurableSupportRecord[] {
  const excludedTasks = new Set((query.excludeTaskIds ?? []).filter(Boolean));
  const excludedGroups = new Set((query.excludeSourceGroups ?? []).filter(Boolean));

  const matched: Array<{ idx: number; rec: DurableSupportRecord }> = [];
  for (let idx = 0; idx < records.length; idx += 1) {
    const rec = records[idx]!;
    if (rec.site_id !== query.siteId && rec.site_id !== '*') continue;
    if (query.modelIdentity && rec.model_identity !== query.modelIdentity) continue;
    if (query.headerHash && rec.header_hash && rec.header_hash !== query.headerHash) continue;
    matched.push({ idx, rec });
  }

  // Resolve latest winning revision per rule_id BEFORE dropping failed_negative,
  // so a failed_negative retraction at a higher revision cleanly suppresses older revisions.
  const latestRuleById = new Map<string, { idx: number; rev: number; rec: DurableSupportRecord }>();
  for (const item of matched) {
    const ruleId = item.rec.rule_id?.trim();
    if (!ruleId) continue;
    const rev = item.rec.revision ?? 0;
    const prev = latestRuleById.get(ruleId);
    if (!prev || rev > prev.rev || (rev === prev.rev && item.idx > prev.idx)) {
      latestRuleById.set(ruleId, { idx: item.idx, rev, rec: item.rec });
    }
  }

  const winningRuleIndices = new Set<number>();
  for (const winner of latestRuleById.values()) {
    winningRuleIndices.add(winner.idx);
  }

  const active: DurableSupportRecord[] = [];
  for (const { idx, rec } of matched) {
    if (rec.rule_id?.trim() && !winningRuleIndices.has(idx)) continue;
    if (rec.verification_outcome !== 'passed' && rec.verification_outcome !== 'repaired') continue;
    if (rec.task_id && excludedTasks.has(rec.task_id)) continue;
    if (rec.source_group && excludedGroups.has(rec.source_group)) continue;
    const text = (rec.lesson_text || rec.verified_result).trim();
    if (!text) continue;
    active.push(rec);
  }

  // Deduplicate by effective text keeping newest occurrence.
  const dedupedReversed: DurableSupportRecord[] = [];
  const seenText = new Set<string>();
  for (let i = active.length - 1; i >= 0; i -= 1) {
    const rec = active[i]!;
    const text = (rec.lesson_text || rec.verified_result).trim();
    if (seenText.has(text)) continue;
    seenText.add(text);
    dedupedReversed.push(rec);
  }
  const deduped = dedupedReversed.reverse();
  if (query.limit !== undefined) {
    const cap = Math.max(1, Math.floor(query.limit));
    return deduped.slice(-cap);
  }
  return deduped;
}

/** Portable in-memory implementation of `DurableJitSupportStore` (for browser/workerd/unit tests). */
export class MemoryDurableJitSupportStore implements DurableJitSupportStore {
  private readonly records: DurableSupportRecord[] = [];
  private readonly pendingTraces = new Map<string, PendingCallTraceRecord>();

  append(record: DurableSupportRecord): void {
    this.records.push({ ...record });
  }

  loadVerified(query: DurableSupportQuery): DurableSupportRecord[] {
    return selectActiveVerifiedSupportRecords(this.records, query);
  }

  allRecords(): DurableSupportRecord[] {
    return this.records.map(r => ({ ...r }));
  }

  recordPendingTrace(trace: PendingCallTraceRecord): void {
    this.pendingTraces.set(trace.trace_id, { ...trace });
    while (this.pendingTraces.size > 512) {
      const oldest = this.pendingTraces.keys().next().value;
      if (oldest !== undefined) this.pendingTraces.delete(oldest);
    }
  }

  getPendingTrace(traceId: string): PendingCallTraceRecord | undefined {
    const hit = this.pendingTraces.get(traceId);
    return hit ? { ...hit } : undefined;
  }

  resolveRuleRevision(siteId: string, ruleId: string, modelIdentity?: string): DurableSupportRecord | undefined {
    let best: { idx: number; rev: number; rec: DurableSupportRecord } | undefined;
    for (let idx = 0; idx < this.records.length; idx += 1) {
      const rec = this.records[idx]!;
      if (rec.rule_id !== ruleId) continue;
      if (rec.site_id !== siteId && rec.site_id !== '*') continue;
      if (modelIdentity && rec.model_identity !== modelIdentity) continue;
      const rev = rec.revision ?? 0;
      if (!best || rev > best.rev || (rev === best.rev && idx > best.idx)) {
        best = { idx, rev, rec };
      }
    }
    return best ? { ...best.rec } : undefined;
  }
}

/**
 * Bounded per-runtime / per-site ring buffer of recent verified same-site trace summaries,
 * versioned domain rules, pending call traces for delayed outcome attribution, and recent error context.
 */
export class SiteSupportTraceBuffer {
  private readonly traces = new Map<string, string[]>();
  private readonly rules = new Map<string, Map<string, { revision: number; summary: string; retracted: boolean; order: number }>>();
  private readonly errors = new Map<string, string>();
  private readonly pendingTraces = new Map<string, PendingCallTraceRecord>();
  private readonly maxTracesPerSite: number;
  private readonly maxSites: number;
  private ruleSeq = 0;

  constructor(maxTracesPerSite = DEFAULT_MAX_SUPPORT_TRACES, maxSites = DEFAULT_MAX_SITES_IN_BUFFER) {
    this.maxTracesPerSite = Math.max(1, Math.min(8, Math.floor(maxTracesPerSite)));
    this.maxSites = Math.max(1, Math.floor(maxSites));
  }

  getTraces(siteId: string, limit?: number): readonly string[] {
    const cap = limit !== undefined ? Math.max(1, Math.min(this.maxTracesPerSite, Math.floor(limit))) : this.maxTracesPerSite;
    const regular = this.traces.get(siteId) ?? [];
    const activeRules: Array<{ order: number; summary: string }> = [];
    for (const key of [siteId, '*']) {
      const siteRules = this.rules.get(key);
      if (!siteRules) continue;
      for (const entry of siteRules.values()) {
        if (!entry.retracted && entry.summary) {
          activeRules.push({ order: entry.order, summary: entry.summary });
        }
      }
    }
    activeRules.sort((a, b) => a.order - b.order);
    const combined = [...regular, ...activeRules.map(r => r.summary)];
    if (!combined.length) return [];
    const seen = new Set<string>();
    const dedupedReversed: string[] = [];
    for (let i = combined.length - 1; i >= 0; i -= 1) {
      const text = combined[i]!;
      if (seen.has(text)) continue;
      seen.add(text);
      dedupedReversed.push(text);
    }
    return dedupedReversed.reverse().slice(-cap);
  }

  recordSuccess(siteId: string, summary: string): void {
    const clean = summary.trim();
    this.errors.delete(siteId);
    if (!clean) return;
    const prev = this.traces.get(siteId) ?? [];
    const next = prev.filter(item => item !== clean);
    next.push(clean);
    while (next.length > this.maxTracesPerSite) next.shift();
    if (this.traces.has(siteId)) this.traces.delete(siteId);
    this.traces.set(siteId, next);
    while (this.traces.size > this.maxSites) {
      const oldest = this.traces.keys().next().value;
      if (oldest !== undefined) this.traces.delete(oldest);
    }
  }

  recordRuleSuccess(siteId: string, ruleId: string, revision: number, summary: string): boolean {
    const clean = summary.trim();
    if (!clean) return false;
    let siteRules = this.rules.get(siteId);
    if (!siteRules) {
      siteRules = new Map();
      this.rules.set(siteId, siteRules);
    }
    const prev = siteRules.get(ruleId);
    if (prev && revision < prev.revision) return false;
    siteRules.set(ruleId, { revision, summary: clean, retracted: false, order: ++this.ruleSeq });
    this.errors.delete(siteId);
    return true;
  }

  retractRule(siteId: string, ruleId: string, revision: number): boolean {
    let siteRules = this.rules.get(siteId);
    if (!siteRules) {
      siteRules = new Map();
      this.rules.set(siteId, siteRules);
    }
    const prev = siteRules.get(ruleId);
    if (prev && revision < prev.revision) return false;
    siteRules.set(ruleId, { revision, summary: '', retracted: true, order: ++this.ruleSeq });
    return true;
  }

  recordPendingTrace(trace: PendingCallTraceRecord): void {
    this.pendingTraces.set(trace.trace_id, { ...trace });
    while (this.pendingTraces.size > 512) {
      const oldest = this.pendingTraces.keys().next().value;
      if (oldest !== undefined) this.pendingTraces.delete(oldest);
    }
  }

  getPendingTrace(traceId: string): PendingCallTraceRecord | undefined {
    const hit = this.pendingTraces.get(traceId);
    return hit ? { ...hit } : undefined;
  }

  recordFailure(siteId: string, detail: string): void {
    const clean = compactText(detail, 200);
    if (!clean) return;
    if (this.errors.has(siteId)) this.errors.delete(siteId);
    this.errors.set(siteId, clean);
    while (this.errors.size > this.maxSites) {
      const oldest = this.errors.keys().next().value;
      if (oldest !== undefined) this.errors.delete(oldest);
    }
  }

  clearError(siteId: string): void {
    this.errors.delete(siteId);
  }

  getRecentError(siteId: string): string | undefined {
    return this.errors.get(siteId);
  }

  clear(): void {
    this.traces.clear();
    this.rules.clear();
    this.errors.clear();
    this.pendingTraces.clear();
  }
}

const jitSiteContexts = new WeakMap<object, SiteSupportTraceBuffer>();
const runtimeDurableStores = new WeakMap<object, DurableJitSupportStore | null>();

interface RuntimeLikeWithJit {
  options?: {
    compiler?: { jit?: JitCompilerConfig };
  };
  platform?: {
    jitSupportStore?: (path?: string) => DurableJitSupportStore | undefined;
  };
}

/** Internal accessor for a runtime's per-site JIT context/support-trace buffer. */
export function jitContextStoreFor(runtimeObj: object, maxTraces?: number): SiteSupportTraceBuffer {
  let store = jitSiteContexts.get(runtimeObj);
  if (!store) {
    store = new SiteSupportTraceBuffer(maxTraces);
    jitSiteContexts.set(runtimeObj, store);
  }
  return store;
}

/** Internal non-creating lookup for a runtime's per-site JIT context buffer. */
export function jitContextStorePeek(runtimeObj: object): SiteSupportTraceBuffer | undefined {
  return jitSiteContexts.get(runtimeObj);
}

/** Parse durable JIT support-store env flags (`NATLANG_JIT_SUPPORT_STORE`, opt-out `NATLANG_JIT_SUPPORT_PERSIST=0`). */
export function parseDurableSupportStoreEnv(
  env: Readonly<Record<string, string | undefined>> = readProcessEnv() ?? {},
): { persist: boolean; storePath?: string } {
  const persistFlag = parseBoolEnv(env.NATLANG_JIT_SUPPORT_PERSIST);
  const persist = persistFlag !== false;
  const rawPath = env.NATLANG_JIT_SUPPORT_STORE?.trim();
  const disabledPath = rawPath && ['off', '0', 'false', 'none'].includes(rawPath.toLowerCase());
  if (!persist || disabledPath) return { persist: false };
  return {
    persist: true,
    ...(rawPath ? { storePath: rawPath } : {}),
  };
}

/**
 * Resolve the active `DurableJitSupportStore` for a runtime (if configured and not opted out via
 * `NATLANG_JIT_SUPPORT_PERSIST=0`, `jit.supportPersist: false`, or `jit.supportStore: false`).
 */
export function resolveDurableSupportStore(
  runtimeObj: object,
  env?: Readonly<Record<string, string | undefined>>,
): DurableJitSupportStore | undefined {
  const rt = runtimeObj as RuntimeLikeWithJit;
  const jit = rt?.options?.compiler?.jit;
  const effectiveEnv = env ?? readProcessEnv() ?? {};
  const envCfg = parseDurableSupportStoreEnv(effectiveEnv);
  if (!envCfg.persist || jit?.supportPersist === false || jit?.supportStore === false) {
    return undefined;
  }
  if (jit?.supportStore && typeof jit.supportStore === 'object') {
    return jit.supportStore;
  }
  const explicitPath = typeof jit?.supportStore === 'string' && jit.supportStore.trim()
    ? jit.supportStore.trim()
    : envCfg.storePath;
  if (!explicitPath) return undefined;
  if (env === undefined && runtimeDurableStores.has(runtimeObj)) {
    return runtimeDurableStores.get(runtimeObj) ?? undefined;
  }
  const opened = rt?.platform?.jitSupportStore?.(explicitPath);
  if (env === undefined) {
    runtimeDurableStores.set(runtimeObj, opened ?? null);
  }
  return opened;
}

/**
 * Record an externally verified (e.g. task-oracle-passed) execution trace summary or versioned domain rule
 * into a runtime's per-site JIT `SiteSupportTraceBuffer` AND (when persistence is enabled) atomically into its
 * `DurableJitSupportStore`, invalidating stale compiled closures for `siteId`.
 */
export function recordVerifiedJitSupport(
  runtimeObj: object,
  siteId: string,
  summary: string,
  options: RecordVerifiedSupportOptions = {},
): DurableSupportRecord | null {
  const rt = runtimeObj as RuntimeLikeWithJit;
  const jit = rt?.options?.compiler?.jit;
  const maxTraces = jit?.maxSupportTraces;
  const buffer = jitContextStoreFor(runtimeObj, maxTraces);
  const durable = resolveDurableSupportStore(runtimeObj);
  const cleanSummary = summary.trim();
  const outcome: VerificationOutcome = options.verificationOutcome ?? 'passed';
  const evidenceSource: EvidenceSource = options.evidenceSource ?? 'oracle_verified';
  const modelIdentity = options.modelIdentity ?? jit?.modelIdentity ?? jit?.policySha ?? '';
  const ruleId = options.ruleId?.trim() || undefined;
  let revision = options.revision;
  if (ruleId && revision === undefined) {
    const prev = durable?.resolveRuleRevision?.(siteId, ruleId, modelIdentity || undefined);
    revision = (prev?.revision ?? 0) + 1;
  }

  const record: DurableSupportRecord = {
    schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
    ...(options.traceId ? { trace_id: options.traceId } : {}),
    site_id: siteId,
    header_hash: options.headerHash ?? '',
    model_identity: modelIdentity,
    evidence_source: evidenceSource,
    query_text: options.queryText ?? '',
    verified_result: (options.verifiedResult ?? cleanSummary).trim(),
    lesson_text: cleanSummary,
    verification_outcome: outcome,
    ...(options.taskId ? { task_id: options.taskId } : {}),
    ...(options.sourceGroup ? { source_group: options.sourceGroup } : {}),
    ...(ruleId ? { rule_id: ruleId, revision: revision ?? 1 } : {}),
    ...(options.scope ? { scope: options.scope } : {}),
    timestamp: new Date().toISOString(),
  };

  if (outcome === 'failed_negative') {
    if (ruleId) {
      buffer.retractRule(siteId, ruleId, revision ?? 1);
      jit?.cache?.invalidateSite(siteId);
    }
    durable?.append(record);
    return record;
  }

  if (!cleanSummary) return null;
  if (ruleId) {
    const applied = buffer.recordRuleSuccess(siteId, ruleId, revision ?? 1, cleanSummary);
    if (applied) jit?.cache?.invalidateSite(siteId);
  } else {
    buffer.recordSuccess(siteId, cleanSummary);
    jit?.cache?.invalidateSite(siteId);
  }
  durable?.append(record);
  if (jit?.recordSupportRemote && (options.pushToKb === true || (jit.syncSupportToKb && options.pushToKb !== false))) {
    void Promise.resolve(jit.recordSupportRemote(record)).catch(() => { /* background KB sync never throws synchronously */ });
  }
  return record;
}

/**
 * Attribute a delayed post-execution verification outcome (oracle pass, matched repair, human correction, or failure)
 * to a previously recorded call trace ID (`callId`).
 *
 * - Verified passes and explicit repairs promote to the runtime's `SiteSupportTraceBuffer`, persist atomically to the
 *   `DurableJitSupportStore` (when enabled), invalidate stale compiled closures for that site, and optionally push
 *   through to the remote `ScopedExperienceKB` (`POST /v1/compiler/support/record`).
 * - Unverified or failed outcomes (`verified: false` or `failed_negative`, or failed calls with no repair lesson)
 *   are NEVER promoted to positive support (so wrong child returns cannot pollute support).
 */
export async function recordDelayedOutcome(
  runtimeObj: object,
  traceId: string,
  outcome: DelayedOutcomeInput,
): Promise<DurableSupportRecord | null> {
  const rt = runtimeObj as RuntimeLikeWithJit;
  const jit = rt?.options?.compiler?.jit;
  const buffer = jitContextStoreFor(runtimeObj, jit?.maxSupportTraces);
  const durable = resolveDurableSupportStore(runtimeObj);
  const pending = buffer.getPendingTrace(traceId) ?? durable?.getPendingTrace?.(traceId);
  if (!pending) return null;

  const explicitLesson = outcome.lessonText?.trim() ?? '';
  const explicitResult = outcome.verifiedResult?.trim() ?? '';
  let effectiveOutcome: VerificationOutcome;
  if (!outcome.verified || outcome.verificationOutcome === 'failed_negative') {
    effectiveOutcome = 'failed_negative';
  } else if (pending.outcome !== 'done') {
    // A failed call can only promote if an explicit repair/correction lesson was supplied.
    if (outcome.verificationOutcome === 'repaired' || explicitLesson || explicitResult) {
      effectiveOutcome = 'repaired';
    } else {
      effectiveOutcome = 'failed_negative';
    }
  } else {
    effectiveOutcome = outcome.verificationOutcome ?? 'passed';
  }

  const lessonText = explicitLesson || explicitResult || (effectiveOutcome === 'failed_negative' ? '' : pending.default_summary);
  const verifiedResult = explicitResult || explicitLesson || (effectiveOutcome === 'failed_negative' ? '' : pending.default_summary);
  const evidenceSource: EvidenceSource = outcome.evidenceSource
    ?? (effectiveOutcome === 'repaired' ? 'matched_repair' : 'oracle_verified');
  const modelIdentity = outcome.modelIdentity ?? pending.model_identity ?? jit?.modelIdentity ?? jit?.policySha ?? '';
  const ruleId = outcome.ruleId?.trim() || undefined;
  let revision = outcome.revision;
  if (ruleId && revision === undefined) {
    const prev = durable?.resolveRuleRevision?.(pending.site_id, ruleId, modelIdentity || undefined);
    revision = (prev?.revision ?? 0) + 1;
  }

  const record: DurableSupportRecord = {
    schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
    trace_id: pending.trace_id,
    site_id: pending.site_id,
    header_hash: pending.header_hash,
    model_identity: modelIdentity,
    evidence_source: evidenceSource,
    query_text: pending.query_text,
    verified_result: verifiedResult,
    lesson_text: lessonText,
    verification_outcome: effectiveOutcome,
    ...(outcome.taskId ?? pending.task_id ? { task_id: outcome.taskId ?? pending.task_id } : {}),
    ...(outcome.sourceGroup ?? pending.source_group ? { source_group: outcome.sourceGroup ?? pending.source_group } : {}),
    ...(ruleId ? { rule_id: ruleId, revision: revision ?? 1 } : {}),
    ...(outcome.scope ? { scope: outcome.scope } : {}),
    timestamp: new Date().toISOString(),
  };

  durable?.append(record);

  if (effectiveOutcome === 'passed' || effectiveOutcome === 'repaired') {
    if (lessonText) {
      if (ruleId) {
        buffer.recordRuleSuccess(pending.site_id, ruleId, revision ?? 1, lessonText);
      } else {
        buffer.recordSuccess(pending.site_id, lessonText);
      }
      jit?.cache?.invalidateSite(pending.site_id);
    }
  } else if (ruleId) {
    buffer.retractRule(pending.site_id, ruleId, revision ?? 1);
    jit?.cache?.invalidateSite(pending.site_id);
  }

  if (
    jit?.recordSupportRemote
    && outcome.pushToKb !== false
    && (effectiveOutcome === 'passed' || effectiveOutcome === 'repaired' || Boolean(ruleId))
  ) {
    await jit.recordSupportRemote(record);
  }
  if (jit?.recordOutcomeRemote && outcome.pushToKb !== false) {
    const passed = effectiveOutcome === 'passed' || effectiveOutcome === 'repaired';
    const reward = typeof outcome.reward === 'number' && Number.isFinite(outcome.reward)
      ? outcome.reward
      : (passed ? 1.0 : 0.0);
    const taskId = outcome.taskId ?? pending.task_id;
    const group = outcome.sourceGroup ?? pending.source_group ?? taskId;
    await jit.recordOutcomeRemote({
      reward,
      passed,
      ...(outcome.cacheKey ? { cacheKey: outcome.cacheKey } : {}),
      ...(outcome.rolloutId ? { rolloutId: outcome.rolloutId } : {}),
      siteId: pending.site_id,
      ...(taskId ? { taskId } : {}),
      ...(group ? { group } : {}),
      ...(outcome.split ? { split: outcome.split } : {}),
    });
  }
  return record;
}

/**
 * Insert or revise a versioned domain rule (`rule_id` + `revision`) in the runtime's support buffer,
 * durable store, and optional remote `ScopedExperienceKB` (cleanly superseding older revisions with frozen weights).
 */
export async function recordDomainRuleRevision(
  runtimeObj: object,
  input: DomainRuleRevisionInput,
): Promise<DurableSupportRecord> {
  const rt = runtimeObj as RuntimeLikeWithJit;
  const jit = rt?.options?.compiler?.jit;
  const record = recordVerifiedJitSupport(runtimeObj, input.siteId, input.lessonText, {
    headerHash: input.headerHash,
    modelIdentity: input.modelIdentity,
    evidenceSource: input.evidenceSource ?? 'human_correction',
    queryText: input.queryText,
    verifiedResult: input.verifiedResult ?? input.lessonText,
    verificationOutcome: input.verificationOutcome ?? 'passed',
    taskId: input.taskId,
    sourceGroup: input.sourceGroup,
    ruleId: input.ruleId,
    revision: input.revision,
    scope: input.scope,
    pushToKb: false,
  });
  if (!record) {
    throw new Error(`recordDomainRuleRevision requires non-empty lessonText for rule ${input.ruleId}`);
  }
  if (jit?.recordSupportRemote && input.pushToKb !== false) {
    await jit.recordSupportRemote(record);
  }
  return record;
}

export type SupportTracePolicy = 'oracle_only' | 'typed_return';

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

  invalidateSite(siteId: string): number {
    if (siteId === '*') return this.invalidateAll();
    let removed = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (entry.provenance.siteId === siteId) {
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
  queryText?: string;
  supportTraces?: readonly string[];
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
    rolloutId?: string;
    variationalRollout?: VariationalRolloutRecord;
  }>,
): Promise<CompiledSiteEntry> {
  const combined = req.partialArgsJson
    ? `${req.resolvedHeaderText}\n__NATLANG_PARTIAL__:${req.partialArgsJson}`
    : req.resolvedHeaderText;
  const headerSha = sha256Hex(combined);
  const trimmedQuery = req.queryText?.trim();
  const querySha = trimmedQuery ? sha256Hex(trimmedQuery) : undefined;
  const normalizedTraces = req.supportTraces?.map(t => t.trim()).filter(Boolean);
  const supportTracesSha = normalizedTraces?.length ? sha256Hex(JSON.stringify(normalizedTraces)) : undefined;
  const provenance: CompiledProvenance = {
    siteId: req.siteId,
    headerSha,
    compilerSha: req.compilerSha,
    policySha: req.policySha,
    baseGgufSha256: req.baseGgufSha256,
    ...(req.kbGeneration !== undefined && req.kbGeneration !== '' ? { kbGeneration: req.kbGeneration } : {}),
    ...(querySha ? { querySha } : {}),
    ...(supportTracesSha ? { supportTracesSha } : {}),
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
      ...(built.rolloutId ? { rolloutId: built.rolloutId } : {}),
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
  const key = compiledCacheKey(provenance);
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
      ...(built.rolloutId ? { rolloutId: built.rolloutId } : {}),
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
  /** Include compact live call-context `queryText` on each compile (default: true; opt-out: false or `NATLANG_COMPILE_SITE_STATIC_QUERY=1`). */
  includeCallContext?: boolean;
  /** Include recent verified same-site `supportTraces` on subsequent compiles (default: true; opt-out: false or `NATLANG_COMPILE_SITE_SUPPORT_TRACES=0`). */
  includeSupportTraces?: boolean;
  /** Policy governing which completions enter `SiteSupportTraceBuffer`: `'oracle_only'` (default: only explicit `recordVerifiedJitSupport(...)` calls or calls passing runtime `ensures` postconditions) or `'typed_return'` (opt-in legacy auto-record of bare typed returns; env `NATLANG_COMPILE_SITE_UNVERIFIED_SUPPORT=1`). */
  supportTracePolicy?: SupportTracePolicy;
  /** Max recent same-site trace summaries kept per site (default: 3, clamped to 1..8). */
  maxSupportTraces?: number;
  /** Max characters in live call-context `queryText` (default: 1024). */
  maxQueryChars?: number;
  /** Durable support store instance, JSONL file path (on Node), or `false` to opt out (`NATLANG_JIT_SUPPORT_STORE`). */
  supportStore?: DurableJitSupportStore | string | false;
  /** Toggle durable support persistence (default: true when store is configured; opt-out: `false` or `NATLANG_JIT_SUPPORT_PERSIST=0`). */
  supportPersist?: boolean;
  /** Model identity stamped on persisted support records and required on reload (default: `policySha`). */
  modelIdentity?: string;
  /** Current task ID stamped on persisted support records and excluded when loading durable support to prevent leakage. */
  taskId?: string;
  /** Current source group stamped on persisted support records and excluded when loading durable support. */
  sourceGroup?: string;
  /** Additional task IDs excluded when loading durable verified support. */
  excludeTaskIds?: readonly string[];
  /** Additional source groups excluded when loading durable verified support. */
  excludeSourceGroups?: readonly string[];
  /** Automatically write verified support through to remote `POST /v1/compiler/support/record` when server advertises it. */
  syncSupportToKb?: boolean;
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
  /** Include compact live call-context `queryText` on each compile (default: true; opt-out: false or `NATLANG_COMPILE_SITE_STATIC_QUERY=1`). */
  includeCallContext?: boolean;
  /** Include recent verified same-site `supportTraces` on subsequent compiles (default: true; opt-out: false or `NATLANG_COMPILE_SITE_SUPPORT_TRACES=0`). */
  includeSupportTraces?: boolean;
  /** Policy governing which completions enter `SiteSupportTraceBuffer`: `'oracle_only'` (default) or `'typed_return'` (`NATLANG_COMPILE_SITE_UNVERIFIED_SUPPORT=1`). */
  supportTracePolicy?: SupportTracePolicy;
  /** Max recent same-site trace summaries kept per site (default: 3, clamped to 1..8). */
  maxSupportTraces?: number;
  /** Max characters in live call-context `queryText` (default: 1024). */
  maxQueryChars?: number;
  /** Durable cross-session verified-support store instance, JSONL file path (Node), or `false` to opt out. */
  supportStore?: DurableJitSupportStore | string | false;
  /** Enable/disable durable support persistence (`false` or `NATLANG_JIT_SUPPORT_PERSIST=0` opts out). */
  supportPersist?: boolean;
  /** Model identity stamped on persisted support records and matched on reload (default: `policySha`). */
  modelIdentity?: string;
  /** Current task ID stamped on durable support records and excluded on reload to prevent leakage. */
  taskId?: string;
  /** Current source group stamped on durable support records and excluded on reload. */
  sourceGroup?: string;
  /** Additional task IDs excluded when loading durable verified support. */
  excludeTaskIds?: readonly string[];
  /** Additional source groups excluded when loading durable verified support. */
  excludeSourceGroups?: readonly string[];
  /** Automatically write verified support through to `recordSupportRemote` on postcondition/explicit verification. */
  syncSupportToKb?: boolean;
  /** Optional remote write-through hook pushing verified support/rules to `POST /v1/compiler/support/record`. */
  recordSupportRemote?: (record: DurableSupportRecord) => Promise<RecordRemoteSupportResult | void>;
  /** Optional remote outcome reporter pushing delayed verification rewards to `POST /v1/natlang/compile-site/outcome`. */
  recordOutcomeRemote?: (input: CompileSiteOutcomeInput) => Promise<RecordRemoteOutcomeResult | void>;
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
    rolloutId?: string;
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
  includeCallContext?: boolean;
  includeSupportTraces?: boolean;
  supportTracePolicy?: SupportTracePolicy;
  supportStore?: string;
  supportPersist?: boolean;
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

function readProcessEnv(): Readonly<Record<string, string | undefined>> | undefined {
  return (globalThis as { process?: { env?: Readonly<Record<string, string | undefined>> } }).process?.env;
}

function parseCompileSiteContextEnv(env: Readonly<Record<string, string | undefined>>): {
  includeCallContext?: boolean;
  includeSupportTraces?: boolean;
  supportTracePolicy?: SupportTracePolicy;
} {
  const staticQuery = parseBoolEnv(env.NATLANG_COMPILE_SITE_STATIC_QUERY);
  const callContextEnv = parseBoolEnv(env.NATLANG_COMPILE_SITE_CALL_CONTEXT);
  const includeCallContext = staticQuery === true
    ? false
    : (staticQuery === false ? true : callContextEnv);
  const includeSupportTraces = parseBoolEnv(env.NATLANG_COMPILE_SITE_SUPPORT_TRACES);
  const unverifiedSupport = parseBoolEnv(env.NATLANG_COMPILE_SITE_UNVERIFIED_SUPPORT);
  const supportTracePolicy: SupportTracePolicy | undefined =
    unverifiedSupport === true ? 'typed_return'
    : (unverifiedSupport === false ? 'oracle_only' : undefined);
  return {
    ...(includeCallContext !== undefined ? { includeCallContext } : {}),
    ...(includeSupportTraces !== undefined ? { includeSupportTraces } : {}),
    ...(supportTracePolicy !== undefined ? { supportTracePolicy } : {}),
  };
}

/** Resolve effective live call-context and support-trace flags from config + environment opt-outs. */
export function resolveJitContextFlags(
  jit: Pick<JitCompilerConfig, 'includeCallContext' | 'includeSupportTraces' | 'supportTracePolicy'>,
  env?: Readonly<Record<string, string | undefined>>,
): { includeCallContext: boolean; includeSupportTraces: boolean; supportTracePolicy: SupportTracePolicy } {
  const envFlags = parseCompileSiteContextEnv(env ?? readProcessEnv() ?? {});
  return {
    includeCallContext: jit.includeCallContext ?? envFlags.includeCallContext ?? true,
    includeSupportTraces: jit.includeSupportTraces ?? envFlags.includeSupportTraces ?? true,
    supportTracePolicy: jit.supportTracePolicy ?? envFlags.supportTracePolicy ?? 'oracle_only',
  };
}

/**
 * Parse live HTTP JIT compile-site settings from an environment map (`NATLANG_COMPILE_SITE_URL`,
 * `NATLANG_COMPILE_SITE_SCOPES`, `NATLANG_COMPILE_SITE_EXCLUDE_TASKS`, `NATLANG_COMPILE_SITE_TIMEOUT_MS`,
 * `NATLANG_COMPILE_SITE_SAMPLE_VARIATIONAL`, `NATLANG_COMPILE_SITE_SAMPLE_RETRIEVAL`,
 * `NATLANG_COMPILE_SITE_RETRIEVAL_TEMPERATURE`, `NATLANG_COMPILE_SITE_SAMPLE_SEED`,
 * `NATLANG_COMPILE_SITE_STATIC_QUERY`, `NATLANG_COMPILE_SITE_SUPPORT_TRACES`,
 * `NATLANG_COMPILE_SITE_UNVERIFIED_SUPPORT`).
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
  const ctxFlags = parseCompileSiteContextEnv(env);
  const rawSupportPersist = parseBoolEnv(env.NATLANG_JIT_SUPPORT_PERSIST);
  const rawSupportStore = env.NATLANG_JIT_SUPPORT_STORE?.trim();
  const supportStoreEnv = rawSupportStore && !['off', '0', 'false', 'none'].includes(rawSupportStore.toLowerCase())
    ? rawSupportStore
    : undefined;
  return {
    endpoint,
    ...(scopes ? { scopes } : {}),
    ...(excludeTasks ? { excludeTasks } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(sampleVariational !== undefined ? { sampleVariational } : {}),
    ...(sampleRetrieval !== undefined ? { sampleRetrieval } : {}),
    ...(retrievalTemperature !== undefined ? { retrievalTemperature } : {}),
    ...(sampleSeed !== undefined ? { sampleSeed } : {}),
    ...(ctxFlags.includeCallContext !== undefined ? { includeCallContext: ctxFlags.includeCallContext } : {}),
    ...(ctxFlags.includeSupportTraces !== undefined ? { includeSupportTraces: ctxFlags.includeSupportTraces } : {}),
    ...(ctxFlags.supportTracePolicy !== undefined ? { supportTracePolicy: ctxFlags.supportTracePolicy } : {}),
    ...(supportStoreEnv !== undefined ? { supportStore: supportStoreEnv } : {}),
    ...(rawSupportPersist !== undefined ? { supportPersist: rawSupportPersist } : {}),
  };
}

/**
 * Create an HTTP write-through recorder pushing verified support / rule revisions to
 * `POST ${baseUrl}/v1/compiler/support/record`.
 */
export function createHttpSupportRecorder(
  endpoint: string,
  options: Pick<HttpJitCompilerOptions, 'timeoutMs' | 'fetchImpl' | 'onKbMeta'> = {},
): NonNullable<JitCompilerConfig['recordSupportRemote']> {
  const baseUrl = endpoint.replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  return async record => {
    const controller = timeoutMs > 0 ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      const response = await doFetch(`${baseUrl}/v1/compiler/support/record`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          site_id: record.site_id,
          header_hash: record.header_hash,
          model_identity: record.model_identity,
          evidence_source: record.evidence_source,
          query_text: record.query_text,
          verified_result: record.verified_result,
          lesson_text: record.lesson_text,
          verification_outcome: record.verification_outcome,
          ...(record.task_id ? { task_id: record.task_id, task_ids: [record.task_id] } : {}),
          ...(record.source_group ? { source_group: record.source_group } : {}),
          ...(record.rule_id ? { rule_id: record.rule_id } : {}),
          ...(record.revision !== undefined ? { revision: record.revision } : {}),
          ...(record.trace_id ? { trace_id: record.trace_id } : {}),
          ...(record.scope ? { scope: record.scope } : {}),
          ...(record.record_id ? { record_id: record.record_id } : {}),
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`T3 support record failed (${response.status}): ${text.slice(0, 200)}`);
      }
      const payload = await response.json() as RecordRemoteSupportResult;
      const kbGen = payload.kbGeneration !== undefined && payload.kbGeneration !== null
        ? String(payload.kbGeneration)
        : undefined;
      const kbReloadCount = typeof payload.kbReloadCount === 'number' ? payload.kbReloadCount : undefined;
      if (options.onKbMeta && (kbGen !== undefined || kbReloadCount !== undefined)) {
        options.onKbMeta({ kbGeneration: kbGen, kbReloadCount });
      }
      return payload;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

/**
 * Create an HTTP delayed-outcome reporter posting oracle rewards to `POST ${baseUrl}/v1/natlang/compile-site/outcome`
 * so the T3 server logs verified variational KB rollouts (`variational_rollouts.jsonl`).
 */
export function createHttpCompileSiteOutcomeRecorder(
  endpoint: string,
  options: Pick<HttpJitCompilerOptions, 'timeoutMs' | 'fetchImpl'> = {},
): NonNullable<JitCompilerConfig['recordOutcomeRemote']> {
  const baseUrl = endpoint.replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  return async input => {
    const controller = timeoutMs > 0 ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      const response = await doFetch(`${baseUrl}/v1/natlang/compile-site/outcome`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          reward: input.reward,
          ...(input.passed !== undefined ? { passed: input.passed } : {}),
          ...(input.cacheKey ? { cache_key: input.cacheKey } : {}),
          ...(input.rolloutId ? { rollout_id: input.rolloutId } : {}),
          ...(input.siteId ? { site_id: input.siteId } : {}),
          ...(input.taskId ? { task_id: input.taskId } : {}),
          ...(input.group ? { group: input.group } : {}),
          ...(input.split ? { split: input.split } : {}),
          ...(input.variationalRollout ? { variational_rollout: input.variationalRollout } : {}),
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (response.status === 404) {
        return { ok: false, reason: 'not-found' };
      }
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`T3 compile-site outcome failed (${response.status}): ${text.slice(0, 200)}`);
      }
      return await response.json() as RecordRemoteOutcomeResult;
    } finally {
      if (timer) clearTimeout(timer);
    }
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
        rolloutId?: string | null;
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
        ...(typeof payload.rolloutId === 'string' && payload.rolloutId ? { rolloutId: payload.rolloutId } : {}),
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
  hasWriter?: boolean;
  supportsRecordSupport?: boolean;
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
      hasWriter?: unknown;
      supportsRecordSupport?: unknown;
      kbGeneration?: unknown;
      kbReloadCount?: unknown;
    };
    const compilerSha = typeof payload?.compilerSha === 'string' && payload.compilerSha ? payload.compilerSha : undefined;
    const policySha = typeof payload?.policySha === 'string' && payload.policySha ? payload.policySha : undefined;
    if (!compilerSha && !policySha) return null;
    const hasKb = typeof payload?.hasKb === 'boolean' ? payload.hasKb : undefined;
    const hasWriter = typeof payload?.hasWriter === 'boolean' ? payload.hasWriter : undefined;
    const supportsRecordSupport = typeof payload?.supportsRecordSupport === 'boolean' ? payload.supportsRecordSupport : undefined;
    const kbGeneration = (payload?.kbGeneration !== undefined && payload?.kbGeneration !== null)
      ? String(payload.kbGeneration) : undefined;
    const kbReloadCount = typeof payload?.kbReloadCount === 'number' ? payload.kbReloadCount : undefined;
    return {
      ...(compilerSha ? { compilerSha } : {}),
      ...(policySha ? { policySha } : {}),
      ...(hasKb !== undefined ? { hasKb } : {}),
      ...(hasWriter !== undefined ? { hasWriter } : {}),
      ...(supportsRecordSupport !== undefined ? { supportsRecordSupport } : {}),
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
  let discoveredHasWriter: boolean | undefined;
  let discoveredSupportsRecordSupport = false;
  let lastKbGen: string | undefined;
  let lastKbReload: number | undefined;
  if (!compilerSha || !policySha) {
    const discovered =
      (await probeHealthEndpoint(`${baseUrl}/v1/natlang/compile-site/health`, doFetch, timeoutMs))
      ?? (await probeHealthEndpoint(`${baseUrl}/health`, doFetch, timeoutMs));
    compilerSha ??= discovered?.compilerSha;
    policySha ??= discovered?.policySha;
    discoveredHasKb = Boolean(discovered?.hasKb);
    discoveredHasWriter = discovered?.hasWriter;
    discoveredSupportsRecordSupport = Boolean(discovered?.supportsRecordSupport);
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
  const effectiveIncludeSupportTraces = options.includeSupportTraces !== undefined
    ? options.includeSupportTraces
    : (discoveredHasWriter === false ? false : undefined);
  const cache = options.cache ?? new CompiledSiteCache(options.cacheMaxEntries ?? 1024, effectiveTtlMs);
  const handleKbMeta = (meta: { kbGeneration?: string; kbReloadCount?: number }) => {
    const genChanged = meta.kbGeneration !== undefined && lastKbGen !== undefined && meta.kbGeneration !== lastKbGen;
    const reloadChanged = meta.kbReloadCount !== undefined && lastKbReload !== undefined && meta.kbReloadCount !== lastKbReload;
    if (genChanged || reloadChanged) {
      cache.invalidateAll();
    }
    if (meta.kbGeneration !== undefined) lastKbGen = meta.kbGeneration;
    if (meta.kbReloadCount !== undefined) lastKbReload = meta.kbReloadCount;
    if (options.onKbMeta) options.onKbMeta(meta);
  };
  const compile = createHttpJitCompiler(baseUrl, {
    ...(options.scopes ? { scopes: options.scopes } : {}),
    ...(options.excludeTasks ? { excludeTasks: options.excludeTasks } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.sampleVariational !== undefined ? { sampleVariational: options.sampleVariational } : {}),
    ...(options.sampleRetrieval !== undefined ? { sampleRetrieval: options.sampleRetrieval } : {}),
    ...(options.retrievalTemperature !== undefined ? { retrievalTemperature: options.retrievalTemperature } : {}),
    ...(options.sampleSeed !== undefined ? { sampleSeed: options.sampleSeed } : {}),
    onKbMeta: handleKbMeta,
  });
  const enableRemoteSupport = Boolean(options.syncSupportToKb || discoveredSupportsRecordSupport);
  const recordSupportRemote = enableRemoteSupport
    ? createHttpSupportRecorder(baseUrl, {
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      onKbMeta: handleKbMeta,
    })
    : undefined;
  const recordOutcomeRemote = createHttpCompileSiteOutcomeRecorder(baseUrl, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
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
    ...(options.includeCallContext !== undefined ? { includeCallContext: options.includeCallContext } : {}),
    ...(effectiveIncludeSupportTraces !== undefined ? { includeSupportTraces: effectiveIncludeSupportTraces } : {}),
    ...(options.supportTracePolicy !== undefined ? { supportTracePolicy: options.supportTracePolicy } : {}),
    ...(options.maxSupportTraces !== undefined ? { maxSupportTraces: options.maxSupportTraces } : {}),
    ...(options.maxQueryChars !== undefined ? { maxQueryChars: options.maxQueryChars } : {}),
    ...(options.supportStore !== undefined ? { supportStore: options.supportStore } : {}),
    ...(options.supportPersist !== undefined ? { supportPersist: options.supportPersist } : {}),
    ...(options.modelIdentity ? { modelIdentity: options.modelIdentity } : {}),
    ...(options.taskId ? { taskId: options.taskId } : {}),
    ...(options.sourceGroup ? { sourceGroup: options.sourceGroup } : {}),
    ...(options.excludeTaskIds ? { excludeTaskIds: options.excludeTaskIds } : {}),
    ...(options.excludeSourceGroups ? { excludeSourceGroups: options.excludeSourceGroups } : {}),
    ...(options.syncSupportToKb !== undefined ? { syncSupportToKb: options.syncSupportToKb } : {}),
    ...(recordSupportRemote ? { recordSupportRemote } : {}),
    recordOutcomeRemote,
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
  const { endpoint, fallbackEndpoint, ...rest } = overrides;
  const explicitEndpoint = endpoint?.trim() || env.NATLANG_COMPILE_SITE_URL?.trim();
  const candidate = explicitEndpoint || fallbackEndpoint?.trim();
  if (!candidate) return undefined;
  // Scope, exclusions and support persistence apply equally to discovered and
  // explicit services. Keep discovery distinct so an absent service is optional.
  const parsed = parseCompileSiteEnv({ ...env, NATLANG_COMPILE_SITE_URL: candidate });
  if (!parsed) return undefined;
  const { endpoint: _ignored, ...settings } = parsed;
  const shared = { ...settings, ...rest };
  if (explicitEndpoint) {
    return createHttpJitConfig(normalizeServerBaseUrl(explicitEndpoint), shared);
  }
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
    ...(shared.includeSupportTraces === undefined && discovered.hasWriter === false ? { includeSupportTraces: false } : {}),
    ...(shared.syncSupportToKb === undefined && discovered.supportsRecordSupport ? { syncSupportToKb: true } : {}),
  });
}
