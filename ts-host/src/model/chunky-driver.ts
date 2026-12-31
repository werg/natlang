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
  readonly chunkyNative: true;
  readonly client: ChunkySessionClient;
  readonly bridge?: ChunkyMegachunkBridge;
  readonly model: string;
  /** O(1) prefix-shared fork of a parent invocation's Chunky session for a child invocation. */
  forkSession: (parentCallId: string, childCallId: string, opts?: ChunkyForkSessionOptions) => Promise<string>;
  /** Look up the tracked Chunky session ID for an invocation, if any. */
  getSessionId: (invocationId: string) => string | undefined;
  /** Prune per-invocation watermarks and state when an invocation ends. */
  endInvocation: (invocationId: string) => void;
  /** Delete all driver-owned Chunky sessions cleanly. */
  close: () => Promise<void>;
};

type RawMsg = {
  role?: unknown;
  content?: unknown;
  name?: unknown;
  tool_call_id?: unknown;
  tool_calls?: readonly unknown[];
  reasoning_content?: unknown;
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
  const defs: string[] = [];
  for (const t of tools) {
    if (!t || typeof t !== 'object') continue;
    const obj = t as Record<string, unknown>;
    const fn = (obj.function && typeof obj.function === 'object' ? obj.function : obj) as Record<string, unknown>;
    const name = typeof fn.name === 'string' ? fn.name.trim() : '';
    if (!name) continue;
    const desc = typeof fn.description === 'string' && fn.description.trim()
      ? fn.description.trim()
      : '';
    const params = fn.parameters ?? fn.inputSchema ?? fn.schema;
    const lines = [`- ${name}${desc ? `: ${desc}` : ''}`];
    if (params !== undefined && params !== null) {
      try {
        lines.push(`  parameters: ${JSON.stringify(params)}`);
      } catch {
        /* ignore unserializable schema */
      }
    }
    defs.push(lines.join('\n'));
  }
  return defs.length > 0 ? `\n\nAvailable tools:\n${defs.join('\n')}` : '';
}

function buildSystemPrompt(messages: readonly RawMsg[], tools: readonly unknown[]): string | undefined {
  const sysParts = messages
    .filter(m => String(m?.role ?? '').toLowerCase() === 'system')
    .map(m => renderMessageContent(m.content))
    .filter(Boolean);
  const toolHint = formatToolsAddendum(tools);
  const combined = `${sysParts.join('\n\n')}${toolHint}`.trim();
  return combined || undefined;
}

function buildToolCallNameMap(messages: readonly RawMsg[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of messages) {
    if (String(m?.role ?? '').toLowerCase() !== 'assistant') continue;
    const rawCalls = m?.tool_calls;
    if (!Array.isArray(rawCalls)) continue;
    for (const tc of rawCalls) {
      if (!tc || typeof tc !== 'object') continue;
      const obj = tc as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      const fn = (obj.function && typeof obj.function === 'object' ? obj.function : obj) as Record<string, unknown>;
      const name = typeof fn.name === 'string' ? fn.name.trim() : '';
      if (id && name) map.set(id, name);
    }
  }
  return map;
}

function resolveToolName(msg: RawMsg, toolCallNames: ReadonlyMap<string, string>): string {
  if (typeof msg?.name === 'string' && msg.name.trim()) return msg.name.trim();
  if (typeof msg?.tool_call_id === 'string' && msg.tool_call_id.trim()) {
    const mapped = toolCallNames.get(msg.tool_call_id.trim());
    if (mapped) return mapped;
  }
  return 'tool';
}

function fingerprintMessage(m: RawMsg): string {
  const role = String(m?.role ?? '').toLowerCase();
  const content = renderMessageContent(m?.content);
  const name = typeof m?.name === 'string' ? m.name.trim() : '';
  const tcId = typeof m?.tool_call_id === 'string' ? m.tool_call_id.trim() : '';
  let tcSig = '';
  if (Array.isArray(m?.tool_calls) && m.tool_calls.length > 0) {
    try {
      tcSig = JSON.stringify(m.tool_calls);
    } catch {
      tcSig = String(m.tool_calls.length);
    }
  }
  return `${role}|${name}|${tcId}|${content}|${tcSig}`;
}

function assistantOutputSignature(text: string | undefined, rawCalls: readonly unknown[] | undefined): string {
  const cleanText = (text ?? '').trim();
  let callSig = '';
  if (Array.isArray(rawCalls) && rawCalls.length > 0) {
    try {
      callSig = JSON.stringify(
        rawCalls.map(item => {
          const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const fn = (obj.function && typeof obj.function === 'object' ? obj.function : obj) as Record<string, unknown>;
          return { name: String(fn.name ?? ''), arguments: String(fn.arguments ?? '') };
        }),
      );
    } catch {
      callSig = String(rawCalls.length);
    }
  }
  return `${cleanText}|${callSig}`;
}

function enrichMessagesForChunky(
  messages: readonly RawMsg[],
  toolCallNames: ReadonlyMap<string, string>,
  opts: { tools?: readonly unknown[]; includeSystem?: boolean } = {},
): Record<string, unknown>[] {
  const includeSystem = opts.includeSystem !== false;
  const toolHint = includeSystem && opts.tools ? formatToolsAddendum(opts.tools) : '';
  const out: Record<string, unknown>[] = [];
  let attachedToolHint = false;
  for (const m of messages) {
    const role = String(m?.role ?? 'user').toLowerCase();
    if (role === 'system' && !includeSystem) continue;
    const cloned: Record<string, unknown> = { ...(m as Record<string, unknown>), role };
    if (role === 'system' && toolHint && !attachedToolHint) {
      const base = renderMessageContent(m.content);
      cloned.content = `${base}${toolHint}`.trim();
      attachedToolHint = true;
    } else if (role === 'tool') {
      cloned.name = resolveToolName(m, toolCallNames);
    }
    out.push(cloned);
  }
  if (includeSystem && toolHint && !attachedToolHint) {
    out.unshift({ role: 'system', content: toolHint.trim() });
  }
  return out;
}

function formatMessageDeltaForText(
  messages: readonly RawMsg[],
  toolCallNames: ReadonlyMap<string, string>,
): string {
  return messages
    .map(m => {
      const role = String(m?.role ?? '').toLowerCase();
      const body = renderMessageContent(m.content).trim();
      if (!body) return '';
      if (role === 'tool') {
        const name = resolveToolName(m, toolCallNames);
        return `[tool:${name}] ${body}`;
      }
      return body;
    })
    .filter(Boolean)
    .join('\n\n');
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
  bridge?.setNativeDriverAttached?.(true);
  const localSessions = new Map<string, string>();
  const ownedSessions = new Set<string>();
  const seenMessageFingerprints = new Map<string, string[]>();
  const systemPromptSent = new Set<string>();
  const inFlightInvocations = new Map<string, number>();
  const concurrentBranchInvocations = new Set<string>();
  const dirtyAfterBranch = new Set<string>();
  const lastEmittedAssistant = new Map<string, string>();

  const endInvocation = (invocationId: string): void => {
    seenMessageFingerprints.delete(invocationId);
    systemPromptSent.delete(invocationId);
    localSessions.delete(invocationId);
    ownedSessions.delete(invocationId);
    inFlightInvocations.delete(invocationId);
    concurrentBranchInvocations.delete(invocationId);
    dirtyAfterBranch.delete(invocationId);
    lastEmittedAssistant.delete(invocationId);
  };

  const unsubscribeBridgeEnd = bridge?.addInvocationEndListener?.(endInvocation);

  const getSessionId = (invocationId: string): string | undefined =>
    bridge?.getSessionId(invocationId) ?? localSessions.get(invocationId);

  const ensureSession = async (
    invocationId: string,
    systemPrompt: string | undefined,
    signal?: AbortSignal,
  ): Promise<{ sessionId: string; createdWithSystemPrompt: boolean; needsConversationReset: boolean }> => {
    const existing = getSessionId(invocationId);
    if (existing) {
      const needsReset = Boolean(bridge?.consumeConversationReset?.(invocationId));
      return {
        sessionId: existing,
        createdWithSystemPrompt: !needsReset && (systemPromptSent.has(invocationId) || Boolean(bridge?.hasSystemPrompt?.(invocationId))),
        needsConversationReset: needsReset,
      };
    }

    // Separate KB inheritance from KV inheritance on child calls: if this invocation has a
    // parent with an active Chunky session, fork parent's scoped KB with `inheritKv: false`
    // and reset conversation state on Turn 1 so the child starts a clean conversation!
    const parentCallId = bridge?.getParentCallId?.(invocationId);
    const parentSessionId = parentCallId ? getSessionId(parentCallId) : undefined;
    if (bridge && parentCallId && parentSessionId && bridge.shouldForkChildSessions()) {
      const meta = bridge.getInvocationMeta?.(invocationId);
      const sid = await bridge.forkChildSession(parentCallId, invocationId, {
        taskId: meta?.taskId ?? invocationId,
        ...(meta?.family ?? options.family ? { family: meta?.family ?? options.family } : {}),
        inheritKv: false,
      });
      const needsReset = bridge.consumeConversationReset(invocationId);
      return {
        sessionId: sid,
        createdWithSystemPrompt: false,
        needsConversationReset: needsReset,
      };
    }

    const meta = bridge?.getInvocationMeta?.(invocationId);
    const effFamily = meta?.family ?? options.family;
    const createOpts = {
      ...(systemPrompt ? { systemPrompt } : {}),
      ...(options.kbId ? { kbId: options.kbId } : {}),
      ...(effFamily ? { family: effFamily } : {}),
      taskId: meta?.taskId ?? invocationId,
    };
    if (bridge) {
      const sid = await bridge.ensureSession(invocationId, createOpts);
      const hasSys = Boolean(bridge.hasSystemPrompt?.(invocationId));
      if (hasSys) systemPromptSent.add(invocationId);
      return { sessionId: sid, createdWithSystemPrompt: hasSys, needsConversationReset: false };
    }
    const created = await client.createSession(createOpts, signal);
    localSessions.set(invocationId, created.session_id);
    ownedSessions.add(invocationId);
    const hasSys = Boolean(systemPrompt);
    if (hasSys) systemPromptSent.add(invocationId);
    return { sessionId: created.session_id, createdWithSystemPrompt: hasSys, needsConversationReset: false };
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
    const { sessionId: parentSessionId } = await ensureSession(parentCallId, undefined);
    const forked = await client.forkSession(parentSessionId, {
      ...opts,
      ...(opts?.family === undefined && options.family ? { family: options.family } : {}),
    });
    localSessions.set(childCallId, forked.session_id);
    ownedSessions.add(childCallId);
    return forked.session_id;
  };

  const buildBaseGenerateReq = (
    request: ModelTurnRequest,
    invocationId: string,
    includeTensors: boolean,
  ): ChunkyGenerateRequest => ({
    ...(request.max_tokens !== null && request.max_tokens !== undefined ? { maxTokens: request.max_tokens } : {}),
    ...(request.max_tokens === null && options.defaultMaxChunks !== undefined
      ? { maxChunks: options.defaultMaxChunks }
      : {}),
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(request.top_p !== undefined ? { topP: request.top_p } : {}),
    ...(options.jacobi !== undefined ? { jacobi: options.jacobi } : {}),
    ...(options.jacobiLockProb !== undefined ? { jacobiLockProb: options.jacobiLockProb } : {}),
    ...(options.selfCorrect !== undefined ? { selfCorrect: options.selfCorrect } : {}),
    ...(includeTensors ? { returnTensors: true, compressToMegachunk: true } : {}),
    taskId: invocationId,
  });

  const buildModelTurn = (sessionId: string, response: ChunkyGenerateResponse): ModelTurn => {
    const calls = parseToolCalls(response.tool_calls);
    return {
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
  };

  /**
   * Execute an isolated one-shot turn on a temporary forked/fresh session (always deleted in
   * `finally`) so `decision_reasoning` samples and concurrent `branchSearch` candidates NEVER
   * mutate the shared stateful session or its message watermarks.
   */
  const runIsolatedTurn = async (
    invocationId: string,
    messages: readonly RawMsg[],
    toolCallNames: ReadonlyMap<string, string>,
    request: ModelTurnRequest,
    signal?: AbortSignal,
  ): Promise<ModelTurn> => {
    const baseSessionId = getSessionId(invocationId)
      ?? (bridge?.getParentCallId?.(invocationId) ? getSessionId(bridge.getParentCallId(invocationId)!) : undefined);
    const meta = bridge?.getInvocationMeta?.(invocationId);
    const effFamily = meta?.family ?? options.family;
    let tempSessionId: string;
    let forked = false;
    if (baseSessionId) {
      const forkedRes = await client.forkSession(
        baseSessionId,
        {
          taskId: meta?.taskId ?? invocationId,
          ...(effFamily ? { family: effFamily } : {}),
          inheritKv: false,
        },
        signal,
      );
      tempSessionId = forkedRes.session_id;
      forked = true;
    } else {
      const created = await client.createSession(
        {
          ...(options.kbId ? { kbId: options.kbId } : {}),
          ...(effFamily ? { family: effFamily } : {}),
          taskId: meta?.taskId ?? invocationId,
        },
        signal,
      );
      tempSessionId = created.session_id;
    }
    try {
      const fullMessages = enrichMessagesForChunky(messages, toolCallNames, {
        tools: request.tools,
        includeSystem: true,
      });
      const genReq: ChunkyGenerateRequest = {
        ...buildBaseGenerateReq(request, invocationId, false),
        ...(forked ? { resetConversation: true } : {}),
        ...(fullMessages.length > 0 ? { messages: fullMessages } : {}),
      };
      const response = await client.generate(tempSessionId, genReq, signal);
      return buildModelTurn(tempSessionId, response);
    } finally {
      await client.deleteSession(tempSessionId).catch(() => undefined);
    }
  };

  const turnFn = async (
    request: ModelTurnRequest,
    signal?: AbortSignal,
    _turnOptions?: ModelTurnOptions,
  ): Promise<ModelTurn> => {
    const invocationId = request.invocation_id ?? `chunky_turn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const messages = (Array.isArray(request.messages) ? request.messages : []) as RawMsg[];
    const toolCallNames = buildToolCallNameMap(messages);

    // 1. Always isolate `decision_reasoning` rollouts and concurrent `branchSearch` candidates
    // onto temporary forked/stateless sessions so parallel samples never corrupt shared state.
    if (request.decision_reasoning) {
      return runIsolatedTurn(invocationId, messages, toolCallNames, request, signal);
    }
    const activeCount = inFlightInvocations.get(invocationId) ?? 0;
    if (activeCount > 0) {
      concurrentBranchInvocations.add(invocationId);
      return runIsolatedTurn(invocationId, messages, toolCallNames, request, signal);
    }

    inFlightInvocations.set(invocationId, activeCount + 1);
    try {
      const prevPrints = seenMessageFingerprints.get(invocationId) ?? [];
      const curPrints = messages.map(fingerprintMessage);
      const isFirstTurn = prevPrints.length === 0;

      // Check whether the previous turn had concurrent branchSearch candidates and a different
      // branch was chosen as the winner; if so, resync the shared session cleanly via reset.
      let forceConversationReset = false;
      if (!isFirstTurn && dirtyAfterBranch.delete(invocationId)) {
        const prevSig = lastEmittedAssistant.get(invocationId);
        const newAssistants = messages
          .slice(prevPrints.length)
          .filter(m => String(m?.role ?? '').toLowerCase() === 'assistant');
        const chosenAsst = newAssistants[0];
        if (prevSig !== undefined && chosenAsst) {
          const chosenSig = assistantOutputSignature(
            renderMessageContent(chosenAsst.content),
            chosenAsst.tool_calls,
          );
          if (chosenSig !== prevSig) {
            forceConversationReset = true;
          }
        }
      }

      // Multi-role Turn 1 opening (e.g. NatLang `[system, user, synthetic assistant scope_0, tool scope_0]`):
      // pack via structured `messages` on `generate` (with `add_bos=True`) instead of flattening into user_text.
      const hasMultiRoleOpening = isFirstTurn && messages.some(m => {
        const r = String(m?.role ?? '').toLowerCase();
        return r === 'assistant' || r === 'tool';
      });

      const systemPrompt = !systemPromptSent.has(invocationId)
        ? buildSystemPrompt(messages, request.tools)
        : undefined;

      // When sending structured multi-role opening messages, defer systemPrompt into `messages`
      // so `engine.generate_session` packs `[system, user, assistant(scope_0), tool(scope_0)]` together.
      const { sessionId, createdWithSystemPrompt, needsConversationReset } = await ensureSession(
        invocationId,
        hasMultiRoleOpening ? undefined : systemPrompt,
        signal,
      );
      const resetConversation = forceConversationReset || needsConversationReset;
      const needsInlineSystemPrompt = Boolean(systemPrompt)
        && !createdWithSystemPrompt
        && !systemPromptSent.has(invocationId)
        && !resetConversation;

      const genReq: ChunkyGenerateRequest = buildBaseGenerateReq(
        request,
        invocationId,
        Boolean(options.returnTensors),
      );

      if (resetConversation || (hasMultiRoleOpening && !createdWithSystemPrompt)) {
        if (resetConversation) genReq.resetConversation = true;
        const fullMessages = enrichMessagesForChunky(messages, toolCallNames, {
          tools: request.tools,
          includeSystem: true,
        });
        if (fullMessages.length > 0) {
          genReq.messages = fullMessages;
        }
      } else if (hasMultiRoleOpening && createdWithSystemPrompt) {
        const nonSysMessages = enrichMessagesForChunky(messages, toolCallNames, {
          includeSystem: false,
        });
        if (nonSysMessages.length > 0) {
          genReq.messages = nonSysMessages;
        }
      } else {
        // Compute delta messages safely, handling exact retries, normal appends, AND
        // history compaction / prefix divergence (`compact_history` shrink or rewrite).
        let commonPrefix = 0;
        while (
          commonPrefix < prevPrints.length
          && commonPrefix < curPrints.length
          && prevPrints[commonPrefix] === curPrints[commonPrefix]
        ) {
          commonPrefix += 1;
        }

        let deltaMessages: RawMsg[] = [];
        let rewoundFullHistory = false;
        if (isFirstTurn) {
          deltaMessages = messages.filter(m => String(m?.role ?? '').toLowerCase() !== 'system');
        } else if (commonPrefix === prevPrints.length) {
          // Exact retry (`curPrints.length === prevPrints.length`) -> `deltaMessages = []`!
          // Normal append (`curPrints.length > prevPrints.length`) -> new suffix!
          deltaMessages = curPrints.length > prevPrints.length ? messages.slice(prevPrints.length) : [];
        } else {
          // Message list shrunk or prefix diverged (e.g. `compact_history` replaced older turns).
          const prevSet = new Set(prevPrints);
          // Case A: trailing unseen tool response(s) following an assistant turn (in-turn tool reply after compaction).
          let toolStart = messages.length;
          while (
            toolStart > 0
            && String(messages[toolStart - 1]?.role ?? '').toLowerCase() === 'tool'
            && !prevSet.has(curPrints[toolStart - 1]!)
          ) {
            toolStart -= 1;
          }
          if (
            toolStart < messages.length
            && toolStart > 0
            && String(messages[toolStart - 1]?.role ?? '').toLowerCase() === 'assistant'
          ) {
            deltaMessages = messages.slice(toolStart);
          } else {
            // Case B: advance all trailing messages after the rightmost previously-seen message.
            let lastSeenIdx = commonPrefix - 1;
            for (let i = messages.length - 1; i >= commonPrefix; i -= 1) {
              if (prevSet.has(curPrints[i]!)) {
                lastSeenIdx = i;
                break;
              }
            }
            deltaMessages = messages.slice(lastSeenIdx + 1).filter(
              m => String(m?.role ?? '').toLowerCase() !== 'system',
            );
            if (deltaMessages.length === 0) {
              // Full rewind where all remaining messages existed earlier -> cleanly resync session.
              rewoundFullHistory = true;
            }
          }
        }

        if (rewoundFullHistory) {
          genReq.resetConversation = true;
          const fullMessages = enrichMessagesForChunky(messages, toolCallNames, {
            tools: request.tools,
            includeSystem: true,
          });
          if (fullMessages.length > 0) genReq.messages = fullMessages;
        } else {
          const nonAssistantDelta = deltaMessages.filter(m => {
            const role = String(m?.role ?? '').toLowerCase();
            return role !== 'assistant' && role !== 'system';
          });
          const hasMixedRoles = nonAssistantDelta.some(m => String(m?.role ?? '').toLowerCase() === 'tool')
            && nonAssistantDelta.some(m => String(m?.role ?? '').toLowerCase() !== 'tool');
          const onlyToolDelta = nonAssistantDelta.length > 0
            && nonAssistantDelta.every(m => String(m?.role ?? '').toLowerCase() === 'tool');

          if (onlyToolDelta && !needsInlineSystemPrompt) {
            const toolItems = nonAssistantDelta.map(m => ({
              toolName: resolveToolName(m, toolCallNames),
              content: renderMessageContent(m.content),
            }));
            if (toolItems.length === 1) {
              genReq.toolResponse = toolItems[0]!.content;
              genReq.toolName = toolItems[0]!.toolName;
            } else {
              genReq.toolResponses = toolItems;
            }
          } else if (hasMixedRoles && !needsInlineSystemPrompt) {
            genReq.messages = enrichMessagesForChunky(deltaMessages, toolCallNames, {
              includeSystem: false,
            });
          } else {
            const bodyText = nonAssistantDelta.length > 0
              ? formatMessageDeltaForText(nonAssistantDelta, toolCallNames)
              : '';
            const combinedUserText = needsInlineSystemPrompt
              ? (bodyText ? `${systemPrompt}\n\n${bodyText}` : systemPrompt!)
              : bodyText;
            if (combinedUserText) {
              genReq.userText = combinedUserText;
            } else {
              const lastObs = nonAssistantDelta.at(-1);
              if (lastObs && String(lastObs.role ?? '').toLowerCase() === 'tool') {
                genReq.toolResponse = renderMessageContent(lastObs.content);
                genReq.toolName = resolveToolName(lastObs, toolCallNames);
              }
            }
          }
        }
      }

      const response: ChunkyGenerateResponse = await client.generate(sessionId, genReq, signal);
      if (needsInlineSystemPrompt || createdWithSystemPrompt || resetConversation || hasMultiRoleOpening) {
        systemPromptSent.add(invocationId);
      }
      // Track exact current message fingerprints (never `Math.max(prev, len)`) so post-compaction
      // turns advance cleanly from the compacted length while exact retries still skip re-prefill.
      seenMessageFingerprints.set(invocationId, curPrints);
      lastEmittedAssistant.set(invocationId, assistantOutputSignature(response.text, response.tool_calls));
      if (concurrentBranchInvocations.delete(invocationId)) {
        dirtyAfterBranch.add(invocationId);
      }

      if (response.encoded_megachunk && bridge && request.invocation_id) {
        bridge.registerChildEncodedMegachunk(request.invocation_id, response.encoded_megachunk);
      }

      return buildModelTurn(sessionId, response);
    } finally {
      const rem = (inFlightInvocations.get(invocationId) ?? 1) - 1;
      if (rem <= 0) inFlightInvocations.delete(invocationId);
      else inFlightInvocations.set(invocationId, rem);
    }
  };

  const decide = async (request: DecisionRequest, signal?: AbortSignal): Promise<DecisionScores> => {
    const invocationId = request.invocation_id;
    const existingSession = invocationId ? getSessionId(invocationId) : undefined;
    const reqMsgs = (Array.isArray(request.messages) ? request.messages : []) as RawMsg[];
    const toolCallNames = buildToolCallNameMap(reqMsgs);
    const enrichedMessages = enrichMessagesForChunky(reqMsgs, toolCallNames, { includeSystem: true });
    // Always pass stateless enriched `messages` alongside optional `sessionId` (for KB scope)
    // so concurrent `decide()` / `decision_reasoning` samples never mutate or collide on the
    // shared stateful conversation state.
    const scoreReq = {
      options: request.options,
      messages: enrichedMessages,
      ...(existingSession ? { sessionId: existingSession } : {}),
      ...(request.reasoning !== undefined ? { reasoning: request.reasoning } : {}),
      ...(request.open_reply !== undefined ? { openReply: request.open_reply } : {}),
      ...(options.kbId ? { kbId: options.kbId } : {}),
      ...(options.family ? { family: options.family } : {}),
      ...(invocationId ? { taskId: invocationId } : {}),
    };
    const res = await client.scoreOptions(scoreReq, signal);
    if (request.open_reply === true && res.open_reply === false) {
      throw new Error('decision-open-unsupported: the Chunky server scored the replies of a field-by-field decision as closed (open_reply not served)');
    }
    if (typeof request.reasoning === 'string' && res.reasoning === false) {
      throw new Error('decision-reasoning-unsupported: the Chunky server scored the replies without the reasoning before them (reasoning not served)');
    }
    return {
      log_probs: res.log_probs,
      ...(res.tokens ? { tokens: res.tokens } : {}),
      ...(res.prompt_tokens !== undefined ? { prompt_tokens: res.prompt_tokens } : {}),
      ...(res.open_reply !== undefined ? { open_reply: res.open_reply } : {}),
      ...(res.reasoning !== undefined ? { reasoning: res.reasoning } : {}),
      work: { requests: 1, completion_tokens: 0 },
    };
  };

  const close = async (): Promise<void> => {
    unsubscribeBridgeEnd?.();
    const entries = [...localSessions.entries()];
    localSessions.clear();
    const owned = new Set(ownedSessions);
    ownedSessions.clear();
    seenMessageFingerprints.clear();
    systemPromptSent.clear();
    inFlightInvocations.clear();
    concurrentBranchInvocations.clear();
    dirtyAfterBranch.clear();
    lastEmittedAssistant.clear();
    await Promise.allSettled(
      entries
        .filter(([invId]) => owned.has(invId))
        .map(([, sessId]) => client.deleteSession(sessId)),
    );
  };

  return Object.assign(turnFn, {
    chunkyNative: true as const,
    decide,
    client,
    bridge,
    model: options.modelId ?? 'chunky',
    forkSession,
    getSessionId,
    endInvocation,
    close,
  });
}
