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
  /** Optional observer invoked after each successful megachunk handoff. */
  onMegachunk?: (telemetry: ChunkyMegachunkTelemetry, response: PrefillMegachunkResponse) => void;
};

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

/**
 * Bridges NatLang subagent/lambda completions into their parent invocation's `chunky` session as
 * parent-goal-conditioned megachunks (or direct latent tensor handoffs when the child already
 * produced an `encoded_megachunk`).
 */
export class ChunkyMegachunkBridge implements ChunkyMegachunkHook {
  readonly client: ChunkySessionClient;
  private readonly writeToKb: boolean;
  private readonly returnTensors: boolean;
  private readonly autoCleanupSessions: boolean;
  private readonly maxTraceChars: number;
  private readonly onMegachunk?: (telemetry: ChunkyMegachunkTelemetry, response: PrefillMegachunkResponse) => void;

  /** Active invocationId -> chunkySessionId mapping. */
  private readonly sessions = new Map<string, string>();
  /** In-flight session creation promises, deduplicated for parallel child calls. */
  private readonly pendingSessions = new Map<string, Promise<string>>();
  /** invocationId -> formatted goal prompt for query-aware child compression. */
  private readonly invocationGoals = new Map<string, string>();
  /** Optional latent tensors already encoded by a chunky-backed child invocation. */
  private readonly childEncodedTensors = new Map<string, EncodedMegachunk>();
  /** Compact megachunk handles accumulated per parent invocation for history & telemetry. */
  private readonly parentMegachunks = new Map<string, ChunkyMegachunkTelemetry[]>();
  /** Sessions created/owned by this bridge (vs externally registered ones). */
  private readonly ownedSessions = new Set<string>();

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
    this.onMegachunk = options.onMegachunk;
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

  /** Register a pre-encoded latent megachunk tensor produced by a `chunky`-backed child invocation. */
  registerChildEncodedMegachunk(childCallId: string, encoded: EncodedMegachunk): void {
    this.childEncodedTensors.set(childCallId, encoded);
  }

  /** Inspect all megachunk handles delivered to a given parent invocation so far. */
  megachunksForParent(parentCallId: string): readonly ChunkyMegachunkTelemetry[] {
    return this.parentMegachunks.get(parentCallId) ?? [];
  }

  /** Snapshot of all currently tracked `invocationId -> chunkySessionId` bindings. */
  activeSessions(): ReadonlyMap<string, string> {
    return new Map(this.sessions);
  }

  /** Ensure a `chunky` session exists for `invocationId`, creating one lazily and deduplicating concurrent callers. */
  async ensureSession(invocationId: string, opts?: ChunkyCreateSessionOptions): Promise<string> {
    const existing = this.sessions.get(invocationId);
    if (existing) return existing;
    const inflight = this.pendingSessions.get(invocationId);
    if (inflight) return inflight;
    const promise = (async () => {
      const created = await this.client.createSession(opts);
      this.sessions.set(invocationId, created.session_id);
      this.ownedSessions.add(invocationId);
      return created.session_id;
    })();
    this.pendingSessions.set(invocationId, promise);
    try {
      return await promise;
    } finally {
      this.pendingSessions.delete(invocationId);
    }
  }

  /** Fork the parent invocation's `chunky` session for a child invocation and track it. */
  async forkChildSession(parentCallId: string, childCallId: string): Promise<string> {
    const parentSessionId = await this.ensureSession(parentCallId);
    const forked = await this.client.forkSession(parentSessionId);
    this.sessions.set(childCallId, forked.session_id);
    this.ownedSessions.add(childCallId);
    return forked.session_id;
  }

  onInvocationStart(context: ChunkyInvocationStartContext): void {
    this.invocationGoals.set(context.callId, formatParentGoal(context));
  }

  async onChildComplete(context: ChunkyChildCompleteContext): Promise<ChunkyMegachunkTelemetry> {
    const parentSessionId = await this.ensureSession(context.parentCallId);
    const directEncoded = context.encodedMegachunk ?? this.childEncodedTensors.get(context.callId);
    if (directEncoded) {
      this.childEncodedTensors.delete(context.callId);
    }

    let response: PrefillMegachunkResponse;
    let handoffMode: 'trace_encode' | 'encoded_tensor';
    let traceChars: number | undefined;
    let effectiveWriteToKb: boolean;

    if (directEncoded) {
      handoffMode = 'encoded_tensor';
      // Direct latent packets carry encoded_megachunk without text/tokens; chunky rejects write_to_kb: true with HTTP 400.
      effectiveWriteToKb = false;
      response = await this.client.prefillMegachunk(parentSessionId, {
        encodedMegachunk: directEncoded,
        writeToKb: false,
        ...(this.returnTensors ? { returnTensors: true } : {}),
      });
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
      });
    }

    const encodedMeta = encodedMetaOf(response.encoded_megachunk ?? directEncoded);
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

    let history = this.parentMegachunks.get(context.parentCallId);
    if (!history) {
      history = [];
      this.parentMegachunks.set(context.parentCallId, history);
    }
    history.push(telemetry);
    this.onMegachunk?.(telemetry, response);
    return telemetry;
  }

  async onInvocationEnd(callId: string, _parentCallId: string | null): Promise<void> {
    this.invocationGoals.delete(callId);
    this.childEncodedTensors.delete(callId);
    if (!this.autoCleanupSessions) return;
    // Wait for any in-flight creation for this invocation before deleting.
    const inflight = this.pendingSessions.get(callId);
    if (inflight) {
      try { await inflight; } catch { /* ignore creation failure on cleanup */ }
    }
    const sessionId = this.sessions.get(callId);
    if (!sessionId) return;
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
    this.childEncodedTensors.clear();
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
  onMegachunk?: (telemetry: ChunkyMegachunkTelemetry, response: PrefillMegachunkResponse) => void;
};

/**
 * Create a `ChunkyMegachunkBridge` from environment variables (`NATLANG_CHUNKY_URL`, optional
 * `NATLANG_CHUNKY_API_KEY`, `NATLANG_CHUNKY_WRITE_TO_KB`, `NATLANG_CHUNKY_RETURN_TENSORS`,
 * `NATLANG_CHUNKY_TIMEOUT_MS`), or return `undefined` when unset or explicitly opted out
 * (`NATLANG_CHUNKY_BRIDGE=0|off|false`).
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

  if (overrides.client) {
    return new ChunkyMegachunkBridge({
      client: overrides.client,
      writeToKb,
      returnTensors,
      autoCleanupSessions: overrides.autoCleanupSessions,
      maxTraceChars: overrides.maxTraceChars,
      onMegachunk: overrides.onMegachunk,
    });
  }
  return new ChunkyMegachunkBridge({
    endpoint,
    ...(apiKey ? { apiKey } : {}),
    ...(overrides.headers ? { headers: overrides.headers } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
    writeToKb,
    returnTensors,
    autoCleanupSessions: overrides.autoCleanupSessions,
    maxTraceChars: overrides.maxTraceChars,
    onMegachunk: overrides.onMegachunk,
  });
}
