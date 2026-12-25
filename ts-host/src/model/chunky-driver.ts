/**
 * Native stateful Chunky `ModelDriver` over `/v1/chunky/sessions/{id}/generate`,
 * `/v1/natlang/score`, O(1) session forking, and direct `encoded_megachunk` handoff.
 */
import type {
  DecisionRequest,
  DecisionScores,
  ModelTurn,
  ModelTurnOptions,
  ModelTurnRequest,
} from '../protocol/model.js';
import type { ModelDriver } from '../runtime/runtime.js';
import {
  ChunkySessionClient,
  type ChunkyClientOptions,
  type ChunkyForkSessionOptions,
  type ChunkyGenerateRequest,
  type ChunkyGenerateResponse,
} from './chunky-client.js';
import type { ChunkyMegachunkBridge } from './chunky-megachunk-bridge.js';

export type ChunkyDriverOptions = (
  | { client: ChunkySessionClient; endpoint?: string }
  | ({ client?: undefined } & ChunkyClientOptions)
) & {
  /** Optional `ChunkyMegachunkBridge` sharing session IDs, O(1) forks, and direct megachunk handoffs. */
  bridge?: ChunkyMegachunkBridge;
  /** Optional named durable KB ID attached when creating sessions or scoring decisions. */
  kbId?: string;
  /** Optional hierarchical KB family attached to created sessions and score calls. */
  family?: string;
  /** Default `max_chunks` when a turn omits `max_tokens`. */
  defaultMaxChunks?: number;
  /** Default `jacobi` toggle (default true). */
  jacobi?: boolean;
  /** Default `jacobi_lock_prob` (default 0.92). */
  jacobiLockProb?: number;
  /** Default `self_correct` toggle. */
  selfCorrect?: boolean;
  /** Request `encoded_megachunk` tensors back on turns so child invocations hand off ~9 KB latents directly. */
  returnTensors?: boolean;
  /** Optional model identifier tag for telemetry. */
  modelId?: string;
};

export type ChunkyModelDriver = ModelDriver & {
  readonly client: ChunkySessionClient;
  readonly bridge?: ChunkyMegachunkBridge;
  readonly model: string;
  /** O(1) prefix-shared fork of a parent invocation's Chunky session for a child invocation. */
  forkSession: (parentCallId: string, childCallId: string, opts?: ChunkyForkSessionOptions) => Promise<string>;
  /** Look up the tracked Chunky session ID for an invocation, if any. */
  getSessionId: (invocationId: string) => string | undefined;
  /** Delete all driver-owned Chunky sessions cleanly. */
  close: () => Promise<void>;
};

type RawMsg = {
  role?: unknown;
  content?: unknown;
  name?: unknown;
};

function renderMessageContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map(part => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const obj = part as Record<string, unknown>;
          if (typeof obj.text === 'string') return obj.text;
          if (obj.type === 'native_state' && typeof obj.id === 'string') return `[native_state:${obj.id}]`;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (content === null || content === undefined) return '';
  try {
    return JSON.stringify(content);
  } catch {
    return String(content);
  }
}

function parseToolCalls(rawCalls: readonly unknown[] | undefined): [string, Record<string, unknown>][] | undefined {
  if (!Array.isArray(rawCalls) || rawCalls.length === 0) return undefined;
  const parsed: [string, Record<string, unknown>][] = [];
  for (const item of rawCalls) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const fn = (obj.function && typeof obj.function === 'object' ? obj.function : obj) as Record<string, unknown>;
    const name = typeof fn.name === 'string' ? fn.name.trim() : '';
    if (!name) continue;
    let argsObj: Record<string, unknown> = {};
    const rawArgs = fn.arguments;
    if (typeof rawArgs === 'string' && rawArgs.trim()) {
      try {
        const decoded = JSON.parse(rawArgs);
        if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
          argsObj = decoded as Record<string, unknown>;
        } else {
          argsObj = { value: decoded };
        }
      } catch {
        argsObj = { raw: rawArgs };
      }
    } else if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
      argsObj = rawArgs as Record<string, unknown>;
    }
    parsed.push([name, argsObj]);
  }
  return parsed.length > 0 ? parsed : undefined;
}

function formatToolsAddendum(tools: readonly unknown[]): string {
  if (!Array.isArray(tools) || tools.length === 0) return '';
  const names: string[] = [];
  for (const t of tools) {
    if (!t || typeof t !== 'object') continue;
    const obj = t as Record<string, unknown>;
    const fn = (obj.function && typeof obj.function === 'object' ? obj.function : obj) as Record<string, unknown>;
    if (typeof fn.name === 'string' && fn.name.trim()) {
      names.push(fn.name.trim());
    }
  }
  return names.length > 0 ? `\n\nAvailable tools: ${names.join(', ')}` : '';
}

/**
 * Create a native stateful Chunky `ModelDriver` supporting multi-turn stateful generation,
 * teacher-forced NatLang decision scoring (`/v1/natlang/score`), O(1) session forking,
 * and direct `encoded_megachunk` handoff into `ChunkyMegachunkBridge`.
 */
export function createChunkyDriver(options: ChunkyDriverOptions): ChunkyModelDriver {
  const client = options.client ?? new ChunkySessionClient({
    endpoint: options.endpoint!,
    apiKey: 'apiKey' in options ? options.apiKey : undefined,
    headers: 'headers' in options ? options.headers : undefined,
    timeoutMs: 'timeoutMs' in options ? options.timeoutMs : undefined,
    fetchImpl: 'fetchImpl' in options ? options.fetchImpl : undefined,
  });
  const bridge = options.bridge;
  const localSessions = new Map<string, string>();
  const ownedSessions = new Set<string>();
  const seenMessageCounts = new Map<string, number>();

  const getSessionId = (invocationId: string): string | undefined =>
    bridge?.getSessionId(invocationId) ?? localSessions.get(invocationId);

  const ensureSession = async (
    invocationId: string,
    systemPrompt: string | undefined,
    signal?: AbortSignal,
  ): Promise<string> => {
    const existing = getSessionId(invocationId);
    if (existing) return existing;
    const createOpts = {
      ...(systemPrompt ? { systemPrompt } : {}),
      ...(options.kbId ? { kbId: options.kbId } : {}),
      ...(options.family ? { family: options.family } : {}),
      taskId: invocationId,
    };
    if (bridge) {
      return bridge.ensureSession(invocationId, createOpts);
    }
    const created = await client.createSession(createOpts, signal);
    localSessions.set(invocationId, created.session_id);
    ownedSessions.add(invocationId);
    return created.session_id;
  };

  const forkSession = async (
    parentCallId: string,
    childCallId: string,
    opts?: ChunkyForkSessionOptions,
  ): Promise<string> => {
    if (bridge) {
      return bridge.forkChildSession(parentCallId, childCallId, {
        ...opts,
        ...(opts?.family === undefined && options.family ? { family: options.family } : {}),
      });
    }
    const parentSessionId = await ensureSession(parentCallId, undefined);
    const forked = await client.forkSession(parentSessionId, {
      ...opts,
      ...(opts?.family === undefined && options.family ? { family: options.family } : {}),
    });
    localSessions.set(childCallId, forked.session_id);
    ownedSessions.add(childCallId);
    return forked.session_id;
  };

  const turnFn = async (
    request: ModelTurnRequest,
    signal?: AbortSignal,
    _turnOptions?: ModelTurnOptions,
  ): Promise<ModelTurn> => {
    const invocationId = request.invocation_id ?? `chunky_turn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const messages = (Array.isArray(request.messages) ? request.messages : []) as RawMsg[];
    const prevCount = seenMessageCounts.get(invocationId) ?? 0;

    let systemPrompt: string | undefined;
    if (prevCount === 0) {
      const sysParts = messages
        .filter(m => String(m?.role ?? '').toLowerCase() === 'system')
        .map(m => renderMessageContent(m.content))
        .filter(Boolean);
      const toolHint = formatToolsAddendum(request.tools);
      const combinedSys = `${sysParts.join('\n\n')}${toolHint}`.trim();
      if (combinedSys) systemPrompt = combinedSys;
    }

    const sessionId = await ensureSession(invocationId, systemPrompt, signal);
    const deltaMessages = prevCount > 0 && messages.length > prevCount
      ? messages.slice(prevCount)
      : messages.filter(m => String(m?.role ?? '').toLowerCase() !== 'system');

    const genReq: ChunkyGenerateRequest = {
      ...(request.max_tokens !== null && request.max_tokens !== undefined ? { maxTokens: request.max_tokens } : {}),
      ...(request.max_tokens === null && options.defaultMaxChunks !== undefined
        ? { maxChunks: options.defaultMaxChunks }
        : {}),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.top_p !== undefined ? { topP: request.top_p } : {}),
      ...(options.jacobi !== undefined ? { jacobi: options.jacobi } : {}),
      ...(options.jacobiLockProb !== undefined ? { jacobiLockProb: options.jacobiLockProb } : {}),
      ...(options.selfCorrect !== undefined ? { selfCorrect: options.selfCorrect } : {}),
      ...(options.returnTensors ? { returnTensors: true, compressToMegachunk: true } : {}),
      taskId: invocationId,
    };

    const nonAssistantDelta = deltaMessages.filter(m => String(m?.role ?? '').toLowerCase() !== 'assistant');
    const lastObs = nonAssistantDelta.at(-1);
    const lastRole = String(lastObs?.role ?? '').toLowerCase();
    if (lastRole === 'tool') {
      const toolBlocks = nonAssistantDelta
        .filter(m => String(m?.role ?? '').toLowerCase() === 'tool')
        .map(m => renderMessageContent(m.content))
        .filter(Boolean);
      genReq.toolResponse = toolBlocks.join('\n\n') || renderMessageContent(lastObs?.content);
      genReq.toolName = typeof lastObs?.name === 'string' && lastObs.name.trim() ? lastObs.name.trim() : 'tool';
    } else if (nonAssistantDelta.length > 0) {
      genReq.userText = nonAssistantDelta
        .map(m => renderMessageContent(m.content))
        .filter(Boolean)
        .join('\n\n');
    }

    const response: ChunkyGenerateResponse = await client.generate(sessionId, genReq, signal);
    // Record message watermark including the assistant reply that the agent loop will append next.
    seenMessageCounts.set(invocationId, messages.length + 1);

    if (response.encoded_megachunk && bridge && request.invocation_id) {
      bridge.registerChildEncodedMegachunk(request.invocation_id, response.encoded_megachunk);
    }

    const calls = parseToolCalls(response.tool_calls);
    const turn: ModelTurn = {
      ...(response.text ? { text: response.text } : {}),
      ...(response.reasoning_content ? { reasoning: response.reasoning_content } : {}),
      ...(calls ? { calls, raw_calls: response.tool_calls } : {}),
      ...(Array.isArray(response.token_ids) ? { completion_tokens: response.token_ids.length } : {}),
      ...(response.stop_reason === 'length' ? { truncated: true } : {}),
      transport_provenance: {
        backend: 'chunky',
        session_id: sessionId,
        chunks_generated: response.chunks_generated,
        ...(response.kb_telemetry ? { kb_telemetry: response.kb_telemetry } : {}),
        ...(response.jacobi_iters !== undefined ? { jacobi_iters: response.jacobi_iters } : {}),
        ...(response.jacobi_locked_frac !== undefined ? { jacobi_locked_frac: response.jacobi_locked_frac } : {}),
        ...(response.encoded_megachunk ? { encoded_megachunk_returned: true } : {}),
      },
      raw_response: response as unknown as Record<string, unknown>,
    };
    return turn;
  };

  const decide = async (request: DecisionRequest, signal?: AbortSignal): Promise<DecisionScores> => {
    const existingSession = request.invocation_id ? getSessionId(request.invocation_id) : undefined;
    const res = await client.scoreOptions({
      options: request.options,
      messages: request.messages,
      ...(existingSession && (!request.messages || request.messages.length === 0) ? { sessionId: existingSession } : {}),
      ...(request.reasoning !== undefined ? { reasoning: request.reasoning } : {}),
      ...(request.open_reply !== undefined ? { openReply: request.open_reply } : {}),
      ...(options.kbId ? { kbId: options.kbId } : {}),
      ...(options.family ? { family: options.family } : {}),
      ...(request.invocation_id ? { taskId: request.invocation_id } : {}),
    }, signal);
    return {
      log_probs: res.log_probs,
      ...(res.tokens ? { tokens: res.tokens } : {}),
      ...(res.prompt_tokens !== undefined ? { prompt_tokens: res.prompt_tokens } : {}),
      work: { requests: 1, completion_tokens: 0 },
    };
  };

  const close = async (): Promise<void> => {
    const entries = [...localSessions.entries()];
    localSessions.clear();
    const owned = new Set(ownedSessions);
    ownedSessions.clear();
    seenMessageCounts.clear();
    await Promise.allSettled(
      entries
        .filter(([invId]) => owned.has(invId))
        .map(([, sessId]) => client.deleteSession(sessId)),
    );
  };

  return Object.assign(turnFn, {
    decide,
    client,
    bridge,
    model: options.modelId ?? 'chunky',
    forkSession,
    getSessionId,
    close,
  });
}
