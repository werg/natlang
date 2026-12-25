/**
 * First-class context-management runtime helpers available to all NatLang programs (host code and `eval`):
 *
 * - `askBatch(prompts, options)`: bounded-concurrency parallel fan-out over a typed `.nl` sub-query function,
 *   preserving input order, live `Neuralese<string>` references, error propagation, and optional telemetry.
 * - `compressOutput(input, query, options)`: query-conditioned output compaction that runs the native learned
 *   `compact-value` Neuralese operator whenever a Neuralese-capable runtime/driver is attached (with hierarchical
 *   chunked native compaction if the input exceeds the model's context window—never naive middle-slicing), and
 *   falls back to a lossless chunked `.nl` map-reduce pipeline for oversized inputs (>24 KB) on text-only runtimes
 *   or when `mode: 'nl'` is explicitly selected.
 */
import { SCOPE_VALUE_CHARS, shownCharsFor } from '../native/cutoff.js';
import { VIEW_PROMPT } from '../builtin/index.js';
import { graphNode, traceFor } from '../native/graph.js';
import { hexDigest } from '../native/hash.js';
import {
  displayLengthWithSentinels,
  encodeMessages,
  isNeuraleseRef,
  neuraleseRef,
  neuraleseRefSentinel,
  NeuraleseUnsupportedError,
  supportsNeuralese,
  type NeuraleseRef,
  type NeuraleseRuntimeOptions,
} from '../native/neuralese.js';
import type { NeuralesePort } from '../native/neuralese-store.js';
import {
  callContext,
  nextOperatorIndex,
  OPERATOR_SPAN_CAPS,
  operatorInputChars,
  valueInstructions,
  viewSiteMessages,
  type NativeCapture,
} from '../native/operator-frames.js';
import { activeSystemPrompts, scopedBank, softenMessages } from '../native/system-prompts.js';
import { NeuraleseReadoutCapabilityError, readNeuraleseForCurrentTask } from '../neuralese/combinators.js';
import type { ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import { defineNatlang, invokeAt, type NatlangCallable } from './callable.js';
import { currentFrame, runInFrame, type Frame } from './context.js';
import { resolveFrame, type NatlangRuntimeOptions } from './runtime.js';

/** Output representation accepted by `askBatch` and `compressOutput` (`'text'` and `'crisp'` both select plain text). */
export type ContextHelperRepresentation = 'auto' | 'text' | 'crisp' | 'neuralese';

/** Compaction strategy for `compressOutput`. */
export type CompressOutputMode = 'auto' | 'native' | 'nl';

/** Handle-shaped object accepted directly by `compressOutput` (e.g. windowed/offloaded tool output records). */
export type CompressOutputHandleObject = {
  handleId?: string;
  text?: string;
  content?: string;
};

/** Telemetry event delivered to `AskBatchOptions.onCall`. */
export type AskBatchCallTelemetry = {
  count: number;
  concurrency: number;
  representation: 'crisp' | 'neuralese';
  neuralese: boolean;
  ok: boolean;
  error?: string;
};

export type AskBatchOptions = {
  /** Maximum concurrent child calls (positive integer; default 4). */
  concurrency?: number;
  /** Optional shared instruction applied to every prompt in the batch (plain text or `Neuralese<string>`). */
  instruction?: unknown;
  /** Output representation: `'auto'` (default: Neuralese on native runtimes, text otherwise), `'text'`/`'crisp'`, or `'neuralese'`. */
  representation?: ContextHelperRepresentation;
  /** Optional telemetry hook invoked once the batch settles (or rejects). */
  onCall?: (event: AskBatchCallTelemetry) => void;
};

/** Telemetry event delivered to `CompressOutputOptions.onCall`. */
export type CompressOutputCallTelemetry = {
  chars: number;
  chunks: number;
  mode: 'native-compact-value' | 'nl' | 'nl-map-reduce';
  representation: 'crisp' | 'neuralese';
  neuralese: boolean;
  query: string;
  ok: boolean;
  error?: string;
};

export type CompressOutputOptions = {
  /**
   * Compaction engine mode:
   * - `'auto'` (default): run native learned `compact-value` compaction when the active runtime supports Neuralese
   *   compaction; otherwise fall back to `.nl` query-focused compression (chunked map-reduce for oversized inputs).
   * - `'native'`: require native learned `compact-value` compaction (throws `NeuraleseUnsupportedError` if unavailable).
   * - `'nl'`: explicitly opt out of native `compact-value` and use `.nl` query-focused compression.
   */
  mode?: CompressOutputMode;
  /**
   * Output representation:
   * - `'auto'` (default): returns a live `NeuraleseRef` on native runtimes, or plain text otherwise.
   * - `'text'` | `'crisp'`: returns plain text (unpacks the compacted `NeuraleseRef` when native compaction runs).
   * - `'neuralese'`: returns a `NeuraleseRef` (throws `NeuraleseUnsupportedError` if the runtime lacks Neuralese).
   */
  representation?: ContextHelperRepresentation;
  /** Optional source/tool name framed into the `compact-value` operator prompt (default `'output'`). */
  tool?: string;
  /** Optional resolver mapping an offloaded output handle ID to its full raw text (or a live `NeuraleseRef`). */
  resolveHandle?: (handle: string) => string | NeuraleseRef | undefined | Promise<string | NeuraleseRef | undefined>;
  /** Maximum characters per chunk for `.nl` map-reduce fallback (default 24_000). */
  chunkChars?: number;
  /** Maximum concurrent chunk compressions during map-reduce (default 4). */
  concurrency?: number;
  /** Optional telemetry hook invoked once compaction settles (or rejects). */
  onCall?: (event: CompressOutputCallTelemetry) => void;
};

export const DEFAULT_CONTEXT_HELPER_CONCURRENCY = 4;
export const DEFAULT_COMPRESS_CHUNK_CHARS = 24_000;
const MAX_TREE_REDUCE_DEPTH = 4;
const NATIVE_STATE_FANIN_GROUP = 8;

export const BATCH_QUERY_NL_SOURCE = `---
description: Answer one focused sub-query concisely inside an isolated child context window or native Neuralese state.
generic:
  R: string | Neuralese<string>
args:
  prompt: string | Neuralese<string>
  instruction: string | Neuralese<string>
returns: R
---
Follow \`instruction\` (when non-empty) and answer \`prompt\` concisely, accurately, and directly using only the provided facts. Do not pad or repeat the input.
`;

export const COMPRESS_OUTPUT_NL_SOURCE = `---
description: Compress a large tool output or file into a compact query-conditioned summary or native Neuralese state.
generic:
  R: string | Neuralese<string>
args:
  content: string | Neuralese<string>
  query: string | Neuralese<string>
returns: R
---
Read \`content\` and compress everything relevant to \`query\` into a dense, faithful representation—preserving exact symbols, paths, error lines, numbers, and edge cases while omitting noise.
`;

export const REDUCE_COMPRESSED_CHUNKS_NL_SOURCE = `---
description: Merge query-conditioned summaries from sequential chunks of a large output into one unified, faithful representation.
generic:
  R: string | Neuralese<string>
args:
  chunks: (string | Neuralese<string>)[]
  query: string | Neuralese<string>
returns: R
---
Merge all entries in \`chunks\` (which cover sequential parts of one larger output) into a single dense, deduplicated representation answering \`query\`. Preserve exact symbols, paths, error lines, numbers, and edge cases from every chunk while removing redundancy.
`;

let sharedBatchQueryFn: NatlangCallable | undefined;
let sharedCompressOutputFn: NatlangCallable | undefined;
let sharedReduceChunksFn: NatlangCallable | undefined;

function getBatchQueryFn(): NatlangCallable {
  return (sharedBatchQueryFn ??= defineNatlang(BATCH_QUERY_NL_SOURCE, { name: 'natlangAskBatchItem' }));
}

function getCompressOutputFn(): NatlangCallable {
  return (sharedCompressOutputFn ??= defineNatlang(COMPRESS_OUTPUT_NL_SOURCE, { name: 'natlangCompressOutput' }));
}

function getReduceChunksFn(): NatlangCallable {
  return (sharedReduceChunksFn ??= defineNatlang(REDUCE_COMPRESSED_CHUNKS_NL_SOURCE, { name: 'natlangReduceCompressedChunks' }));
}

/** Synthesize a `NativeCapture` adapter backed by `port.write` when a native runtime supplies `port` without `capture`. */
export function createPortCaptureAdapter(port: NeuralesePort): NativeCapture {
  return async (call, options) => {
    const spanText = call.select ?? call.write ?? call.text ?? '';
    return port.write(spanText, {
      type: options?.type ?? 'Neuralese<string>',
      context: {
        messages: call.messages,
        tools: call.tools,
        ...(call.prompt ? { prompt: call.prompt } : {}),
        ...(call.promptSegments ? { promptSegments: call.promptSegments } : {}),
        ...(call.reply ? { reply: call.reply } : {}),
        ...(call.text !== undefined ? { text: call.text } : {}),
        ...(call.reasoning !== undefined ? { reasoning: call.reasoning } : {}),
        ...(call.chat_template_kwargs ? { chat_template_kwargs: call.chat_template_kwargs } : {}),
      },
      producer: { kind: 'capture' },
    });
  };
}

/** Ensure a Neuralese-capable runtime with a `port` also exposes `capture` for learned compaction operators. */
export function ensureNativeCompactionCapture(
  neuralese: NatlangRuntimeOptions['neuralese'],
  driver: unknown,
): NatlangRuntimeOptions['neuralese'] {
  if (!neuralese || neuralese.capture || !neuralese.port || !supportsNeuralese(driver)) {
    return neuralese;
  }
  return {
    ...neuralese,
    capture: createPortCaptureAdapter(neuralese.port),
  };
}

function normalizeRepresentation(raw: ContextHelperRepresentation | undefined): 'auto' | 'crisp' | 'neuralese' {
  if (raw === undefined || raw === 'auto') return 'auto';
  if (raw === 'text' || raw === 'crisp') return 'crisp';
  if (raw === 'neuralese') return 'neuralese';
  throw new TypeError(`representation must be "auto", "text", "crisp", or "neuralese" (received ${JSON.stringify(raw)})`);
}

function normalizeConcurrency(raw: number | undefined, helperName: string): number {
  if (raw === undefined) return DEFAULT_CONTEXT_HELPER_CONCURRENCY;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) {
    throw new RangeError(`${helperName} concurrency must be a positive integer (received ${JSON.stringify(raw)})`);
  }
  return Math.max(1, Math.floor(raw));
}

function normalizeChunkChars(raw: number | undefined): number {
  if (raw === undefined) return DEFAULT_COMPRESS_CHUNK_CHARS;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 256) {
    throw new RangeError(`compressOutput chunkChars must be a finite number >= 256 (received ${JSON.stringify(raw)})`);
  }
  return Math.floor(raw);
}

function normalizeMode(raw: CompressOutputMode | undefined): CompressOutputMode {
  if (raw === undefined || raw === 'auto' || raw === 'native' || raw === 'nl') return raw ?? 'auto';
  throw new TypeError(`compressOutput mode must be "auto", "native", or "nl" (received ${JSON.stringify(raw)})`);
}

function activeDriver(frame: Frame): {
  modelConfig: ReturnType<Frame['task']['model']>;
  driver: ReturnType<Frame['task']['model']> extends { driver: infer D } | undefined ? D | undefined : unknown;
  neuralese: NeuraleseRuntimeOptions | undefined;
} {
  const modelConfig = frame.task.model(frame.model);
  const driver = modelConfig?.driver;
  const neuralese = frame.task.runtime.options.neuralese;
  return { modelConfig, driver, neuralese };
}

/** True when the active frame's runtime/driver carries Neuralese values. */
function runtimeSupportsNeuralese(frame: Frame): boolean {
  const { driver, neuralese } = activeDriver(frame);
  const driverMeta = driver as { nativeState?: unknown; neuralese?: unknown } | undefined;
  return Boolean(supportsNeuralese(driver) || driverMeta?.nativeState || neuralese?.port || neuralese?.capture);
}

/** True when the active frame can run native learned `compact-value` compaction. */
export function supportsNativeCompaction(frame: Frame): boolean {
  const { driver, neuralese } = activeDriver(frame);
  return Boolean(supportsNeuralese(driver) && (neuralese?.capture || neuralese?.port || neuralese?.view));
}

/**
 * Split `text` into lossless line-boundary chunks each at most `maxChunkChars` characters long.
 * Joining the returned chunks reproduces the exact input—nothing is ever sliced out of the middle.
 */
export function splitTextIntoChunks(text: string, maxChunkChars: number): string[] {
  if (!text.length || text.length <= maxChunkChars) return text.length ? [text] : [];
  const chunks: string[] = [];
  let offset = 0;
  const total = text.length;
  while (offset < total) {
    const remaining = total - offset;
    if (remaining <= maxChunkChars) {
      chunks.push(text.slice(offset));
      break;
    }
    const windowEnd = offset + maxChunkChars;
    // Prefer breaking at the last newline in the second half of the window so lines stay intact.
    const minBreak = offset + Math.floor(maxChunkChars * 0.5);
    const lastNewline = text.lastIndexOf('\n', windowEnd - 1);
    const cut = lastNewline >= minBreak ? lastNewline + 1 : windowEnd;
    chunks.push(text.slice(offset, cut));
    offset = cut;
  }
  return chunks;
}

/** Bounded-concurrency parallel mapper preserving exact input order and stopping new starts after first error. */
async function mapBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!items.length) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;
  let failed = false;
  const workerCount = Math.min(concurrency, items.length);
  const worker = async (): Promise<void> => {
    while (!failed && cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = await fn(items[index]!, index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function invokeWithRepresentation(
  frame: Frame,
  fn: NatlangCallable,
  args: readonly unknown[],
  representation: 'auto' | 'crisp' | 'neuralese',
): Promise<{ value: unknown; useNeuralese: boolean; repr: { kind: 'crisp' } | { kind: 'neuralese' } }> {
  const supportsNative = runtimeSupportsNeuralese(frame);
  const useNeuralese = representation === 'neuralese' || (representation === 'auto' && supportsNative);
  const repr = useNeuralese ? ({ kind: 'neuralese' } as const) : ({ kind: 'crisp' } as const);
  try {
    const value = await runInFrame(frame, () => invokeAt(fn, args, repr));
    return { value, useNeuralese, repr };
  } catch (err) {
    if (representation === 'auto' && useNeuralese && err instanceof NeuraleseUnsupportedError) {
      const fallbackRepr = { kind: 'crisp' } as const;
      const value = await runInFrame(frame, () => invokeAt(fn, args, fallbackRepr));
      return { value, useNeuralese: false, repr: fallbackRepr };
    }
    throw err;
  }
}

export type ContextHelperRuntimeHooks = {
  resolveHandle?: CompressOutputOptions['resolveHandle'];
  onAskBatchCall?: AskBatchOptions['onCall'];
  onCompressOutputCall?: CompressOutputOptions['onCall'];
};

const runtimeContextHelperHooks = new WeakMap<object, ContextHelperRuntimeHooks>();

/** Attach runtime-scoped handle resolution and telemetry callbacks for intrinsic `askBatch` / `compressOutput`. */
export function registerContextHelperHooks(runtime: object, hooks: ContextHelperRuntimeHooks): void {
  runtimeContextHelperHooks.set(runtime, hooks);
}

function getRuntimeContextHelperHooks(frame: ReturnType<typeof currentFrame> | undefined): ContextHelperRuntimeHooks | undefined {
  const rt = frame?.task?.runtime;
  return rt ? runtimeContextHelperHooks.get(rt) : undefined;
}

/**
 * Bounded-concurrency parallel fan-out over a typed `.nl` sub-query function.
 * Preserves input order, live `Neuralese<string>` values, error propagation, and optional telemetry.
 */
export async function askBatch(
  prompts: readonly unknown[],
  options: AskBatchOptions = {},
): Promise<unknown[]> {
  if (!Array.isArray(prompts)) {
    throw new TypeError('askBatch(prompts, options?) requires an array of prompts.');
  }
  const mode = normalizeRepresentation(options.representation);
  const concurrency = normalizeConcurrency(options.concurrency, 'askBatch');
  const list = prompts.map((item) => (isNeuraleseRef(item) ? item : String(item ?? '')));
  const emitCall = (ev: Parameters<NonNullable<AskBatchOptions['onCall']>>[0], frame?: ReturnType<typeof currentFrame>) => {
    options.onCall?.(ev);
    if (!options.onCall) getRuntimeContextHelperHooks(frame)?.onAskBatchCall?.(ev);
  };
  if (!list.length) {
    emitCall({
      count: 0,
      concurrency,
      representation: mode === 'neuralese' ? 'neuralese' : 'crisp',
      neuralese: mode === 'neuralese',
      ok: true,
    }, currentFrame());
    return [];
  }
  const frame = resolveFrame();
  const instruction = isNeuraleseRef(options.instruction) ? options.instruction : String(options.instruction ?? '');
  const batchFn = getBatchQueryFn();
  let anyNeuralese = false;
  let lastReprKind: 'crisp' | 'neuralese' = mode === 'neuralese' || (mode === 'auto' && runtimeSupportsNeuralese(frame))
    ? 'neuralese'
    : 'crisp';

  try {
    const results = await mapBounded(list, concurrency, async (promptItem) => {
      const invoked = await invokeWithRepresentation(frame, batchFn, [promptItem, instruction], mode);
      if (invoked.useNeuralese) anyNeuralese = true;
      lastReprKind = invoked.repr.kind;
      return invoked.useNeuralese ? invoked.value : String(invoked.value ?? '');
    });
    emitCall({
      count: list.length,
      concurrency,
      representation: anyNeuralese ? 'neuralese' : lastReprKind,
      neuralese: anyNeuralese,
      ok: true,
    }, frame);
    return results;
  } catch (error) {
    emitCall({
      count: list.length,
      concurrency,
      representation: anyNeuralese ? 'neuralese' : lastReprKind,
      neuralese: anyNeuralese,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }, frame);
    throw error;
  }
}

/** Execute one native learned `compact-value` operator call and in-context capture. */
async function runSingleNativeCompactValue(
  frame: Frame,
  valueText: string,
  instructions: string,
): Promise<{ ref: NeuraleseRef; text?: string }> {
  const { modelConfig, driver, neuralese } = activeDriver(frame);
  if (!driver || !supportsNeuralese(driver) || !neuralese) {
    throw new NeuraleseUnsupportedError('native compact-value requires a Neuralese-capable model driver and runtime');
  }

  const capture: NativeCapture | undefined = neuralese.capture
    ?? (neuralese.port ? createPortCaptureAdapter(neuralese.port) : undefined);

  if (!capture) {
    if (!neuralese.view) {
      throw new NeuraleseUnsupportedError('native compact-value requires neuralese.capture, neuralese.port, or neuralese.view');
    }
    const viewed = await runInFrame(frame, () => neuralese.view!({ value: valueText, instructions }));
    if (!viewed) {
      throw new NeuraleseUnsupportedError('native view operator returned no Neuralese state');
    }
    traceFor(frame.parentCallId)?.emit('operator', {
      call_id: frame.parentCallId ?? null,
      operator: 'compact-value',
      representation: 'neuralese',
      block: viewed.$neuralese.id,
      chars: valueText.length,
    });
    return { ref: viewed };
  }

  const task = frame.task;
  const signal = frame.signal ?? task.signal;
  const callId = frame.parentCallId ?? task.id;
  const opIndex = nextOperatorIndex(callId);
  const invocationId = `${callId}#operator-${opIndex}`;

  const rawMessages = viewSiteMessages(valueText, instructions);
  const bank = scopedBank(activeSystemPrompts(neuralese.systemPrompts), 'compact-value');
  const softened = bank?.size ? softenMessages(rawMessages, bank) : rawMessages;
  const encoded = encodeMessages(softened, { toolCallPartArrays: true });

  const seed =
    task.runtime.options.seed?.mode === 'derived' && typeof task.runtime.options.seed.root === 'number'
      ? task.runtime.options.seed.root + opIndex
      : null;

  const request: ModelTurnRequest = {
    invocation_id: invocationId,
    messages: encoded.messages,
    tools: [],
    temperature: modelConfig?.temperature ?? 0,
    seed,
    thinking: false,
    max_tokens: OPERATOR_SPAN_CAPS['compact-value'],
    exact_ids: true,
  };
  if (frame.guidancePolicy) {
    request.guidance_policy = frame.guidancePolicy;
  }

  const modelBudget = frame.guidancePolicy ? undefined : task.modelBudget;
  const reservation = await modelBudget?.reserve(request.max_tokens ?? null, signal);
  if (modelBudget && !reservation) {
    throw new Error('operator model request or token budget exhausted');
  }
  if (reservation) request.max_tokens = reservation.limit;

  let response: ModelTurn;
  try {
    // model-call-kind: operator-call -- training/model-call-kinds.json
    response = await runInFrame(frame, () => driver(request, signal));
  } catch (error) {
    reservation?.finish();
    throw error;
  }
  reservation?.finish(response.completion_tokens);

  if (reservation?.limit != null && response.completion_tokens !== undefined && response.completion_tokens > reservation.limit) {
    throw new Error('operator model response exceeded its graph token reservation');
  }

  const trace = traceFor(frame.parentCallId);
  const turnNode = trace
    ? graphNode(trace, 'model_turn', {
        call_id: invocationId,
        turn: 1,
        ordinal: 1,
        actor: modelConfig?.id ?? 'model',
        temperature: request.temperature,
        prompt_tokens: response.prompt_tokens ?? null,
        completion_tokens: response.completion_tokens ?? null,
      })
    : undefined;

  const meta = await capture(
    {
      ...callContext(request, response),
      text: response.text ?? '',
      ...(response.reasoning ? { reasoning: response.reasoning } : {}),
    },
    { type: 'Neuralese<string>' },
  );

  const node = trace
    ? graphNode(
        trace,
        'block_write',
        {
          call_id: frame.parentCallId ?? task.id,
          block: meta.id,
          length: meta.length,
          turn: turnNode ?? '',
          stops: [],
          truncated: false,
          producer: 'operator-capture',
          source_kind: 'operator-capture',
          source: 'compact-value',
          marker_context: 'operator',
          operator_invocation_id: invocationId,
          result_type: 'Neuralese<string>',
          text_body_sha256: hexDigest(response.text ?? ''),
          ...(meta.native_state
            ? {
                format: 'native-state',
                native_identity: {
                  architecture: meta.native_state.architecture,
                  checkpoint_sha256: meta.native_state.checkpoint_sha256,
                  tokenizer_fingerprint: meta.native_state.tokenizer_fingerprint,
                  embedding_weight_sha256: meta.native_state.embedding_weight_sha256,
                },
                source_capture: meta.producer?.native_source_capture,
              }
            : {}),
        },
        turnNode ? [{ node: turnNode, port: 'result-source' }] : [],
      )
    : undefined;

  trace?.emit('operator', {
    call_id: frame.parentCallId ?? null,
    operator: 'compact-value',
    representation: 'neuralese',
    block: meta.id,
    chars: valueText.length,
  });

  return {
    ref: neuraleseRef('Neuralese<string>', meta.id, false, node),
    ...(typeof response.text === 'string' && response.text.length > 0 ? { text: response.text } : {}),
  };
}

/**
 * Run native learned `compact-value` compaction over `valueText` (plain text or a live `NeuraleseRef` sentinel).
 * Never slices away the middle: if a finite `contextTokens` budget is smaller than `valueText`, splits into
 * lossless line-boundary chunks, compacts each chunk into a `NeuraleseRef`, and hierarchically reduces those
 * states with `compact-value` until one unified `NeuraleseRef` remains.
 */
async function compactNativeValue(
  frame: Frame,
  valueText: string,
  instructions: string,
  concurrency: number,
): Promise<{ ref: NeuraleseRef; text?: string; chunks: number }> {
  const { modelConfig } = activeDriver(frame);
  const contextTokens = modelConfig?.contextTokens;
  const promptOverhead = VIEW_PROMPT.length + instructions.length + 32;
  const windowLimit = operatorInputChars(contextTokens, 'compact-value', promptOverhead);

  if (!Number.isFinite(windowLimit) || displayLengthWithSentinels(valueText) <= windowLimit) {
    const single = await runSingleNativeCompactValue(frame, valueText, instructions);
    return { ...single, chunks: 1 };
  }

  // Input exceeds one native context window: lossless line-boundary chunking + hierarchical native state reduction.
  const chunks = splitTextIntoChunks(valueText, Math.max(256, windowLimit - 96));
  const total = valueText.length;
  let offset = 0;
  const chunkMeta = chunks.map((chunk, index) => {
    const start = offset;
    const end = offset + chunk.length;
    offset = end;
    return {
      text: `[Chunk ${index + 1}/${chunks.length}, chars ${start}..${end} of ${total}]\n${chunk}`,
      index,
    };
  });

  let states = await mapBounded(chunkMeta, concurrency, async (item) =>
    runSingleNativeCompactValue(frame, item.text, instructions),
  );

  // Reduce multiple native chunk states into one unified native state (grouped if very many chunks).
  while (states.length > 1) {
    const groups: (typeof states)[] = [];
    for (let i = 0; i < states.length; i += NATIVE_STATE_FANIN_GROUP) {
      groups.push(states.slice(i, i + NATIVE_STATE_FANIN_GROUP));
    }
    const nextStates = await mapBounded(groups, concurrency, async (group) => {
      if (group.length === 1) return group[0]!;
      const combined = group
        .map((entry, idx) => `Part ${idx + 1}/${group.length}:\n${neuraleseRefSentinel(entry.ref)}`)
        .join('\n\n');
      return runSingleNativeCompactValue(
        frame,
        combined,
        `${instructions} (combine all ${group.length} compacted parts without dropping any relevant facts)`,
      );
    });
    states = nextStates;
  }

  return { ...states[0]!, chunks: chunks.length };
}

/** Lossless `.nl` chunked map-reduce compression for text-only runtimes or explicit `mode: 'nl'`. */
async function compactWithNlMapReduce(
  frame: Frame,
  content: string | NeuraleseRef,
  queryArg: unknown,
  representation: 'auto' | 'crisp' | 'neuralese',
  chunkChars: number,
  concurrency: number,
): Promise<{
  value: unknown;
  useNeuralese: boolean;
  repr: { kind: 'crisp' } | { kind: 'neuralese' };
  chunks: number;
  mode: 'nl' | 'nl-map-reduce';
}> {
  const compressFn = getCompressOutputFn();
  if (isNeuraleseRef(content) || content.length <= chunkChars) {
    const invoked = await invokeWithRepresentation(frame, compressFn, [content, queryArg], representation);
    return {
      value: invoked.useNeuralese ? invoked.value : String(invoked.value ?? ''),
      useNeuralese: invoked.useNeuralese,
      repr: invoked.repr,
      chunks: 1,
      mode: 'nl',
    };
  }

  const { modelConfig } = activeDriver(frame);
  // Size each mapped chunk so the entire chunk renders inside the child `.nl` call's opening message without
  // `SCOPE_VALUE_CHARS` / `shownCharsFor` truncation, guaranteeing zero characters are hidden from the model.
  const visibleOpeningChars = Math.max(SCOPE_VALUE_CHARS, shownCharsFor(modelConfig?.contextTokens ?? 16_384));
  const mapChunkChars = Math.max(256, Math.min(chunkChars, visibleOpeningChars - 512));
  const chunks = splitTextIntoChunks(content, mapChunkChars);
  const total = content.length;
  let offset = 0;
  const labeledChunks = chunks.map((chunk, idx) => {
    const start = offset;
    const end = offset + chunk.length;
    offset = end;
    return `[Chunk ${idx + 1}/${chunks.length}, chars ${start}..${end} of ${total}]\n${chunk}`;
  });

  // Map phase: compress every chunk independently with bounded concurrency (nothing dropped from middle).
  const mapped = await mapBounded(labeledChunks, concurrency, async (chunkText) => {
    const invoked = await invokeWithRepresentation(frame, compressFn, [chunkText, queryArg], representation);
    return invoked.useNeuralese ? invoked.value : String(invoked.value ?? '');
  });

  // Reduce phase: hierarchically merge chunk summaries via typed `.nl` reducer.
  const reduceFn = getReduceChunksFn();
  let currentLevel: unknown[] = mapped;
  let lastInvoked: { value: unknown; useNeuralese: boolean; repr: { kind: 'crisp' } | { kind: 'neuralese' } } | undefined;

  for (let depth = 0; currentLevel.length > 1; depth += 1) {
    const groups: unknown[][] = [];
    const allStrings = currentLevel.every((item) => typeof item === 'string');
    if (allStrings && depth < MAX_TREE_REDUCE_DEPTH) {
      let currentGroup: string[] = [];
      let currentChars = 0;
      for (const piece of currentLevel as string[]) {
        if (currentGroup.length >= 2 && currentChars + piece.length > chunkChars) {
          groups.push(currentGroup);
          currentGroup = [];
          currentChars = 0;
        }
        currentGroup.push(piece);
        currentChars += piece.length + 32;
      }
      if (currentGroup.length) groups.push(currentGroup);
    } else if (!allStrings && currentLevel.length > NATIVE_STATE_FANIN_GROUP && depth < MAX_TREE_REDUCE_DEPTH) {
      for (let i = 0; i < currentLevel.length; i += NATIVE_STATE_FANIN_GROUP) {
        groups.push(currentLevel.slice(i, i + NATIVE_STATE_FANIN_GROUP));
      }
    } else {
      groups.push(currentLevel);
    }

    const nextLevel = await mapBounded(groups, concurrency, async (group) => {
      if (group.length === 1) return group[0]!;
      const invoked = await invokeWithRepresentation(frame, reduceFn, [group, queryArg], representation);
      lastInvoked = invoked;
      return invoked.useNeuralese ? invoked.value : String(invoked.value ?? '');
    });

    const prevSize = allStrings ? (currentLevel as string[]).reduce((sum, s) => sum + s.length, 0) : currentLevel.length;
    const nextSize = nextLevel.every((item) => typeof item === 'string')
      ? (nextLevel as string[]).reduce((sum, s) => sum + s.length, 0)
      : nextLevel.length;

    currentLevel = nextLevel;
    // If a non-shrinking mock fails to reduce group count, force one final merge and exit cleanly.
    if (currentLevel.length > 1 && groups.length === 1) break;
    if (currentLevel.length > 1 && nextSize >= prevSize && depth >= MAX_TREE_REDUCE_DEPTH - 1) {
      const invoked = await invokeWithRepresentation(frame, reduceFn, [currentLevel, queryArg], representation);
      lastInvoked = invoked;
      currentLevel = [invoked.useNeuralese ? invoked.value : String(invoked.value ?? '')];
      break;
    }
  }

  const finalValue = currentLevel[0]!;
  const isSoft = isNeuraleseRef(finalValue);
  return {
    value: isSoft ? finalValue : String(finalValue ?? ''),
    useNeuralese: lastInvoked?.useNeuralese ?? isSoft,
    repr: lastInvoked?.repr ?? (isSoft ? { kind: 'neuralese' } : { kind: 'crisp' }),
    chunks: chunks.length,
    mode: 'nl-map-reduce',
  };
}

async function resolveCompressInput(
  input: unknown,
  resolveHandle?: CompressOutputOptions['resolveHandle'],
): Promise<{ content: string | NeuraleseRef; rawChars: number }> {
  if (isNeuraleseRef(input)) {
    return { content: input, rawChars: 0 };
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const obj = input as CompressOutputHandleObject;
    if (typeof obj.handleId === 'string' && obj.handleId && resolveHandle) {
      const resolved = await resolveHandle(obj.handleId);
      if (resolved !== undefined) {
        return isNeuraleseRef(resolved)
          ? { content: resolved, rawChars: 0 }
          : { content: String(resolved), rawChars: String(resolved).length };
      }
    }
    if (typeof obj.text === 'string') {
      return { content: obj.text, rawChars: obj.text.length };
    }
    if (typeof obj.content === 'string') {
      return { content: obj.content, rawChars: obj.content.length };
    }
  }
  if (typeof input === 'string' && resolveHandle) {
    const resolved = await resolveHandle(input);
    if (resolved !== undefined) {
      return isNeuraleseRef(resolved)
        ? { content: resolved, rawChars: 0 }
        : { content: String(resolved), rawChars: String(resolved).length };
    }
  }
  const text = typeof input === 'string' ? input : String(input ?? '');
  return { content: text, rawChars: text.length };
}

/**
 * Compress a raw string, offloaded handle, or `Neuralese<string>` value conditioned on `query`.
 *
 * When a Neuralese-capable runtime/driver with native compaction is attached (and `mode !== 'nl'`),
 * runs the native learned `compact-value` operator directly (returning a live `NeuraleseRef`, or
 * unpacking to plain text when `representation: 'text' | 'crisp'`). Otherwise runs a lossless
 * `.nl` query-focused compression (chunked map-reduce for oversized inputs >24 KB so nothing is
 * blindly dropped from the middle).
 */
export async function compressOutput(
  input: unknown,
  query: unknown = '',
  options: CompressOutputOptions = {},
): Promise<unknown> {
  const mode = normalizeMode(options.mode);
  const reprMode = normalizeRepresentation(options.representation);
  const chunkChars = normalizeChunkChars(options.chunkChars);
  const concurrency = normalizeConcurrency(options.concurrency, 'compressOutput');
  const queryPreview = isNeuraleseRef(query) ? `[${query.$neuralese.type}]` : String(query ?? '').slice(0, 100);

  const ambientFrame = currentFrame();
  const runtimeHooks = getRuntimeContextHelperHooks(ambientFrame);
  const resolveHandle = options.resolveHandle ?? runtimeHooks?.resolveHandle;
  const emitCompressCall = (ev: Parameters<NonNullable<CompressOutputOptions['onCall']>>[0], activeFrame = ambientFrame) => {
    options.onCall?.(ev);
    if (!options.onCall) getRuntimeContextHelperHooks(activeFrame)?.onCompressOutputCall?.(ev);
  };

  const { content, rawChars } = await resolveCompressInput(input, resolveHandle);
  if (typeof content === 'string' && content.length === 0) {
    emitCompressCall({
      chars: 0,
      chunks: 0,
      mode: mode === 'nl' ? 'nl' : 'native-compact-value',
      representation: reprMode === 'neuralese' ? 'neuralese' : 'crisp',
      neuralese: false,
      query: queryPreview,
      ok: true,
    });
    return '';
  }

  const frame = resolveFrame();
  const canUseNative = supportsNativeCompaction(frame);
  if (mode === 'native' && !canUseNative) {
    throw new NeuraleseUnsupportedError(
      'compressOutput mode "native" requires a Neuralese-capable runtime with native compaction (capture, port, or view).',
    );
  }

  const shouldTryNative = mode === 'native' || (mode === 'auto' && canUseNative);
  const queryArg = isNeuraleseRef(query) ? query : String(query ?? '');

  if (shouldTryNative) {
    const queryText = isNeuraleseRef(query)
      ? neuraleseRefSentinel(query)
      : (String(query ?? '').trim() || 'Preserve all key facts, symbols, paths, errors, numbers, and edge cases.');
    const valueText = isNeuraleseRef(content) ? neuraleseRefSentinel(content) : content;
    const instructions = valueInstructions(options.tool ?? 'output', queryText);
    try {
      const compacted = await compactNativeValue(frame, valueText, instructions, concurrency);
      if (reprMode === 'crisp') {
        let unpacked: string;
        try {
          const decoded = await runInFrame(frame, () => readNeuraleseForCurrentTask(compacted.ref));
          unpacked = typeof decoded === 'string' ? decoded : String(decoded ?? '');
        } catch (err) {
          if (
            compacted.text !== undefined
            && (err instanceof NeuraleseReadoutCapabilityError || err instanceof NeuraleseUnsupportedError)
          ) {
            unpacked = compacted.text;
          } else {
            throw err;
          }
        }
        emitCompressCall({
          chars: rawChars,
          chunks: compacted.chunks,
          mode: 'native-compact-value',
          representation: 'crisp',
          neuralese: false,
          query: queryPreview,
          ok: true,
        }, frame);
        return unpacked;
      }
      emitCompressCall({
        chars: rawChars,
        chunks: compacted.chunks,
        mode: 'native-compact-value',
        representation: 'neuralese',
        neuralese: true,
        query: queryPreview,
        ok: true,
      }, frame);
      return compacted.ref;
    } catch (error) {
      if (mode === 'auto' && error instanceof NeuraleseUnsupportedError) {
        // Fall through to `.nl` compression when auto mode hits an unsupported backend capability.
      } else {
        emitCompressCall({
          chars: rawChars,
          chunks: 1,
          mode: 'native-compact-value',
          representation: reprMode === 'crisp' ? 'crisp' : 'neuralese',
          neuralese: reprMode !== 'crisp',
          query: queryPreview,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }, frame);
        throw error;
      }
    }
  }

  try {
    const result = await compactWithNlMapReduce(frame, content, queryArg, reprMode, chunkChars, concurrency);
    emitCompressCall({
      chars: rawChars,
      chunks: result.chunks,
      mode: result.mode,
      representation: result.repr.kind,
      neuralese: result.useNeuralese,
      query: queryPreview,
      ok: true,
    }, frame);
    return result.value;
  } catch (error) {
    emitCompressCall({
      chars: rawChars,
      chunks: 1,
      mode: typeof content === 'string' && content.length > chunkChars ? 'nl-map-reduce' : 'nl',
      representation: reprMode === 'neuralese' ? 'neuralese' : 'crisp',
      neuralese: reprMode === 'neuralese',
      query: queryPreview,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }, frame);
    throw error;
  }
}
