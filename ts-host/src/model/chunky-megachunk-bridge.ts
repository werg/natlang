/**
 * Opt-in Subagent / Lambda -> Parent Megachunk Neuralese Bridge (`chunky`).
 *
 * Activated ONLY when explicitly passed as `NatlangRuntimeOptions.chunkyBridge` or configured via
 * `NATLANG_CHUNKY_URL`. When unset, NatLang runtimes execute with zero behavioral change or overhead.
 */
import {
  ChunkySessionClient,
  formatSubagentTraceForMegachunk,
  type ChunkyClientOptions,
  type ChunkyCreateSessionOptions,
  type ChunkyForkSessionOptions,
  type ChunkyKbPromoteResponse,
  type ChunkyKbQueryHit,
  type ChunkyKbQueryResponse,
  type EncodedMegachunk,
  type PrefillMegachunkResponse,
} from './chunky-client.js';
import type {
  ChunkyChildCompleteContext,
  ChunkyEncodedMegachunkMeta,
  ChunkyInvocationStartContext,
  ChunkyMegachunkHook,
  ChunkyMegachunkTelemetry,
} from '../runtime/chunky-hook.js';

export type ChunkyKbStartContext = {
  sessionId: string;
  hits: readonly ChunkyKbQueryHit[];
  telemetry: ChunkyKbQueryResponse['telemetry'];
  contextText: string;
  /** True when at least one hit supplied resolved text/snippet content (safe to inject into non-Chunky LLM prompts). */
  hasTextSnippets: boolean;
};

export type ChunkyInvocationEndMeta = {
  outcome?: string;
  verified?: boolean;
  taskId?: string;
  definitionId?: string;
};

export type ChunkyMegachunkBridgeOptions = (
  | { client: ChunkySessionClient; endpoint?: string }
  | ({ client?: undefined } & ChunkyClientOptions)
) & {
  /** Also write each subagent megachunk to the parent session's local KB (default true; set false or NATLANG_CHUNKY_WRITE_TO_KB=0 to opt out). */
  writeToKb?: boolean;
  /** Request `encoded_megachunk` tensors back from `prefill_megachunk` (default false). */
  returnTensors?: boolean;
  /** Automatically delete tracked `chunky` sessions when their owning invocations finish (default true). */
  autoCleanupSessions?: boolean;
  /** Maximum characters kept when serializing a child subagent trace (default 32000). */
  maxTraceChars?: number;
  /** Named durable Chunky KB ID to attach to sessions and promote verified records into. */
  kbId?: string;
  /** Optional hierarchical KB family scope forwarded on session creation and fork. */
  family?: string;
  /** Fork the parent's Chunky session O(1) on child invocation start (default true). */
  forkChildSessions?: boolean;
  /** Query live differentiable Chunky KB on invocation start when sidecar KB mode is active (default true when `kbId` or `writeToKb` is active). */
  queryKbOnStart?: boolean;
  /** Top-K hits requested from `queryKb` on invocation start (default 6). */
  kbQueryTopK?: number;
  /** Allow injecting metadata-only KB hit IDs (`[record=...]`) when no resolved text snippets are present (default false). */
  injectMetadataOnlyKbHits?: boolean;
  /** Promote explicitly verified session-local KB records into durable Chunky bank before `deleteSession` (default false). */
  promoteOnVerified?: boolean;
  /** Optional target durable KB ID for `promoteKb` (defaults to `kbId`). */
  promoteTargetKbId?: string;
  /** Optional persistence path forwarded to `promoteKb`. */
  promotePersistPath?: string;
  /** Optional observer invoked after each successful megachunk handoff. */
  onMegachunk?: (telemetry: ChunkyMegachunkTelemetry, response: PrefillMegachunkResponse) => void;
  /** Optional observer invoked after a live sidecar KB query on invocation start. */
  onKbQuery?: (callId: string, response: ChunkyKbQueryResponse) => void;
  /** Optional observer invoked after promoting verified session-local KB records. */
  onKbPromote?: (callId: string, response: ChunkyKbPromoteResponse) => void;
};

function decodeBase64Bytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBase64Bytes(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

/**
 * Merge consecutive compatible `[T_i, K, D]` rolling code packets along axis 0 so multi-turn
 * children preserve every turn's rolling codes without overwriting earlier turns.
 */
function mergeEncodedMegachunks(packets: readonly EncodedMegachunk[]): EncodedMegachunk[] {
  if (packets.length <= 1) return [...packets];
  const groups: EncodedMegachunk[][] = [];
  for (const pkt of packets) {
    const prevGroup = groups.at(-1);
    const prev = prevGroup?.[0];
    const compatible = Boolean(
      prev
      && prev.dtype === pkt.dtype
      && (prev.format ?? 'rolling.codes.v1') === (pkt.format ?? 'rolling.codes.v1')
      && prev.code_shape.length === 3
      && pkt.code_shape.length === 3
      && prev.code_shape[1] === pkt.code_shape[1]
      && prev.code_shape[2] === pkt.code_shape[2],
    );
    if (compatible && prevGroup) {
      prevGroup.push(pkt);
    } else {
      groups.push([pkt]);
    }
  }
  return groups.map(group => {
    if (group.length === 1) return group[0]!;
    const first = group[0]!;
    const codeParts = group.map(p => decodeBase64Bytes(p.code_b64));
    const mergedCodeBytes = concatBytes(codeParts);
    const totalT = group.reduce((acc, p) => acc + Number(p.code_shape[0] ?? 0), 0);
    const allHavePooled = group.every(
      p => typeof p.pooled_b64 === 'string' && Array.isArray(p.pooled_shape) && p.pooled_shape.length === 2
        && p.pooled_shape[1] === first.pooled_shape?.[1],
    );
    let pooledB64: string | undefined;
    let pooledShape: [number, number] | undefined;
    let pooledByteLen = 0;
    if (allHavePooled) {
      const pooledBytes = concatBytes(group.map(p => decodeBase64Bytes(p.pooled_b64!)));
      pooledB64 = encodeBase64Bytes(pooledBytes);
      pooledShape = [totalT, Number(first.pooled_shape![1])];
      pooledByteLen = pooledBytes.byteLength;
    }
    return {
      ...(first.format ? { format: first.format } : {}),
      code_b64: encodeBase64Bytes(mergedCodeBytes),
      code_shape: [totalT, Number(first.code_shape[1]), Number(first.code_shape[2])],
      ...(pooledB64 && pooledShape ? { pooled_b64: pooledB64, pooled_shape: pooledShape } : {}),
      dtype: first.dtype,
      byte_size: mergedCodeBytes.byteLength + pooledByteLen,
    };
  });
}

function encodedMetaOf(encoded: EncodedMegachunk | undefined): ChunkyEncodedMegachunkMeta | undefined {
  if (!encoded) return undefined;
  return {
    ...(encoded.format ? { format: encoded.format } : {}),
    code_shape: encoded.code_shape,
    ...(encoded.pooled_shape ? { pooled_shape: encoded.pooled_shape } : {}),
    dtype: encoded.dtype,
    code_bytes_b64: encoded.code_b64.length,
    ...(typeof encoded.pooled_b64 === 'string' ? { pooled_bytes_b64: encoded.pooled_b64.length } : {}),
    ...(typeof encoded.byte_size === 'number' ? { byte_size: encoded.byte_size } : {}),
  };
}

function formatParentGoal(context: ChunkyInvocationStartContext): string {
  const parts: string[] = [];
  const paramsSig = context.params.map(p => `${p.name}: ${p.type}`).join(', ');
  parts.push(`Parent call: ${context.name}(${paramsSig}) -> ${context.returns}`);
  if (context.instructions.trim()) {
    parts.push(context.instructions.trim());
  }
  if (context.params.length > 0) {
    const argLines = context.params.map(p => {
      let rendered: string;
      try {
        rendered = typeof p.value === 'string' ? p.value : JSON.stringify(p.value);
      } catch {
        rendered = String(p.value);
      }
      if (rendered && rendered.length > 500) rendered = `${rendered.slice(0, 485)}...[truncated]`;
      return `- ${p.name}: ${rendered}`;
    });
    parts.push(`Arguments:\n${argLines.join('\n')}`);
  }
  return parts.join('\n\n');
}

function parseBoolEnv(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return undefined;
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

function formatKbHitsForContext(
  hits: readonly ChunkyKbQueryHit[],
  options: { includeMetadataOnly?: boolean } = {},
): { contextText: string; hasTextSnippets: boolean } {
  if (!hits.length) return { contextText: '', hasTextSnippets: false };
  const admitted = hits.filter(h => h.admitted);
  const chosen = admitted.length > 0 ? admitted : hits.slice(0, 4);
  const withText = chosen
    .map(h => ({ hit: h, snippet: (h.text ?? h.snippet ?? '').trim() }))
    .filter(item => item.snippet.length > 0);
  if (withText.length > 0) {
    const lines = withText.map(({ hit: h, snippet }, i) => {
      const src = h.source_id ? ` source=${h.source_id}` : '';
      const task = h.task_id ? ` task=${h.task_id}` : '';
      const grp = h.group_id ? ` group=${h.group_id}` : '';
      const flag = h.admitted ? 'admitted' : 'candidate';
      return `${i + 1}. [${flag} score=${h.score.toFixed(3)}${src}${task}${grp}]: ${snippet}`;
    });
    return {
      contextText: `[Chunky Differentiable KB Hits]\n${lines.join('\n')}`,
      hasTextSnippets: true,
    };
  }
  if (!options.includeMetadataOnly) {
    return { contextText: '', hasTextSnippets: false };
  }
  const lines = chosen.map((h, i) => {
    const src = h.source_id ? ` source=${h.source_id}` : '';
    const task = h.task_id ? ` task=${h.task_id}` : '';
    const grp = h.group_id ? ` group=${h.group_id}` : '';
    const flag = h.admitted ? 'admitted' : 'candidate';
    return `${i + 1}. [record=${h.record_id} n=${h.ngram_order} score=${h.score.toFixed(3)} ${flag}${src}${task}${grp}]`;
  });
  return {
    contextText: `[Chunky Differentiable KB Hits]\n${lines.join('\n')}`,
    hasTextSnippets: false,
  };
}

/**
 * Bridges NatLang subagent/lambda completions into their parent invocation's `chunky` session as
 * parent-goal-conditioned megachunks (or direct latent tensor handoffs when the child already
 * produced an `encoded_megachunk`), forks child sessions O(1), queries live differentiable KB
 * hits on invocation start, and promotes verified session-local KB records before teardown.
 */
export class ChunkyMegachunkBridge implements ChunkyMegachunkHook {
  readonly client: ChunkySessionClient;
  private readonly writeToKb: boolean;
  private readonly returnTensors: boolean;
  private readonly autoCleanupSessions: boolean;
  private readonly maxTraceChars: number;
  private readonly kbId?: string;
  private readonly family?: string;
  private readonly forkChildSessions: boolean;
  private readonly queryKbOnStart: boolean;
  private readonly kbQueryTopK: number;
  private readonly injectMetadataOnlyKbHits: boolean;
  private readonly promoteOnVerified: boolean;
  private readonly promoteTargetKbId?: string;
  private readonly promotePersistPath?: string;
  private readonly onMegachunk?: (telemetry: ChunkyMegachunkTelemetry, response: PrefillMegachunkResponse) => void;
  private readonly onKbQuery?: (callId: string, response: ChunkyKbQueryResponse) => void;
  private readonly onKbPromote?: (callId: string, response: ChunkyKbPromoteResponse) => void;

  /** Active invocationId -> chunkySessionId mapping. */
  private readonly sessions = new Map<string, string>();
  /** In-flight session creation/fork promises, deduplicated for parallel child calls. */
  private readonly pendingSessions = new Map<string, Promise<string>>();
  /** invocationId -> formatted goal prompt for query-aware child compression. */
  private readonly invocationGoals = new Map<string, string>();
  /** childCallId -> parentCallId recorded at invocation start for deferred KB-only child forks. */
  private readonly invocationParents = new Map<string, string>();
  /** invocationId -> task/family metadata recorded at invocation start. */
  private readonly invocationMeta = new Map<string, { taskId?: string; family?: string }>();
  /** Invocations whose Chunky session was KB-forked and must reset conversation KV on Turn 1. */
  private readonly sessionsNeedingConversationReset = new Set<string>();
  /** Accumulated latent tensors produced across all turns of a chunky-backed child invocation. */
  private readonly childEncodedTensors = new Map<string, EncodedMegachunk[]>();
  /** Compact megachunk handles accumulated per parent invocation for history & telemetry. */
  private readonly parentMegachunks = new Map<string, ChunkyMegachunkTelemetry[]>();
  /** Sessions created/owned by this bridge (vs externally registered ones). */
  private readonly ownedSessions = new Set<string>();
  /** Invocations whose Chunky session received session-local KB writes. */
  private readonly sessionsWithKbWrites = new Set<string>();
  /** Invocations whose Chunky session was initialized with a systemPrompt at creation time. */
  private readonly sessionsWithSystemPrompt = new Set<string>();
  /** Invocations explicitly marked verified by a verifier/caller prior to teardown. */
  private readonly verifiedInvocations = new Set<string>();
  /** Live Chunky KB query results surfaced on invocation start. */
  private readonly invocationKbContexts = new Map<string, ChunkyKbStartContext>();
  /** Subscribers notified when an invocation ends (e.g. `ChunkyModelDriver` watermark pruning). */
  private readonly endListeners = new Set<(callId: string) => void>();
  /** True when a native `ChunkyModelDriver` is bound to this bridge (defers generation session creation to Turn 1). */
  private nativeDriverAttached = false;

  constructor(options: ChunkyMegachunkBridgeOptions) {
    this.client = options.client ?? new ChunkySessionClient({
      endpoint: options.endpoint!,
      apiKey: 'apiKey' in options ? options.apiKey : undefined,
      headers: 'headers' in options ? options.headers : undefined,
      timeoutMs: 'timeoutMs' in options ? options.timeoutMs : undefined,
      fetchImpl: 'fetchImpl' in options ? options.fetchImpl : undefined,
    });
    this.writeToKb = options.writeToKb !== false;
    this.returnTensors = options.returnTensors === true;
    this.autoCleanupSessions = options.autoCleanupSessions !== false;
    this.maxTraceChars = options.maxTraceChars ?? 32_000;
    this.kbId = options.kbId;
    this.family = options.family;
    this.forkChildSessions = options.forkChildSessions !== false;
    this.queryKbOnStart = options.queryKbOnStart ?? (Boolean(options.kbId) || this.writeToKb);
    this.kbQueryTopK = Math.max(1, options.kbQueryTopK ?? 6);
    this.injectMetadataOnlyKbHits = options.injectMetadataOnlyKbHits === true;
    this.promoteOnVerified = options.promoteOnVerified === true;
    this.promoteTargetKbId = options.promoteTargetKbId ?? options.kbId;
    this.promotePersistPath = options.promotePersistPath;
    this.onMegachunk = options.onMegachunk;
    this.onKbQuery = options.onKbQuery;
    this.onKbPromote = options.onKbPromote;
  }

  /** Return the tracked `chunky` session ID for an invocation, if one has been created or bound. */
  getSessionId(invocationId: string): string | undefined {
    return this.sessions.get(invocationId);
  }

  /** Bind an existing `chunky` session ID to an invocation (not deleted by auto-cleanup unless `owned: true`). */
  registerSession(invocationId: string, sessionId: string, options?: { owned?: boolean }): void {
    this.sessions.set(invocationId, sessionId);
    if (options?.owned) this.ownedSessions.add(invocationId);
  }

  /** Register or override the parent goal text used to condition child megachunk encoding. */
  registerInvocationGoal(invocationId: string, goalText: string): void {
    this.invocationGoals.set(invocationId, goalText);
  }

  /** Accumulate a pre-encoded latent megachunk tensor produced by a `chunky`-backed child turn. */
  registerChildEncodedMegachunk(childCallId: string, encoded: EncodedMegachunk): void {
    let list = this.childEncodedTensors.get(childCallId);
    if (!list) {
      list = [];
      this.childEncodedTensors.set(childCallId, list);
    }
    list.push(encoded);
  }

  /** Record whether a native `ChunkyModelDriver` owns generation sessions on this bridge. */
  setNativeDriverAttached(attached = true): void {
    this.nativeDriverAttached = attached;
  }

  /** True if a native `ChunkyModelDriver` is attached to this bridge. */
  hasNativeDriver(): boolean {
    return this.nativeDriverAttached;
  }

  /** True if child invocations should inherit parent KB via O(1) session forking. */
  shouldForkChildSessions(): boolean {
    return this.forkChildSessions;
  }

  /** Look up the recorded parent invocation ID for a child invocation, if any. */
  getParentCallId(invocationId: string): string | undefined {
    return this.invocationParents.get(invocationId);
  }

  /** Look up recorded task/family metadata for an invocation, if any. */
  getInvocationMeta(invocationId: string): { taskId?: string; family?: string } | undefined {
    return this.invocationMeta.get(invocationId);
  }

  /** Consume and return whether an invocation's forked session requires a fresh conversation reset on Turn 1. */
  consumeConversationReset(invocationId: string): boolean {
    return this.sessionsNeedingConversationReset.delete(invocationId);
  }

  /** Inspect all megachunk handles delivered to a given parent invocation so far. */
  megachunksForParent(parentCallId: string): readonly ChunkyMegachunkTelemetry[] {
    return this.parentMegachunks.get(parentCallId) ?? [];
  }

  /** Snapshot of all currently tracked `invocationId -> chunkySessionId` bindings. */
  activeSessions(): ReadonlyMap<string, string> {
    return new Map(this.sessions);
  }

  /** Mark an invocation's session as holding session-local KB writes eligible for promotion. */
  markSessionKbWritten(invocationId: string): void {
    this.sessionsWithKbWrites.add(invocationId);
  }

  /** Record an explicit verification receipt for an invocation so `onInvocationEnd` may promote its local KB. */
  markInvocationVerified(invocationId: string): void {
    this.verifiedInvocations.add(invocationId);
  }

  /** Return true if this invocation's Chunky session was created with a non-empty `systemPrompt`. */
  hasSystemPrompt(invocationId: string): boolean {
    return this.sessionsWithSystemPrompt.has(invocationId);
  }

  /** Register a listener invoked when an invocation ends (returns an unsubscribe callback). */
  addInvocationEndListener(listener: (callId: string) => void): () => void {
    this.endListeners.add(listener);
    return () => {
      this.endListeners.delete(listener);
    };
  }

  /** Retrieve the live Chunky KB hits surfaced at invocation start, if any. */
  getInvocationKbContext(invocationId: string): ChunkyKbStartContext | undefined {
    return this.invocationKbContexts.get(invocationId);
  }

  /** Ensure a `chunky` session exists for `invocationId`, creating one lazily and deduplicating concurrent callers. */
  async ensureSession(invocationId: string, opts?: ChunkyCreateSessionOptions): Promise<string> {
    const existing = this.sessions.get(invocationId);
    if (existing) return existing;
    const inflight = this.pendingSessions.get(invocationId);
    if (inflight) return inflight;
    const mergedOpts: ChunkyCreateSessionOptions = {
      ...(this.kbId ? { kbId: this.kbId } : {}),
      ...(this.family ? { family: this.family } : {}),
      ...opts,
    };
    const hasSys = typeof mergedOpts.systemPrompt === 'string' && mergedOpts.systemPrompt.trim().length > 0;
    const promise = (async () => {
      const created = await this.client.createSession(mergedOpts);
      this.sessions.set(invocationId, created.session_id);
      this.ownedSessions.add(invocationId);
      if (hasSys) this.sessionsWithSystemPrompt.add(invocationId);
      return created.session_id;
    })();
    this.pendingSessions.set(invocationId, promise);
    try {
      return await promise;
    } finally {
      this.pendingSessions.delete(invocationId);
    }
  }

  /** Fork the parent invocation's `chunky` session O(1) for a child invocation, forwarding `task_id`, `family`, and `inherit_kv`. */
  async forkChildSession(
    parentCallId: string,
    childCallId: string,
    opts?: ChunkyForkSessionOptions,
  ): Promise<string> {
    const existing = this.sessions.get(childCallId);
    if (existing) return existing;
    const inflight = this.pendingSessions.get(childCallId);
    if (inflight) return inflight;
    const effFamily = opts?.family ?? this.family;
    const effTaskId = opts?.task_id ?? opts?.taskId;
    const effInheritKv = opts?.inherit_kv ?? opts?.inheritKv;
    const promise = (async () => {
      const parentSessionId = await this.ensureSession(parentCallId, {
        ...(effTaskId ? { taskId: effTaskId } : {}),
        ...(effFamily ? { family: effFamily } : {}),
      });
      const forked = await this.client.forkSession(parentSessionId, {
        ...(effTaskId ? { taskId: effTaskId } : {}),
        ...(effFamily ? { family: effFamily } : {}),
        ...(opts?.sourceId || opts?.source_id ? { sourceId: opts.source_id ?? opts.sourceId } : {}),
        ...(effInheritKv !== undefined ? { inheritKv: effInheritKv } : {}),
      });
      this.sessions.set(childCallId, forked.session_id);
      this.ownedSessions.add(childCallId);
      if (effInheritKv === false) {
        this.sessionsNeedingConversationReset.add(childCallId);
      }
      return forked.session_id;
    })();
    this.pendingSessions.set(childCallId, promise);
    try {
      return await promise;
    } finally {
      this.pendingSessions.delete(childCallId);
    }
  }

  /** Query the live Chunky differentiable KB attached to an invocation's session. */
  async queryInvocationKb(
    invocationId: string,
    queryText: string,
    opts?: { topK?: number; excludeTaskIds?: readonly string[] },
  ): Promise<ChunkyKbStartContext | undefined> {
    const trimmed = queryText.trim();
    if (!trimmed) return undefined;
    const sessionId = this.sessions.get(invocationId);
    if (!sessionId) return undefined;
    const res = await this.client.queryKb(sessionId, {
      queryText: trimmed,
      topK: opts?.topK ?? this.kbQueryTopK,
      ...(opts?.excludeTaskIds ? { excludeTaskIds: opts.excludeTaskIds } : {}),
    });
    this.onKbQuery?.(invocationId, res);
    const formatted = formatKbHitsForContext(res.hits ?? [], {
      includeMetadataOnly: this.injectMetadataOnlyKbHits,
    });
    const ctx: ChunkyKbStartContext = {
      sessionId,
      hits: res.hits ?? [],
      telemetry: res.telemetry,
      contextText: formatted.contextText,
      hasTextSnippets: formatted.hasTextSnippets,
    };
    this.invocationKbContexts.set(invocationId, ctx);
    return ctx;
  }

  async onInvocationStart(
    context: ChunkyInvocationStartContext & { queryText?: string; family?: string; chunkyNative?: boolean },
  ): Promise<void> {
    const goal = formatParentGoal(context);
    this.invocationGoals.set(context.callId, goal);
    const effFamily = context.family ?? this.family;
    if (context.parentCallId) {
      this.invocationParents.set(context.callId, context.parentCallId);
    }
    this.invocationMeta.set(context.callId, { taskId: context.taskId, family: effFamily });

    // When a native `ChunkyModelDriver` drives generation, NEVER eagerly create a prompt-less
    // generation session or eagerly KV-fork a mid-turn parent session here. Defer session
    // creation / KB-only child forking until Turn 1 has the real systemPrompt + tool schemas.
    const isNativeDriver = context.chunkyNative === true || this.nativeDriverAttached;
    if (isNativeDriver) {
      return;
    }

    if (context.parentCallId && this.forkChildSessions) {
      await this.forkChildSession(context.parentCallId, context.callId, {
        taskId: context.taskId,
        family: effFamily,
        inheritKv: false,
      });
    } else if (this.kbId || this.queryKbOnStart) {
      await this.ensureSession(context.callId, {
        ...(this.kbId ? { kbId: this.kbId } : {}),
        ...(effFamily ? { family: effFamily } : {}),
        taskId: context.taskId,
      });
    }
    if (this.queryKbOnStart) {
      const queryText = (context.queryText ?? goal).trim();
      const targetCallId = this.sessions.has(context.callId)
        ? context.callId
        : (context.parentCallId && this.sessions.has(context.parentCallId) ? context.parentCallId : undefined);
      if (targetCallId && queryText) {
        try {
          const kbCtx = await this.queryInvocationKb(targetCallId, queryText);
          if (kbCtx && targetCallId !== context.callId) {
            this.invocationKbContexts.set(context.callId, kbCtx);
          }
        } catch {
          /* Best-effort KB query: never block invocation startup when server lacks kb/query or KB is empty. */
        }
      }
    }
  }

  async onChildComplete(context: ChunkyChildCompleteContext): Promise<ChunkyMegachunkTelemetry> {
    const parentSessionId = await this.ensureSession(context.parentCallId);
    const queuedEncoded = this.childEncodedTensors.get(context.callId);
    this.childEncodedTensors.delete(context.callId);
    const directPackets: EncodedMegachunk[] = context.encodedMegachunk
      ? [context.encodedMegachunk]
      : (queuedEncoded && queuedEncoded.length > 0 ? queuedEncoded : []);

    let response: PrefillMegachunkResponse;
    let handoffMode: 'trace_encode' | 'encoded_tensor';
    let traceChars: number | undefined;
    let effectiveWriteToKb: boolean;
    let totalChunksAdded = 0;
    let finalEncodedPacket: EncodedMegachunk | undefined;

    if (directPackets.length > 0) {
      handoffMode = 'encoded_tensor';
      const mergedPackets = mergeEncodedMegachunks(directPackets);
      let lastResp: PrefillMegachunkResponse | undefined;
      for (const pkt of mergedPackets) {
        const resp = await this.client.prefillMegachunk(parentSessionId, {
          encodedMegachunk: pkt,
          writeToKb: false,
          ...(this.returnTensors ? { returnTensors: true } : {}),
        });
        totalChunksAdded += resp.chunks_added;
        lastResp = resp;
        finalEncodedPacket = resp.encoded_megachunk ?? pkt;
      }
      response = {
        ...lastResp!,
        chunks_added: totalChunksAdded,
      };
      // Direct latent packets skip trace re-encoding for conversation state, but must NOT
      // silently disable `writeToKb` / `promoteOnVerified`: attach the structured child trace
      // into the parent session's local KB via `/kb/attach` whenever `writeToKb` is enabled.
      effectiveWriteToKb = false;
      if (this.writeToKb) {
        const traceText = formatSubagentTraceForMegachunk({
          name: context.name,
          definitionId: context.definitionId,
          callId: context.callId,
          params: context.params,
          returns: context.returns,
          instructions: context.instructions,
          events: context.events,
          outcome: context.outcome,
          detail: context.detail,
          returnValue: context.returnValue,
          hasReturnValue: context.hasReturnValue,
        }, { maxChars: this.maxTraceChars });
        if (traceText.trim()) {
          traceChars = traceText.length;
          const promptText = this.invocationGoals.get(context.parentCallId) ?? '';
          try {
            await this.client.attachLocalKb(
              parentSessionId,
              [
                {
                  text: traceText,
                  sourceId: `child:${context.name}:${context.callId}`,
                  ...(context.taskId ? { taskId: context.taskId } : {}),
                  ...(this.family ? { groupId: this.family } : {}),
                  ...(promptText ? { promptText } : {}),
                },
              ],
              ...(promptText ? [{ taskPrompt: promptText }] : []),
            );
            effectiveWriteToKb = true;
          } catch (error) {
            // Older Chunky servers without `/kb/attach` answer 404/405/501; keep the direct
            // latent megachunk handoff intact instead of failing `onChildComplete`.
            const status = (error as { status?: unknown })?.status;
            if (status !== 404 && status !== 405 && status !== 501) throw error;
          }
        }
      }
    } else {
      handoffMode = 'trace_encode';
      effectiveWriteToKb = this.writeToKb;
      const traceText = formatSubagentTraceForMegachunk({
        name: context.name,
        definitionId: context.definitionId,
        callId: context.callId,
        params: context.params,
        returns: context.returns,
        instructions: context.instructions,
        events: context.events,
        outcome: context.outcome,
        detail: context.detail,
        returnValue: context.returnValue,
        hasReturnValue: context.hasReturnValue,
      }, { maxChars: this.maxTraceChars });
      traceChars = traceText.length;
      const promptText = this.invocationGoals.get(context.parentCallId) ?? '';
      response = await this.client.prefillMegachunk(parentSessionId, {
        traceText,
        promptText,
        returnTensors: this.returnTensors,
        writeToKb: this.writeToKb,
        ...(context.taskId ? { taskId: context.taskId } : {}),
        ...(this.family ? { groupId: this.family } : {}),
      });
      finalEncodedPacket = response.encoded_megachunk;
    }

    const encodedMeta = encodedMetaOf(finalEncodedPacket);
    const telemetry: ChunkyMegachunkTelemetry = {
      megachunk_id: response.megachunk_id,
      chunks_added: response.chunks_added,
      compression_ratio: response.compression_ratio,
      parent_call_id: context.parentCallId,
      child_call_id: context.callId,
      child_name: context.name,
      parent_session_id: parentSessionId,
      handoff_mode: handoffMode,
      write_to_kb: effectiveWriteToKb,
      ...(traceChars !== undefined ? { trace_chars: traceChars } : {}),
      ...(encodedMeta ? { encoded_megachunk: encodedMeta } : {}),
    };

    if (effectiveWriteToKb) {
      this.sessionsWithKbWrites.add(context.parentCallId);
    }

    let history = this.parentMegachunks.get(context.parentCallId);
    if (!history) {
      history = [];
      this.parentMegachunks.set(context.parentCallId, history);
    }
    history.push(telemetry);
    this.onMegachunk?.(telemetry, response);
    return telemetry;
  }

  async onInvocationEnd(
    callId: string,
    _parentCallId: string | null,
    meta?: ChunkyInvocationEndMeta,
  ): Promise<void> {
    this.invocationGoals.delete(callId);
    this.invocationParents.delete(callId);
    this.invocationMeta.delete(callId);
    this.sessionsNeedingConversationReset.delete(callId);
    this.childEncodedTensors.delete(callId);
    this.invocationKbContexts.delete(callId);
    const markedVerified = this.verifiedInvocations.delete(callId);
    for (const listener of this.endListeners) {
      try { listener(callId); } catch { /* listener failure never blocks cleanup */ }
    }
    // Wait for any in-flight creation/fork for this invocation before promoting or deleting.
    const inflight = this.pendingSessions.get(callId);
    if (inflight) {
      try { await inflight; } catch { /* ignore creation failure on cleanup */ }
    }
    const sessionId = this.sessions.get(callId);
    const hadKbWrites = this.sessionsWithKbWrites.delete(callId);
    this.sessionsWithSystemPrompt.delete(callId);
    if (!sessionId) return;

    // Require an explicit verification receipt (`verified === true` from a verifier/caller)
    // and a non-failed outcome before promoting session-local KB into durable storage.
    const isVerified = (meta?.verified === true || markedVerified)
      && (meta?.outcome === undefined || meta.outcome === 'done');
    if (
      isVerified
      && this.promoteOnVerified
      && hadKbWrites
    ) {
      try {
        const promoted = await this.client.promoteKb(sessionId, {
          ...(this.promoteTargetKbId ? { targetKbId: this.promoteTargetKbId } : {}),
          ...(meta?.taskId ? { taskId: meta.taskId } : {}),
          ...(this.promotePersistPath ? { persistPath: this.promotePersistPath } : {}),
        });
        this.onKbPromote?.(callId, promoted);
      } catch {
        /* Best-effort promotion never blocks session teardown or fails a call. */
      }
    }

    if (!this.autoCleanupSessions) return;
    this.sessions.delete(callId);
    const owned = this.ownedSessions.delete(callId);
    if (owned) {
      try {
        await this.client.deleteSession(sessionId);
      } catch {
        /* best-effort cleanup when root/invocation finishes */
      }
    }
  }

  /** Delete all owned `chunky` sessions currently tracked by this bridge. */
  async close(): Promise<void> {
    const entries = [...this.sessions.entries()];
    this.sessions.clear();
    const owned = new Set(this.ownedSessions);
    this.ownedSessions.clear();
    this.invocationGoals.clear();
    this.invocationParents.clear();
    this.invocationMeta.clear();
    this.sessionsNeedingConversationReset.clear();
    this.childEncodedTensors.clear();
    this.sessionsWithKbWrites.clear();
    this.sessionsWithSystemPrompt.clear();
    this.verifiedInvocations.clear();
    this.invocationKbContexts.clear();
    for (const [invocationId] of entries) {
      for (const listener of this.endListeners) {
        try { listener(invocationId); } catch { /* ignore */ }
      }
    }
    await Promise.allSettled(
      entries
        .filter(([invocationId]) => owned.has(invocationId))
        .map(([, sessionId]) => this.client.deleteSession(sessionId)),
    );
  }
}

export type ChunkyMegachunkBridgeEnvOverrides = Partial<ChunkyClientOptions> & {
  client?: ChunkySessionClient;
  writeToKb?: boolean;
  returnTensors?: boolean;
  autoCleanupSessions?: boolean;
  maxTraceChars?: number;
  kbId?: string;
  family?: string;
  forkChildSessions?: boolean;
  queryKbOnStart?: boolean;
  kbQueryTopK?: number;
  injectMetadataOnlyKbHits?: boolean;
  promoteOnVerified?: boolean;
  promoteTargetKbId?: string;
  promotePersistPath?: string;
  onMegachunk?: (telemetry: ChunkyMegachunkTelemetry, response: PrefillMegachunkResponse) => void;
  onKbQuery?: (callId: string, response: ChunkyKbQueryResponse) => void;
  onKbPromote?: (callId: string, response: ChunkyKbPromoteResponse) => void;
};

/**
 * Create a `ChunkyMegachunkBridge` from environment variables (`NATLANG_CHUNKY_URL`, optional
 * `NATLANG_CHUNKY_API_KEY`, `NATLANG_CHUNKY_WRITE_TO_KB`, `NATLANG_CHUNKY_RETURN_TENSORS`,
 * `NATLANG_CHUNKY_KB_ID`, `NATLANG_CHUNKY_FAMILY`, `NATLANG_CHUNKY_PROMOTE_KB_ID`,
 * `NATLANG_CHUNKY_PROMOTE_PATH`, `NATLANG_CHUNKY_TIMEOUT_MS`), or return `undefined` when unset
 * or explicitly opted out (`NATLANG_CHUNKY_BRIDGE=0|off|false`).
 */
export function createChunkyMegachunkBridgeFromEnv(
  env: Readonly<Record<string, string | undefined>> = typeof process !== 'undefined' ? process.env : {},
  overrides: ChunkyMegachunkBridgeEnvOverrides = {},
): ChunkyMegachunkBridge | undefined {
  if (parseBoolEnv(env.NATLANG_CHUNKY_BRIDGE) === false) return undefined;
  const endpoint = (overrides.endpoint ?? env.NATLANG_CHUNKY_URL ?? '').trim();
  if (!endpoint && !overrides.client) return undefined;
  const timeoutRaw = env.NATLANG_CHUNKY_TIMEOUT_MS?.trim();
  const parsedTimeout = timeoutRaw && /^\d+$/.test(timeoutRaw) ? Number(timeoutRaw) : undefined;
  const writeToKb = overrides.writeToKb ?? parseBoolEnv(env.NATLANG_CHUNKY_WRITE_TO_KB) ?? true;
  const returnTensors = overrides.returnTensors ?? parseBoolEnv(env.NATLANG_CHUNKY_RETURN_TENSORS) ?? false;
  const apiKey = overrides.apiKey ?? (env.NATLANG_CHUNKY_API_KEY?.trim() || undefined);
  const timeoutMs = overrides.timeoutMs ?? parsedTimeout;
  const kbId = overrides.kbId ?? (env.NATLANG_CHUNKY_KB_ID?.trim() || undefined);
  const family = overrides.family ?? (env.NATLANG_CHUNKY_FAMILY?.trim() || undefined);
  const promoteTargetKbId = overrides.promoteTargetKbId ?? (env.NATLANG_CHUNKY_PROMOTE_KB_ID?.trim() || kbId);
  const promotePersistPath = overrides.promotePersistPath ?? (env.NATLANG_CHUNKY_PROMOTE_PATH?.trim() || undefined);
  const promoteOnVerified = overrides.promoteOnVerified ?? parseBoolEnv(env.NATLANG_CHUNKY_PROMOTE_ON_VERIFIED) ?? false;

  const sharedOpts = {
    writeToKb,
    returnTensors,
    autoCleanupSessions: overrides.autoCleanupSessions,
    maxTraceChars: overrides.maxTraceChars,
    ...(kbId ? { kbId } : {}),
    ...(family ? { family } : {}),
    ...(overrides.forkChildSessions !== undefined ? { forkChildSessions: overrides.forkChildSessions } : {}),
    ...(overrides.queryKbOnStart !== undefined ? { queryKbOnStart: overrides.queryKbOnStart } : {}),
    ...(overrides.kbQueryTopK !== undefined ? { kbQueryTopK: overrides.kbQueryTopK } : {}),
    ...(overrides.injectMetadataOnlyKbHits !== undefined
      ? { injectMetadataOnlyKbHits: overrides.injectMetadataOnlyKbHits }
      : {}),
    promoteOnVerified,
    ...(promoteTargetKbId ? { promoteTargetKbId } : {}),
    ...(promotePersistPath ? { promotePersistPath } : {}),
    onMegachunk: overrides.onMegachunk,
    onKbQuery: overrides.onKbQuery,
    onKbPromote: overrides.onKbPromote,
  };

  if (overrides.client) {
    return new ChunkyMegachunkBridge({
      client: overrides.client,
      ...sharedOpts,
    });
  }
  return new ChunkyMegachunkBridge({
    endpoint,
    ...(apiKey ? { apiKey } : {}),
    ...(overrides.headers ? { headers: overrides.headers } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
    ...sharedOpts,
  });
}
