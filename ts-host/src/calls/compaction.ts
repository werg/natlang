/**
 * Automatic Learned Neuralese Compaction for ALL ordinary NatLang programs.
 *
 * Promotes learned Neuralese compaction out of `evolve`'s executor into a platform-neutral
 * calls-layer capability usable by any NatLang program:
 *  - When a Neuralese-capable backend is active (`neuralese.view`, `neuralese.port`, or
 *    `neuralese.capture`), oversized tool outputs and values (> `maxChars`, default 8192)
 *    are compacted via the runtime's learned Neuralese compaction operator into latent state
 *    sentinels (cached by content digest, with full originals retained in an inspectable handle
 *    store) rather than naively slicing out the middle of the text.
 *  - When only a text-only backend is active (or `mode: 'crisp'`), falls back cleanly to
 *    deterministic head+tail windowing with exact handle references.
 *
 * Platform-neutral: zero Node-only imports, safe in Node, browser, and workerd core builds.
 */
import type { ModelTurn, ModelTurnOptions, ModelTurnRequest } from '../protocol/model.js';
import { hexDigest } from '../native/hash.js';
import {
  isNeuraleseRef,
  neuraleseRef,
  neuraleseRefSentinel,
  supportsNeuralese,
  type NeuraleseRef,
  type NeuraleseRuntimeOptions,
} from '../native/neuralese.js';
import { wrapDriver } from '../runtime/driver.js';
import type { ModelDriver } from '../runtime/runtime.js';

export const DEFAULT_COMPACTION_MAX_CHARS = 8192;
const DEFAULT_HEAD_PREVIEW_CHARS = 1024;
const DEFAULT_WINDOW_HEAD_CHARS = 4096;
const DEFAULT_WINDOW_TAIL_CHARS = 3072;

export type CompactionMode = 'auto' | 'neuralese' | 'crisp' | 'off';

export type CompactedValueResult =
  | {
      readonly compacted: false;
      readonly mode: 'passthrough';
      readonly text: string;
      readonly totalChars: number;
    }
  | {
      readonly compacted: true;
      readonly mode: 'neuralese';
      readonly text: string;
      readonly ref: NeuraleseRef;
      readonly sentinel: string;
      readonly handleId: string;
      readonly totalChars: number;
      readonly savedChars: number;
      readonly cached: boolean;
    }
  | {
      readonly compacted: true;
      readonly mode: 'text-window';
      readonly text: string;
      readonly handleId: string;
      readonly totalChars: number;
      readonly savedChars: number;
    };

export type LearnedCompactionStats = {
  readonly neuraleseCompactions: number;
  readonly textFallbackCompactions: number;
  readonly cacheHits: number;
  readonly savedChars: number;
  readonly storedHandles: number;
};

/**
 * Promote native compaction capture wiring (`port.write` -> `capture` + default `compaction: 'nl'`)
 * for ANY ordinary NatLang runtime on a Neuralese-capable driver.
 */
export function ensureNeuraleseCompactionCapture(
  neuralese: NeuraleseRuntimeOptions | undefined,
  driver: unknown,
): NeuraleseRuntimeOptions | undefined {
  if (!neuralese || !supportsNeuralese(driver)) return neuralese;
  if (neuralese.capture && neuralese.compaction !== undefined) return neuralese;
  const port = neuralese.port;
  if (!port && !neuralese.capture) return neuralese;
  return {
    ...neuralese,
    ...(neuralese.compaction === undefined ? { compaction: 'nl' as const } : {}),
    ...(!neuralese.capture && port
      ? {
          capture: async (call, options) => {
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
          },
        }
      : {}),
  };
}

/** Deterministic head+tail text window fallback for text-only backends without Neuralese. */
export function windowOversizedText(
  text: string,
  handleId: string,
  maxChars = DEFAULT_COMPACTION_MAX_CHARS,
  inspectHint?: string,
): { text: string; truncated: boolean; totalChars: number; handleId?: string } {
  const totalChars = text.length;
  if (totalChars <= maxChars) {
    return { text, truncated: false, totalChars };
  }
  const head = text.slice(0, Math.min(DEFAULT_WINDOW_HEAD_CHARS, Math.floor(maxChars * 0.55)));
  const tail = text.slice(-Math.min(DEFAULT_WINDOW_TAIL_CHARS, Math.floor(maxChars * 0.35)));
  const omitted = totalChars - head.length - tail.length;
  const hint =
    inspectHint ??
    `Inspect via sliceOutput("${handleId}", start, len) or searchOutput("${handleId}", "pattern")`;
  return {
    text:
      `${head}\n\n... [${omitted} chars omitted; total=${totalChars} chars saved in handle "${handleId}". ` +
      `${hint}] ...\n\n${tail}`,
    truncated: true,
    totalChars,
    handleId,
  };
}

/**
 * Compact an oversized string using the runtime's learned Neuralese compaction operator when a
 * Neuralese engine is active (`neuralese.view` or `neuralese.port`), falling back cleanly to
 * deterministic head+tail windowing only on text-only backends or `mode: 'crisp'`.
 */
export async function compactOversizedValue(
  text: string,
  options: {
    handleId: string;
    maxChars?: number;
    instructions?: string;
    mode?: CompactionMode;
    neuralese?: Pick<NeuraleseRuntimeOptions, 'view' | 'port'>;
    cache?: Map<string, NeuraleseRef>;
    previewChars?: number;
  },
): Promise<CompactedValueResult> {
  const totalChars = text.length;
  const maxChars = Math.max(256, Math.floor(options.maxChars ?? DEFAULT_COMPACTION_MAX_CHARS));
  const mode = options.mode ?? 'auto';
  if (mode === 'off' || totalChars <= maxChars) {
    return { compacted: false, mode: 'passthrough', text, totalChars };
  }

  const canUseNeuralese =
    mode !== 'crisp' && Boolean(options.neuralese?.view || options.neuralese?.port);

  if (canUseNeuralese && options.neuralese) {
    const cacheKey = hexDigest(`${options.instructions ?? ''}\0${text}`);
    let ref = options.cache?.get(cacheKey);
    let cached = Boolean(ref);
    if (!ref) {
      try {
        if (options.neuralese.view) {
          ref = await options.neuralese.view({
            value: text,
            ...(options.instructions ? { instructions: options.instructions } : {}),
          });
        }
        if (!ref && options.neuralese.port) {
          const written = await options.neuralese.port.write(text, {
            type: 'Neuralese<string>',
            producer: { kind: 'view' },
          });
          ref = isNeuraleseRef(written)
            ? written
            : neuraleseRef('Neuralese<string>', (written as { id: string }).id);
        }
        if (ref) options.cache?.set(cacheKey, ref);
      } catch {
        ref = undefined;
      }
    }
    if (ref) {
      const sentinel = neuraleseRefSentinel(ref);
      const previewLen = Math.min(
        Math.max(128, Math.floor(options.previewChars ?? DEFAULT_HEAD_PREVIEW_CHARS)),
        Math.floor(maxChars * 0.25),
      );
      const preview = text.slice(0, previewLen);
      const compactText =
        `${sentinel}\n` +
        `[Learned Neuralese compaction: ${totalChars} chars compacted into latent state; ` +
        `full text saved in handle "${options.handleId}". Preview (first ${preview.length} chars):]\n` +
        `${preview}`;
      return {
        compacted: true,
        mode: 'neuralese',
        text: compactText,
        ref,
        sentinel,
        handleId: options.handleId,
        totalChars,
        savedChars: Math.max(0, totalChars - compactText.length),
        cached,
      };
    }
  }

  const windowed = windowOversizedText(text, options.handleId, maxChars);
  return {
    compacted: true,
    mode: 'text-window',
    text: windowed.text,
    handleId: options.handleId,
    totalChars,
    savedChars: Math.max(0, totalChars - windowed.text.length),
  };
}

export type OffloadedOutputStore = {
  get(handleId: string): string | undefined;
  list(): Array<{ id: string; chars: number; lines: number }>;
  slice(handleId: string, start?: number, length?: number): { id: string; start: number; end: number; totalChars: number; text: string };
  search(handleId: string, pattern: string, maxMatches?: number): { id: string; totalLines: number; matchCount: number; matches: Array<{ line: number; text: string }> };
};

export type LearnedCompactionDriver = ModelDriver & {
  readonly outputs: OffloadedOutputStore;
  readonly compactionStats: () => LearnedCompactionStats;
};

/**
 * Wrap any `ModelDriver` so ALL ordinary NatLang programs automatically benefit from learned
 * Neuralese compaction on oversized tool outputs (and any configured message roles), with
 * clean deterministic windowing fallback on text-only backends.
 */
export function wrapDriverWithLearnedCompaction(
  baseDriver: ModelDriver,
  options: {
    maxChars?: number;
    mode?: CompactionMode;
    /** Message roles eligible for automatic compaction (default `['tool']`). */
    roles?: readonly string[];
    /** Optional explicit Neuralese runtime options (auto-discovered from `baseDriver.neuraleseRuntime()` when omitted). */
    neuralese?: NeuraleseRuntimeOptions;
    /** Optional purpose instruction forwarded to the learned `view` compaction operator. */
    instructions?: string;
  } = {},
): LearnedCompactionDriver {
  const maxChars = Math.max(256, Math.floor(options.maxChars ?? DEFAULT_COMPACTION_MAX_CHARS));
  const mode = options.mode ?? 'auto';
  const targetRoles = new Set(options.roles ?? ['tool']);
  const cache = new Map<string, NeuraleseRef>();
  const handleByDigest = new Map<string, string>();
  const storedOutputs = new Map<string, string>();
  let nextHandleSeq = 1;
  let neuraleseCompactions = 0;
  let textFallbackCompactions = 0;
  let cacheHits = 0;
  let savedChars = 0;
  let cachedNeuralese: NeuraleseRuntimeOptions | undefined | null =
    options.neuralese !== undefined ? ensureNeuraleseCompactionCapture(options.neuralese, baseDriver) : undefined;

  const resolveNeuralese = async (): Promise<NeuraleseRuntimeOptions | undefined> => {
    if (cachedNeuralese !== undefined) return cachedNeuralese ?? undefined;
    const discovered = baseDriver.neuraleseRuntime ? await baseDriver.neuraleseRuntime() : undefined;
    const enhanced = ensureNeuraleseCompactionCapture(discovered, baseDriver);
    cachedNeuralese = enhanced ?? null;
    return enhanced;
  };

  const registerHandle = (text: string): string => {
    const digest = hexDigest(text);
    const existing = handleByDigest.get(digest);
    if (existing) return existing;
    const id = `nlout_${nextHandleSeq++}`;
    handleByDigest.set(digest, id);
    storedOutputs.set(id, text);
    return id;
  };

  const outputs: OffloadedOutputStore = {
    get: (id: string) => storedOutputs.get(String(id)),
    list: () =>
      [...storedOutputs.entries()].map(([id, content]) => ({
        id,
        chars: content.length,
        lines: content.split('\n').length,
      })),
    slice: (id: string, start = 0, length = 4000) => {
      const full = storedOutputs.get(String(id));
      if (full === undefined) {
        throw new Error(`Unknown compacted output handle "${id}".`);
      }
      const s = Math.max(0, Math.floor(Number(start) || 0));
      const len = Math.max(1, Math.min(16384, Math.floor(Number(length) || 4000)));
      return { id, start: s, end: Math.min(full.length, s + len), totalChars: full.length, text: full.slice(s, s + len) };
    },
    search: (id: string, pattern: string, maxMatches = 25) => {
      const full = storedOutputs.get(String(id));
      if (full === undefined) {
        throw new Error(`Unknown compacted output handle "${id}".`);
      }
      let re: RegExp;
      try {
        re = new RegExp(String(pattern), 'i');
      } catch {
        re = new RegExp(String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      }
      const limit = Math.max(1, Math.min(100, Math.floor(Number(maxMatches) || 25)));
      const lines = full.split('\n');
      const matches: Array<{ line: number; text: string }> = [];
      for (let i = 0; i < lines.length && matches.length < limit; i++) {
        if (re.test(lines[i]!)) matches.push({ line: i + 1, text: lines[i]!.slice(0, 320) });
      }
      return { id, totalLines: lines.length, matchCount: matches.length, matches };
    },
  };

  const wrapped = wrapDriver(baseDriver, {
    turn: async (request: ModelTurnRequest, signal?: AbortSignal, turnOptions?: ModelTurnOptions): Promise<ModelTurn> => {
      if (mode === 'off' || !Array.isArray(request.messages) || !request.messages.length) {
        return baseDriver(request, signal, turnOptions);
      }
      const needsScan = request.messages.some((raw) => {
        if (!raw || typeof raw !== 'object') return false;
        const msg = raw as Record<string, unknown>;
        return typeof msg.role === 'string' && targetRoles.has(msg.role) && typeof msg.content === 'string' && msg.content.length > maxChars;
      });
      if (!needsScan) {
        return baseDriver(request, signal, turnOptions);
      }
      const neuralese = await resolveNeuralese();
      let changed = false;
      const nextMessages = await Promise.all(
        request.messages.map(async (raw) => {
          if (!raw || typeof raw !== 'object') return raw;
          const msg = raw as Record<string, unknown>;
          if (typeof msg.role !== 'string' || !targetRoles.has(msg.role) || typeof msg.content !== 'string' || msg.content.length <= maxChars) {
            return raw;
          }
          const handleId = registerHandle(msg.content);
          const result = await compactOversizedValue(msg.content, {
            handleId,
            maxChars,
            mode,
            instructions: options.instructions,
            neuralese,
            cache,
          });
          if (!result.compacted) return raw;
          changed = true;
          savedChars += result.savedChars;
          if (result.mode === 'neuralese') {
            neuraleseCompactions += 1;
            if (result.cached) cacheHits += 1;
          } else {
            textFallbackCompactions += 1;
          }
          return { ...msg, content: result.text };
        }),
      );
      return baseDriver(changed ? { ...request, messages: nextMessages } : request, signal, turnOptions);
    },
  });

  if (baseDriver.neuraleseRuntime || options.neuralese) {
    wrapped.neuraleseRuntime = resolveNeuralese;
  }

  return Object.assign(wrapped, {
    outputs,
    compactionStats: (): LearnedCompactionStats => ({
      neuraleseCompactions,
      textFallbackCompactions,
      cacheHits,
      savedChars,
      storedHandles: storedOutputs.size,
    }),
  });
}
