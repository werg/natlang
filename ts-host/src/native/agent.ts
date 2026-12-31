import {providerFailureEvidence} from '../protocol/operational-error.js';
import { aggregateDecisionUsage, decisionUsageTrace, withDecisionUsage, type DecisionUsage } from '../protocol/decision-usage.js';
import { decisionRequestTrace, type DecisionScoreObserver } from './decision.js';
import { nativeProtocolFailure, nativeProtocolFeedback } from './native-protocol.js';
import { aliasDeclaration } from './type-aliases.js';
import { SECOND_THINK_CLOSE } from './tool-markup.js';
import { renderAuthoredTextGuidance } from '../guidance/program.js';
import { fingerprint } from '../adaptation/identity.js';
import { guidanceForCall, type AuthoredTextGuidance, type NativeProgramGuidance, type ProgramGuidance } from '../guidance/program.js';
import { formatType, formatTypeScript, parseTypeCached } from './types.js';
import type { Type, TypeEnv } from './types.js';
import { MISSING, Reject, coerce, isLive, liveId, liveLabel, problems } from './values.js';
import type { Value } from './values.js';
import { COMPACTION_NOTE_CHARS, clampCompactionNote, runSeedKey, type HostTool, type NativeResult, type NativeSession } from './runtime.js';
import { undeclaredServiceType } from './introspection.js';
import { DECISION_INPUT_RENDERING, type DecisionRequest, type DecisionScorer, type ModelTurn, type ModelTurnDelta, type ModelTurnOptions, type ModelTurnRequest, type ResponseFormatJsonSchema } from '../protocol/model.js';
import { deriveSeed } from './trace.js';
import { AUTOMATIC_NOTE, COMPACTION_NOTICE, directoryReducerPrompt, scopedFileToolNames, FUNCTION_TOOLS_PROMPT, HANDOVER_NOTE_CLOSE, HANDOVER_NOTE_OPEN,
  functionResultNote, LAST_TURN_NOTICE, NL_DEPTH_LIMIT_NOTICE, SYSTEM_PROMPT, type FileToolSurface } from './prompt.js';
import { canGenerateNl, runInFrame } from '../runtime/context.js';
import { adoptImportedNativeArtifacts } from './nz-file.js';
import { FileHandle, Folder, FolderHandle, fileListingText } from './scoped-fs.js';
import { SHOWN_CHARS, SCOPE_VALUE_CHARS, SMALL_VALUE_CHARS, literalFits, note as cutNote, sealedValuesChars, sealedValuesEnabled } from './cutoff.js';
import type { TrainingGuidance } from './training-guidance.js';
import { hoistContractsEnabled, hoistReturnContract } from './contract-hoist.js';
import { runPrefixSharedBranchSearch, type BranchSearchOptions } from './branch-search.js';

/** Scope and input values show at least SCOPE_VALUE_CHARS, and never less than a tool output of the call may. */
const scopeValueChars = (session: NativeSession) => Math.max(SCOPE_VALUE_CHARS, session.pages.budget);
const nativeProgramGuidanceWrites = new WeakMap<NeuraleseStore, Map<string, Promise<string>>>();
const nativeProgramGuidancePins = new WeakMap<NeuraleseStore, Map<string, Promise<void>>>();

async function pinNativeProgramGuidance(store: NeuraleseStore, id: string): Promise<void> {
  let pins = nativeProgramGuidancePins.get(store);
  if (!pins) nativeProgramGuidancePins.set(store, pins = new Map());
  let pending = pins.get(id);
  if (!pending) {
    pending = store.pin(id);
    pins.set(id, pending);
    void pending.catch(() => { if (pins!.get(id) === pending) pins!.delete(id); });
  }
  await pending;
}
import { listingViewInstructions, viewNote } from './prompt.js';
import { pluggable, pluggableMode, type PluggableSetting } from '../runtime/pluggable.js';
import { COMPACT_ARGUMENTS_HEADER } from '../runtime/conversation.js';
import { modelFacing, promptRevision } from '../runtime/model-facing.js';
import { argumentInstructions, boundOperatorValue, callContext, compactionPageChars, extractSiteMessages, framedState, nextOperatorIndex, noteProducingCall, producingCall, OPERATOR_MIN_CHARS, operatorPurpose, valueInstructions, OPERATOR_SPAN_CAPS, viewSiteMessages, type CompactSite } from './operator-frames.js';
import { neuraleseRef, type NeuraleseRef } from './neuralese.js';
import { untrustedBlock, type UntrustedRegistry } from './untrusted.js';
import { literalText, writtenReturnResult } from './pseudo-call.js';
import { decodeTurnValue, displayLengthWithSentinels, encodeMessages, isContentParts, isNativeAdapterRef, isNeuraleseRef, neuraleseSentinel, neuraleseRefSentinel, nativeStateSentinel, NeuraleseUnsupportedError, supportsGuidance, supportsNeuralese,
  nativeStateSentinelIds, requireCompleteNativeRef, runtimeTextToParts, type NeuraleseRuntimeOptions } from './neuralese.js';
import { imageSentinel, inlineImagesEnabled, isImageValue, requireCompleteImageValue, supportsImages, type ImageRegistry } from './image.js';
import { decisionInputError, requireDataProperties, requirePlainRecordPrototype } from './value-shape.js';
import type { NativeStateArtifact, NeuralesePort, NeuraleseStore } from './neuralese-store.js';
import { blockInput, graphNode, hasProducerOccurrence, invocationNodeId, producerOccurrences, producerScopeForTrace } from './graph.js';
import { failureFeedback, type RefinementChecker, type RefinementFailure, type RefinementJudge } from './refinement.js';
import { containsRefinement } from './types.js';
import { DECISION_SYSTEM_PROMPT, armForm, decisionDeclined, decisionDomain, decisionPrompt, decisionReasoningTemperature, decisionSamples, decisionScorer, declineScorer, budgetDecisionScorer, decisionModelRequired, domainMatch, domainValues,
  pathValue, scoreMany, scoredJointly, softmax, stepCandidates, type DecisionDomain, type DecisionPath } from './decision.js';
import { DECISION_LABEL_CODES, decisionFieldsPrompt, decisionOptionBucket, labelDecisionPrompt } from './decision-frame.js';
import type { NeuraleseBlockMeta } from './neuralese-store.js';
import {activeRecorder, activeNativeAdapters, activeNativeStates} from './model-recording.js';
import { hexDigest } from './hash.js';
import { activeSystemPrompts, scopedBank, softenMessages, renderPromptMessages, renderSystemPrompt, type PromptRendering } from './system-prompts.js';
import type { ModelBudget } from './model-budget.js';
/** The answer to a call of a reply that did not run because an earlier call of the same reply failed. */
const UNRUN_CALL = 'Not run: an earlier call in this reply failed; call it again if you still need it.';
/** Calls that only read the folder or code: a failed call earlier in the same reply cannot change what they return. */
const READ_ONLY_TOOLS = new Set(['read_file', 'list_files', 'search_files', 'diff_files', 'read_code', 'diff_code', 'read_page']);
const EVAL_ONLY_HELPER_TOOLS = new Set(['searchOutput', 'sliceOutput', 'compressOutput', 'askBatch', 'spawnInspector', 'readSkill']);

export type NativeAgentRuntimeHooks = {
  /** Called inside `pinNote(...)` on both manual and automatic compactions to append a 1-line workspace anchor once into the pinned compaction note. */
  buildCompactionAnchor?: (ctx: { isRootCall: boolean }) => string | null;
  /** Called when history compaction runs (manual or automatic) so host loop trackers can reset cleanly. */
  onCompaction?: () => void;
  /** Optional one-shot guard invoked before accepting `return_result` with status `"success"`. Return a 1-sentence error to reject, or null/undefined to allow. */
  returnResultGuard?: (args: Record<string, unknown>, ctx: { isRootCall: boolean }) => string | null | undefined;
};

const runtimeNativeAgentHooks = new WeakMap<object, NativeAgentRuntimeHooks>();

/** Attach runtime-scoped compaction anchor and return-result guard callbacks to `NativeToolAgent` runs. */
export function registerNativeAgentHooks(runtime: object, hooks: NativeAgentRuntimeHooks): void {
  runtimeNativeAgentHooks.set(runtime, hooks);
}

/** Extract a compaction note from a plain-text or truncated pseudo-call such as `compact_history({"note":"..."})` or `compact_history{"note":"..."}`. */
export function extractPseudoCompactNote(text: string | undefined): string | null {
  if (!text) return null;
  const raw = text.trim();
  if (!raw) return null;
  const fullObj = /(?:compact_history\s*\(?\s*)?(\{[\s\S]*\})\s*\)?\s*$/.exec(raw);
  if (fullObj?.[1]) {
    try {
      const parsed = JSON.parse(fullObj[1]) as { note?: unknown };
      if (typeof parsed?.note === 'string' && parsed.note.trim()) {
        return clampCompactionNote(parsed.note.trim()).note;
      }
    } catch {
      // Fall through to truncated JSON extraction below.
    }
  }
  const partialNote = /compact_history[\s\S]{0,40}?"note"\s*:\s*"((?:\\.|[^"\\])*)(?:"|$)/.exec(raw)
    ?? /^\s*\{\s*"note"\s*:\s*"((?:\\.|[^"\\])*)(?:"|$)/.exec(raw);
  if (partialNote?.[1]) {
    const unescaped = partialNote[1]
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
      .trim();
    if (unescaped) return clampCompactionNote(unescaped).note;
  }
  return null;
}
/** What a reply said before its tool calls stays in the transcript: the history is the reply as it was sampled. */
const replyText = (response: { text?: string }): string => response.text ?? '';

/** The code tools, as offered. Kept here so data collected under earlier wording can be migrated to it exactly. */
export const READ_CODE_DESCRIPTION = 'Inspect a named item this call can use but does not show: source of a function in the program\'s codebase; ' +
  'documentation for eval built-ins (nl, iterateOn, transcript, decide); a declaration for an external service or importable package ' +
  '("pkg" lists its exports, "pkg.name" shows one); the type-only member shape of a host service object visible to this call; ' +
  'or the exact schema and instructions of a native tool currently offered to this call. Tool schemas and service shapes are ' +
  'metadata, not program function source or service implementation. Standard JavaScript built-ins and methods are used directly ' +
  'through their TypeScript library types; read_code does not show their library implementation.';
export const EDIT_CODE_DESCRIPTION = 'Edit a function in the program\'s codebase: replace one exact or uniquely fuzzy span of its source. ' +
  'The function is validated before the edit becomes live.';
/**
 * Each assistant turn goes back into the conversation with its reasoning. The template decides whether to show it:
 * some drop earlier reasoning, others keep it (Ling's "preserved thinking"), and there a turn sent without it reads
 * as an empty <think></think> that teaches the model to skip thinking. The runtime's own opening turns carry a short
 * thought for the same reason.
 */
const thought = (reasoning: string | undefined) => reasoning ? { reasoning_content: reasoning } : {};
/**
 * Trim a severe verbatim repetition loop at the tail of a length-truncated, zero-action reply before it enters
 * conversation history. Only triggers on pathological repeating tails (e.g. a 10+ char span repeated >= 6 times
 * consecutively, or a 4+ char span repeated >= 12 times consecutively), leaving normal incomplete thoughts untouched.
 */
export function trimDegenerateRepetitionTail(value: string | undefined): { text: string | undefined; trimmed: boolean } {
  if (!value || value.length < 400) return { text: value, trimmed: false };
  const tailWindow = value.slice(-Math.min(value.length, 4096));
  // Match a repeating unit at the tail (allowing a partial final occurrence of the same unit cut off at max_tokens).
  const match = /([\s\S]{10,240}?)(?:\1){5,}[\s\S]{0,240}$/.exec(tailWindow)
    ?? /([\s\S]{4,9}?)(?:\1){11,}[\s\S]{0,64}$/.exec(tailWindow);
  if (!match) return { text: value, trimmed: false };
  const unit = match[1]!;
  // Confirm the trailing fragment after the last full repeat is either empty or a prefix of the repeating unit.
  const fullRepeatsEnd = match.index + unit.length * 6;
  const remainder = tailWindow.slice(Math.min(tailWindow.length, match.index));
  const repeatCount = Math.floor(remainder.length / unit.length);
  if (repeatCount < 6) return { text: value, trimmed: false };
  const firstOffset = value.length - tailWindow.length + match.index;
  // Walk backwards from firstOffset while the exact same unit immediately precedes it.
  let start = firstOffset;
  while (start >= unit.length && value.slice(start - unit.length, start) === unit) start -= unit.length;
  // Keep up to 2 occurrences of the unit + a concise marker so history retains the pre-loop thought without 30 KB spam.
  const keepEnd = Math.min(value.length, start + unit.length * 2, Math.max(fullRepeatsEnd, start + 300));
  const prefix = value.slice(0, keepEnd).trimEnd();
  return { text: `${prefix}\n[truncated after repetition loop]`, trimmed: true };
}
/** Exact provider proof of an immediate empty EOS; an empty decoded string alone is not sufficient. */
function immediateEmptyEos(response: ModelTurn): boolean {
  if (response.completion_tokens !== 0 || response.truncated || response.text !== '' ||
      (response.calls?.length ?? 0) !== 0) return false;
  const choices = response.raw_response?.choices;
  if (!Array.isArray(choices) || !choices.length) return false;
  const choice = choices[0] as Record<string, unknown> | undefined;
  const message = choice?.message as Record<string, unknown> | undefined;
  const content = message?.content;
  const toolCalls = message?.tool_calls;
  return choice?.finish_reason === 'stop' && (content === null || content === '') &&
    (toolCalls === undefined || (Array.isArray(toolCalls) && toolCalls.length === 0));
}
/**
 * The finishing tool. The last sentence is for judgments: asked "does review recommend the product?", a model answered
 * "it does not" with status blocked, and the caller got an error for a perfectly good answer.
 */
export const RETURN_RESULT_DESCRIPTION = 'Finish the call. With status "success", value is the result and must have the declared ' +
  'return type; if a complete typed result is already staged, you may omit value to return that exact stored result. With status ' +
  '"blocked" (required information is missing; do not guess) or "failed" (you cannot reliably complete the operation), ' +
  'give the specific reason instead of a value. Quote observed tool errors where relevant; distinguish your inability from task impossibility. ' +
  'Use escalate when a configured stronger model could finish. A negative answer (false, no, none, zero, an empty ' +
  'list) is a result like any other: return it with status "success".';
/** The finishing tool's description before its sentence on negative answers; kept for migrating collected data. */
export const RETURN_RESULT_DESCRIPTION_BEFORE = 'Finish the call. With status "success", value is the result and must have the ' +
  'declared return type. With status "blocked" (required information is missing; do not guess) or "failed" (the instructions ' +
  'require an invalid or contradictory operation), give the reason instead of a value.';

/** Named in every opening, so a model that looks for them knows they exist and where their documentation is. */
/** NatlangContext (fn.in(context) in eval) joined the list on 2026-11-23; NATLANG_PROMPT_REVISION=2026-11-22 keeps the old line. */
export const BUILT_INS_LINE = promptRevision() === '2026-11-22' ?
  'Eval also has the built-ins nl, iterateOn, transcript and decide; read_code shows how to use each.' :
  'Eval also has the built-ins nl, iterateOn, transcript, askBatch, compressOutput, decide and NatlangContext; read_code shows how to use each.';
/** A call whose codebase is too large to read through (largeCallableScope) is also told of search_code (2026-11-23); under
 * NATLANG_PROMPT_REVISION=2026-11-22 the line stays the old one. */
export const SEARCH_BUILT_INS_LINE = promptRevision() === '2026-11-22' ? BUILT_INS_LINE :
  'Eval also has the built-ins nl, iterateOn, transcript, askBatch, compressOutput, decide, NatlangContext and search_code; read_code shows how to use each.';
/** Inline children have the same delegation tools as named calls. */
export const INLINE_BUILT_INS_LINE = BUILT_INS_LINE;
export const NL_DEPTH_LIMIT_BUILT_INS_LINE = (promptRevision() === '2026-11-22' ? 'Eval has iterateOn, transcript and decide; read_code shows how to use each. ' :
  'Eval has iterateOn, transcript, askBatch, compressOutput, decide and NatlangContext; read_code shows how to use each. ') +
  'This is the fifth ad hoc layer: make further judgments here or call an existing named function from a file.';
export const NL_DEPTH_LIMIT_SEARCH_BUILT_INS_LINE = promptRevision() === '2026-11-22' ? NL_DEPTH_LIMIT_BUILT_INS_LINE :
  'Eval has iterateOn, transcript, askBatch, compressOutput, decide, NatlangContext and search_code; read_code shows how to use each. ' +
  'This is the fifth ad hoc layer: make further judgments here or call an existing named function from a file.';
/**
 * What one call's opening message adds after its scope: the program's guidance, then the function-tools, folder and
 * nesting-limit paragraphs that apply to this call. The system prompt and tool list are the same for every call, so
 * every call's opening shares one cached prefix; this is the part that differs. The runtime and the rebuild of recorded
 * calls for training (native/serving-request.ts) both compose it here.
 */
export function callNotes(call: { guidance?: string; ownCode: boolean; allowAdHoc: boolean; rendering?: PromptRendering;
  folder?: { fileTools?: FileToolSurface; writable: boolean; withheld?: readonly string[] };
  /** The declared result type, when the result is a function (`(t: Ticket) => boolean`). */
  functionResult?: string }): string {
  const runtime = [call.ownCode ? FUNCTION_TOOLS_PROMPT : '',
    call.folder ? directoryReducerPrompt(call.folder.fileTools, call.allowAdHoc, call.folder.writable, call.folder.withheld) : '',
    call.allowAdHoc ? '' : NL_DEPTH_LIMIT_NOTICE].map(text => text.trim()).filter(Boolean).join('\n\n');
  const result = call.functionResult ? functionResultNote(call.functionResult) : '';
  if (result) return [call.guidance?.trim() ?? '', renderSystemPrompt(runtime, call.rendering), result].filter(Boolean).join('\n\n');
  return [call.guidance?.trim() ?? '', renderSystemPrompt(runtime, call.rendering)].filter(Boolean).join('\n\n');
}

/** A call's opening message with its notes (callNotes) as the last paragraph. */
export const withCallNotes = (opening: string, notes: string): string => notes ? `${opening}\n\n${notes}` : opening;

export const OPENING_THOUGHT = "I'll start by reading this call's arguments into the eval scope.";
export const FOLDER_THOUGHT = "Next I'll list the files in this call's folder.";
export const DIFF_CODE_DESCRIPTION = 'Show the changes made to functions of the program\'s codebase in this call.';

/**
 * The tool list from stable to variable (plans/semantic-fp/02 R0): LFM3's template writes the tools into the system turn
 * after the system prompt, so every engine's prefix cache and the learner's prefix tree share a call's tool block only up
 * to its first tool that differs. The tools every call has come first (STABLE_TOOLS), then the ones a run or a call
 * shape adds (escalate, the code-editing tools, the file tools), then return_result, whose value schema is the call's
 * declared result. Before 2026-11-23 (NATLANG_PROMPT_REVISION=2026-11-22) the file and code-editing tools sat between
 * eval and compact_history, so calls of different shapes parted right after read_page or read_code.
 */
export const STABLE_TOOLS = ['eval', 'compact_history'] as const;
const TOOL_RANK = (name: string): number => {
  const stable = (STABLE_TOOLS as readonly string[]).indexOf(name);
  return stable >= 0 ? stable : name === 'escalate' ? 10 : name === 'read_code' ? 11 :
    name === 'edit_code' || name === 'diff_code' ? 11.5 : name === 'read_page' ? 12.5 : name === 'return_result' ? 13 : 12;
};
export function orderedTools<T extends { function: { name: string } }>(tools: T[]): T[] {
  if (promptRevision() === '2026-11-22') return tools;
  return tools.map((tool, index) => ({ tool, index }))
    .sort((a, b) => TOOL_RANK(a.tool.function.name) - TOOL_RANK(b.tool.function.name) || a.index - b.index)
    .map(item => item.tool);
}

/** Assistant turns the model has taken, not counting the runtime's pre-filled scope calls. */
export function modelTurnsSoFar(messages: readonly Record<string, unknown>[]): number {
  return messages.filter(message => message.role === 'assistant' &&
    !((message.tool_calls as { id?: string }[] | undefined) ?? []).some(call => String(call.id).startsWith('scope_'))).length;
}

export type NativeModelDriver = ((request: ModelTurnRequest, signal?: AbortSignal, options?: ModelTurnOptions) => Promise<ModelTurn> | ModelTurn) & {
  /** Scripted host drivers may ask to route fixed answers by the actual native return contract. */
  readonly requiresResultContract?: boolean;
  /** Optional real scoring capability; a finite decision requires this or a separate configured decision model. */
  decide?: DecisionScorer;
  /** The backend continues a cut-off reply (`ModelTurnRequest.continue`; runtime.ts `ModelDriver`). */
  readonly continuesReplies?: boolean;
  /** The backend accepts inline OpenAI-compatible `image_url` content parts for `Image` values. */
  readonly images?: boolean;
  readonly supportsImages?: boolean;
  neuraleseRuntime?: () => Promise<NeuraleseRuntimeOptions | undefined> };

const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[],
  extraParameters?: Record<string, unknown>) => ({
  type: 'function', function: { name, description, parameters: { type: 'object', properties,
    required, additionalProperties: false, ...extraParameters } },
});

/** Render a compacted Neuralese view sentinel, preserving source_occurrence and propagating any untrusted provenance. */
function renderViewSentinel(session: NativeSession, view: string | NeuraleseRef, value: unknown): string {
  const id = typeof view === 'string' ? view : view.$neuralese.id;
  const sentinel = typeof view === 'string' ? neuraleseSentinel(view) : neuraleseRefSentinel(view);
  const source = session.runtime.untrusted.sourceOfNeuralese(id) ?? session.runtime.untrusted.findUntrustedSource(value);
  if (source !== undefined) session.runtime.untrusted.markNeuralese(id, source);
  return source !== undefined ? untrustedBlock(sentinel, source) : sentinel;
}

/**
 * The call's arguments as its caller gave them, as the opening eval's result shows them (read_inputs() returns
 * the same values in eval). A long value is cut off, and its name holds all of it; an argument the caller left out is undefined.
 * A call that cannot read its scope (`sealed`, a decision readout) receives complete values or an explicit error.
 * An actual native state of a complete argument may be accompanied by the existing shortened text supplement.
 */
export function inputsListing(session: NativeSession, views: Readonly<Record<string, string | NeuraleseRef>> = {}, sealed?: SealedValues): string {
  const lam = session.lam;
  if (lam.type.kind !== 'lambda') return '{}';
  session.markUntrusted();
  const root = lam.projectTransaction?.folder;
  return lam.type.params.fields.map(field => {
    const value = Object.hasOwn(lam.args, field.name) ? lam.args[field.name]! : undefined;
    const viewEntry = isNeuraleseRef(value) ? undefined : (views[field.name] ?? views[`arg:${field.name}`]);
    // A large value written as a view (the builtin view's Neuralese instance) shows the view; the variable holds the value itself.
    const text = () => {
      if (sealed && !viewEntry) {
        const pre = sealedRendered.get(sealed)?.get(`arg:${field.name}`);
        if (pre !== undefined) return pre;
      }
      return renderValue(value, { root, ...valueDisplay(session, sealed, 'arg', field.name, !!viewEntry),
        liveIdentity: session.runtime.displayLiveId, untrusted: session.runtime.untrusted, images: session.runtime.images });
    };
    // A sealed call sees the view's state and then the text as far as its budget allows (no variable to read the rest from).
    const viewShown = viewEntry ? renderViewSentinel(session, viewEntry, value) : undefined;
    const shown = viewShown ? viewShown + (sealed ? viewNote() + '\n' + text() : viewNote(field.name)) : text();
    const opening = value instanceof FileHandle && value.folder === root ? (() => {
      const stat = root!.listFiles().find(entry => entry.path === value.path);
      if (!stat || stat.bytes > 4000) return '  // Read this file with read_file or file.readText() before answering.';
      try { return `\n  // File contents:\n${JSON.stringify(new TextDecoder('utf-8', { fatal: true }).decode(root!.readBytesSync(value.path)))}`; }
      catch { return '  // Binary file: use file.readBytes() before answering.'; }
    })() : '';
    return listingLine(field.name, formatTypeScript(field.type) + (field.optional ? ' | undefined' : ''), shown) + opening;
  }).join('\n');
}

/**
 * Optional native compaction planning budgets, keyed `arg:NAME`, `capture:NAME` and `let:NAME`. The values share
 * `sealedValuesChars` by water-filling; this is a display/compaction heuristic, never a token-capacity measurement.
 * A sealed opening uses a budget only as the supplement to a real native state of that argument. Without such a
 * state, every value is rendered completely. Undefined for a call that can read its scope.
 */
export type SealedValues = ReadonlyMap<string, number>;
/** Pre-rendered complete literals from `sealedValues`, reused by `views`, `inputsListing` and `scopeReading` to avoid re-serializing. */
const sealedRendered = new WeakMap<SealedValues, ReadonlyMap<string, string>>();

export function sealedBudgets(items: readonly [string, unknown][], total: number,
  render: (value: unknown, budget: number, onIncomplete: () => void) => string): Map<string, number> {
  const out = new Map<string, number>();
  if (!Number.isFinite(total)) { for (const [key] of items) out.set(key, Infinity); return out; }
  const needs = items.map(([, value]) => {
    let incomplete = false;
    const text = render(value, total, () => { incomplete = true; });
    return incomplete ? Infinity : displayLengthWithSentinels(text);
  });
  let left = total, open = items.map((_, index) => index);
  while (open.length) {
    const share = Math.floor(left / open.length);
    const fit = open.filter(index => needs[index]! <= share);
    if (!fit.length) { for (const index of open) out.set(items[index]![0], Math.max(SCOPE_VALUE_CHARS, share)); break; }
    // A value that fits is shown as it rendered within the whole budget, i.e. whole.
    for (const index of fit) { out.set(items[index]![0], total); left -= needs[index]!; }
    open = open.filter(index => needs[index]! > share);
  }
  return out;
}

/** A paged tool scope, a complete sealed value, or a supplementary preview beside an actual native state. */
function valueDisplay(session: NativeSession, sealed: SealedValues | undefined, kind: 'arg' | 'capture' | 'let', name: string,
  represented = false): { holder?: string; budget: number; whole?: boolean; complete?: string } {
  return sealed ? represented ? { budget: sealed.get(`${kind}:${name}`) ?? scopeValueChars(session), whole: true } :
    { budget: Infinity, whole: true, complete: `${kind === 'arg' ? 'argument' : kind === 'let' ? 'local' : kind} ${name}` } :
    { holder: name, budget: scopeValueChars(session) };
}

/** One argument's line of the opening listing: its name, type and value as shown. */
export function listingLine(name: string, type: string, shown: string): string {
  return `${name}: ${type} = ${shown}`;
}

/** The folder handle API a directory reducer's eval sees, as TypeScript declarations. */
const FOLDER_DECLARATIONS = [
  'interface Entry { readonly name: string; readonly path: string; readonly relativePath: string; readonly parent: Folder | null; exists(): Promise<boolean>;',
  '  stat(): Promise<{ path: string, kind: "file" | "folder", bytes: number }>; remove(): Promise<void>;',
  '  /** Like mv: moveTo("done/") or moveTo(folder.dir("done")) moves into that folder; moveTo("done/a.md") renames. */',
  '  moveTo(destination: Folder | FileHandle | string): Promise<void>; }',
  'interface FileHandle extends Entry { readText(startLine?: number, endLine?: number): Promise<string>; readJson(): Promise<unknown>;',
  '  readBytes(): Promise<Uint8Array>; readImage(mimeType?: string): Promise<Image>; writeText(content: string): Promise<void>; writeJson(value: unknown): Promise<void>;',
  '  writeBytes(content: Uint8Array): Promise<void>; editText(find: string, replaceWith: string, fuzzy?: boolean): Promise<unknown>; }',
  'interface Folder extends Entry { file(path: string): FileHandle; dir(path: string): Folder; entries(pattern?: string): Promise<Entry[]>;',
  '  files(pattern?: string): Promise<FileHandle[]>; folders(pattern?: string): Promise<Folder[]>; diff(): Promise<unknown>;',
  '  /** Run a directory reducer on this folder and keep the file changes it commits. */',
  '  apply(reducer: Function, ...args: unknown[]): Promise<unknown>;',
  '  snapshot(): FolderSnapshot; at(sourceId:string):FolderSnapshot; propose<R>(reducer: Function, ...args: unknown[]): Promise<FolderProposal<R>>;',
  '  accept<R>(proposal: FolderProposal<R>): Promise<FolderSnapshot>; select(snapshot: FolderSnapshot): Promise<void>; }',
  'interface FolderSnapshot extends Folder {readonly digest:string;branch():Folder;}',
  'interface FolderProposal<R> {readonly folder:FolderSnapshot;readonly value:R;readonly baseRevision:number;readonly diff:unknown;}',
];

const DEFAULT_CONTEXT_TOKENS = 16384;

/**
 * The context budget when none is configured: the model's context window as its server reports it (a driver's
 * `contextWindow()`), less an eighth (at least 2048 tokens, at most half the window) for the reply;
 * DEFAULT_CONTEXT_TOKENS when unknown. A known small window must never acquire the larger unknown-window default.
 */
/** Tokens kept free between the estimated prompt and the reply limit once the window is known. */
const REPLY_MARGIN = 64;

/**
 * The prompt size and context window a server states when it refuses a request as longer than its context, for the
 * servers we run: llama.cpp (`exceed_context_size_error` with `n_prompt_tokens`, `n_ctx`) and vLLM ("maximum context
 * length is W tokens ... your prompt contains at least P input tokens", or "(P in the messages, C in the completion)").
 */
export function contextOverflow(message: string): { promptTokens: number; window: number | null } | undefined {
  const llama = /exceed_context_size_error[\s\S]*?"n_prompt_tokens":(\d+)/.exec(message);
  if (llama) {
    const window = /"n_ctx":(\d+)/.exec(message);
    return { promptTokens: Number(llama[1]), window: window ? Number(window[1]) : null };
  }
  const native = /prompt uses (\d+) positions, context is (\d+)/.exec(message);
  if (native) return { promptTokens: Number(native[1]), window: Number(native[2]) };
  const window = /maximum context length is (\d+) tokens/.exec(message);
  if (!window) return undefined;
  const prompt = /prompt contains at least (\d+) input tokens/.exec(message) ?? /\((\d+) in the messages/.exec(message) ??
    /request has (\d+) input tokens/.exec(message);
  return prompt ? { promptTokens: Number(prompt[1]), window: Number(window[1]) } : undefined;
}

export async function defaultContextBudget(driver: unknown): Promise<number> {
  const ask = (driver as { contextWindow?: unknown } | null)?.contextWindow;
  let window: unknown;
  try { window = typeof ask === 'function' ? await (ask as () => Promise<unknown>).call(driver) : undefined; } catch { window = undefined; }
  if (typeof window !== 'number' || !Number.isSafeInteger(window) || window <= 0) return DEFAULT_CONTEXT_TOKENS;
  const replyReserve = Math.min(Math.max(2048, Math.floor(window / 8)), Math.floor(window / 2));
  return window - replyReserve;
}

/**
 * Compaction: everything between the kept start (the opening, and the pinned note once there is one) and the latest
 * exchange (the last assistant turn and what followed it) leaves the conversation. It is all in transcript, and every
 * value the model stored is still in eval's scope. Returns how many messages were removed.
 */
export function collapseHistory(messages: Record<string, unknown>[], keptStart: number): number {
  let latest = messages.length - 1;
  while (latest >= keptStart && messages[latest]!.role !== 'assistant') latest--;
  if (latest <= keptStart) return 0;
  messages.splice(keptStart, latest - keptStart);
  return latest - keptStart;
}

/**
 * Build a crisp 1-line deterministic digest of the tool calls that `collapseHistory(messages, keptStart)`
 * is about to elide, so emergency auto-collapse or verbatim-duplicate `compact_history` notes never cause amnesia.
 */
export function summarizeElidedTurns(messages: readonly Record<string, unknown>[], keptStart: number, maxChars = 520): string | null {
  let latest = messages.length - 1;
  while (latest >= keptStart && messages[latest]!.role !== 'assistant') latest--;
  if (latest <= keptStart) return null;
  const toolOutcomeById = new Map<string, string>();
  for (let i = keptStart; i < latest; i++) {
    const m = messages[i]!;
    if (m.role === 'tool' && typeof m.tool_call_id === 'string' && typeof m.content === 'string') {
      const c = m.content.trim();
      const failed = /^(?:Loop detected:|(?:Range|Type|Reference|Syntax)?Error:|Refused |\d+:\d+\s+[a-z-]+:)/i.test(c)
        || /"exitCode"\s*:\s*[1-9]\d*/.test(c.slice(0, 120));
      toolOutcomeById.set(m.tool_call_id, failed ? 'ERR' : 'ok');
    }
  }
  const steps: string[] = [];
  let totalCalls = 0;
  for (let i = keptStart; i < latest; i++) {
    const m = messages[i]!;
    if (m.role !== 'assistant' || !Array.isArray(m.tool_calls)) continue;
    for (const rawCall of m.tool_calls as Record<string, unknown>[]) {
      const fn = rawCall?.function as { name?: unknown; arguments?: unknown } | undefined;
      const name = typeof fn?.name === 'string' ? fn.name : '';
      if (!name || name === 'compact_history') continue;
      totalCalls++;
      let argSummary = '';
      if (typeof fn?.arguments === 'string') {
        try {
          const parsed = JSON.parse(fn.arguments) as Record<string, unknown>;
          if (name === 'eval' && typeof parsed.code === 'string') {
            const firstLine = parsed.code.split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('//')) ?? '';
            argSummary = firstLine.slice(0, 44);
          } else if (name === 'bash' && typeof parsed.command === 'string') {
            argSummary = parsed.command.replace(/\s+/g, ' ').trim().slice(0, 44);
          } else if (typeof parsed.path === 'string') {
            argSummary = parsed.path.slice(0, 44);
          } else {
            const firstVal = Object.values(parsed).find(v => typeof v === 'string' || typeof v === 'number');
            if (firstVal !== undefined) argSummary = String(firstVal).replace(/\s+/g, ' ').trim().slice(0, 36);
          }
        } catch { /* ignore unparseable args */ }
      }
      const id = typeof rawCall?.id === 'string' ? rawCall.id : '';
      const status = id && toolOutcomeById.get(id) === 'ERR' ? ':ERR' : '';
      const label = `${name}(${argSummary.replace(/[\r\n]/g, ' ')})${status}`;
      steps.push(label);
    }
  }
  if (!steps.length) return null;
  const collapsed: string[] = [];
  for (const step of steps) {
    const prev = collapsed.at(-1);
    if (prev === step) {
      collapsed[collapsed.length - 1] = `${step} x2`;
    } else if (prev && prev.startsWith(`${step} x`)) {
      const n = Number(prev.slice(step.length + 2)) || 2;
      collapsed[collapsed.length - 1] = `${step} x${n + 1}`;
    } else {
      collapsed.push(step);
    }
  }
  const tail = collapsed.slice(-8);
  let body = tail.join('; ');
  if (body.length > maxChars) body = '…' + body.slice(-(maxChars - 1));
  return `[Elided actions digest (${totalCalls} calls): ${body}]`;
}

function normalizeCompactionNoteForCompare(note: string): string {
  return note.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!?\s]+$/, '');
}

function isNearDuplicateCompactionNote(prevRaw: string, nextRaw: string): boolean {
  const prev = normalizeCompactionNoteForCompare(prevRaw);
  const next = normalizeCompactionNoteForCompare(nextRaw);
  if (!prev || !next) return false;
  if (prev === next) return true;
  const maxLen = Math.max(prev.length, next.length);
  if (Math.abs(prev.length - next.length) / maxLen > 0.12) return false;
  const prevWords = new Set(prev.match(/[a-z0-9_]+/g) ?? []);
  const nextWords = new Set(next.match(/[a-z0-9_]+/g) ?? []);
  if (prevWords.size < 12 || nextWords.size < 12) return false;
  let inter = 0;
  for (const w of prevWords) if (nextWords.has(w)) inter++;
  const union = prevWords.size + nextWords.size - inter;
  return union > 0 && inter / union >= 0.9;
}


/** NATLANG_TUPLE_SCHEMA=prefix-items: an optional-tail tuple's schema as one prefixItems schema (before 2026-11-23). */
const tupleSchemaPrefixItems = (): boolean =>
  typeof process !== 'undefined' && (process.env.NATLANG_TUPLE_SCHEMA ?? '').trim() === 'prefix-items';

export function schemaOf(type: Type, env: TypeEnv, depth = 0): Record<string, unknown> {
  if (depth > 5) return {};
  const resolved = env.resolve(type);
  if (resolved.kind === 'refined' || resolved.kind === 'untrusted') return schemaOf(resolved.base, env, depth);
  if (resolved.kind === 'prim' && resolved.name === 'unknown') return {};
  if (resolved.kind === 'prim') return { type: { string: 'string', Blob: 'string', number: 'number',
    boolean: 'boolean', null: 'null', Folder: 'object', FileHandle: 'object', Image: 'object' }[resolved.name as Exclude<typeof resolved.name, 'unknown'>],
    ...(['Folder', 'FileHandle'].includes(resolved.name) ? { 'x-natlang': `${resolved.name.toLowerCase()}-handle` } :
      resolved.name === 'Image' ? { 'x-natlang': 'image' } : {}) };
  if (resolved.kind === 'lit') return { const: resolved.value };
  if (resolved.kind === 'union') return resolved.members.every(part => env.resolve(part).kind === 'lit') ?
    { enum: resolved.members.map(part => (env.resolve(part) as Extract<Type, { kind: 'lit' }>).value) } :
    { anyOf: resolved.members.map(part => schemaOf(part, env, depth + 1)) };
  if (resolved.kind === 'list') return { type: 'array', items: schemaOf(resolved.element, env, depth + 1) };
  if (resolved.kind === 'tuple') {
    const elements = resolved.elements.map(element => schemaOf(element, env, depth + 1));
    const minItems = resolved.minLength ?? elements.length;
    const exact = (length: number) => length === 0
      ? { type: 'array', minItems: 0, maxItems: 0 }
      : { type: 'array', prefixItems: elements.slice(0, length), minItems: length, maxItems: length };
    // An optional tail is one exact-length tuple per admitted length (docs/ENGINE_PARITY.md "Result schemas: tuples"):
    // llama.cpp's grammar (the managed server and the page) writes every prefixItems element and ignores minItems, so
    // `[A, B?]` as one prefixItems schema forced B. NATLANG_TUPLE_SCHEMA=prefix-items keeps that one schema.
    if (minItems === elements.length || tupleSchemaPrefixItems())
      return { ...exact(elements.length), minItems };
    return { anyOf: Array.from({ length: elements.length - minItems + 1 }, (_, index) => exact(minItems + index)) };
  }
  if (resolved.kind === 'dict') return { type: 'object', additionalProperties: schemaOf(resolved.element, env, depth + 1) };
  if (resolved.kind === 'record') return { type: 'object',
    properties: Object.fromEntries(resolved.fields.map(field => [field.name, schemaOf(field.type, env, depth + 1)])),
    required: resolved.fields.filter(field => !field.optional).map(field => field.name), additionalProperties: false };
  return {};
}

/** Whether `type` has a clean JSON Schema representation suitable for `response_format` constrained decoding. */
export function isJsonSchemaType(type: Type, env: TypeEnv, depth = 0): boolean {
  if (depth > 5) return false;
  let resolved: Type;
  try { resolved = env.resolve(type); } catch { return false; }
  switch (resolved.kind) {
    case 'refined':
    case 'untrusted':
      return isJsonSchemaType(resolved.base, env, depth);
    case 'prim':
      return resolved.name === 'string' || resolved.name === 'number' || resolved.name === 'boolean' || resolved.name === 'null' || resolved.name === 'Blob';
    case 'lit':
      return true;
    case 'union':
      return resolved.members.length > 0 && resolved.members.every(member => isJsonSchemaType(member, env, depth + 1));
    case 'list':
    case 'dict':
      return isJsonSchemaType(resolved.element, env, depth + 1);
    case 'tuple':
      return resolved.elements.every(element => isJsonSchemaType(element, env, depth + 1));
    case 'record':
      return resolved.fields.every(field => isJsonSchemaType(field.type, env, depth + 1));
    default:
      return false;
  }
}

/** Build an OpenAI/llama.cpp/SGLang `response_format` JSON Schema payload from a Natlang type, reusing `schemaOf`. */
export function jsonSchemaResponseFormat(type: Type, env: TypeEnv, name = 'natlang_result'): ResponseFormatJsonSchema | undefined {
  if (!isJsonSchemaType(type, env)) return undefined;
  const schema = schemaOf(type, env);
  if (!Object.keys(schema).length) return undefined;
  const safeName = name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'natlang_result';
  return { type: 'json_schema', json_schema: { name: safeName, strict: true, schema } };
}

function pythonJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(pythonJson).join(', ')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${pythonJson(item)}`).join(', ')}}`;
  return JSON.stringify(value);
}

/** Model-visible TypeScript for a semantic alias; retain its authored documentation and unsupported host syntax. */
function modelTypeSource(text: string): string {
  if (!text.includes('=>')) return text;
  try {
    const doc = /^(\/\*\*[^]*?\*\/)\s*/.exec(text);
    return (doc?.[0] ?? '') + formatTypeScript(parseTypeCached(text));
  } catch { return text; }
}

function referencedTypeAliases(signatures: string[], definitions: Record<string, string>,
  declarations: Record<string, string> = {}, transitive = true, semantic = true): string[] {
  const found = new Set<string>();
  const visit = (text: string): void => {
    for (const name of Object.keys(definitions)) {
      if (found.has(name) || !new RegExp(`\\b${name}\\b`).test(text)) continue;
      found.add(name);
      if (transitive) visit(declarations[name] ?? definitions[name]!);
    }
  };
  for (const signature of signatures) visit(signature);
  // A class or method-bearing interface is shown as its TypeScript declaration, not its live-value alias. An alias's own
  // doc comment (type-aliases.ts keeps it at the head of the definition) goes above it, as it is written in types.ts.
  return [...found].map(name => declarations[name] ?? aliasDeclaration(name, semantic ? modelTypeSource(definitions[name]!) : definitions[name]!));
}

/** A wide or deeply composed scope can exhaust the model context before its first action. */
function largeCallableScope(codebase: Readonly<Record<string, unknown>>): boolean {
  const pending = Object.values(codebase) as Record<string, unknown>[];
  let remaining = 96;
  while (pending.length) {
    const item = pending.pop()!;
    remaining -= 1 + Object.keys(item.exports ?? {}).length;
    if (remaining < 0) return true;
    for (const child of Object.values(item.codebase ?? {}) as Record<string, unknown>[]) pending.push(child);
  }
  return false;
}

/**
 * The one way a value is shown to the model: a TypeScript literal cut at item and field boundaries when it is long
 * (scopeExpression), or a preview when it has no literal form (live values). `holder` is where all of it is.
 */
export function renderValue(value: Value | unknown, options: { holder?: string; budget?: number; root?: Folder; liveIdentity?: (value: object) => number;
  /** Where untrusted text came from; a string it knows is shown as a quoted data block. */ untrusted?: UntrustedRegistry;
  /** Per-session image registry backing compact inline image sentinels (`\uE004nzi1_...\uE005`). */ images?: ImageRegistry;
  /** Whole-value data access, including native supplements: use intrinsic contents; only the budget cuts fields. */ whole?: boolean;
  /** Require a complete literal; the label names the input in a representation error. */ complete?: string;
  /** Structural callbacks for optional native compaction planning, never scans of the resulting text. */
  onIncomplete?: () => void; onNonJson?: () => void } = {}): string {
  if (value === undefined) { options.onNonJson?.(); return 'undefined'; }
  const requested = options.complete ? Infinity : options.budget ?? SHOWN_CHARS;
  const budget = Number.isFinite(requested) ? Math.max(0, requested) : Infinity;
  const state: ValueRenderState = { nodes: 0, depth: 0, untrusted: options.untrusted, images: options.images,
    whole: options.whole, complete: options.complete, onIncomplete: options.onIncomplete, onNonJson: options.onNonJson };
  // Tool-loop previews stay bounded; sealed readouts require the complete literal or an explicit error.
  const expression = scopeExpression(value, options.root, options.holder, budget, state);
  if (expression !== undefined) return expression;
  if (options.complete) throw decisionInputError(options.complete, 'has no complete literal or registered payload representation');
  options.onIncomplete?.();
  return previewValue(value as Value, options.holder, options.liveIdentity, options.images, options.untrusted);
}

type ValueRenderState = { nodes: number; depth: number; untrusted?: UntrustedRegistry; images?: ImageRegistry; whole?: boolean;
  complete?: string; ancestors?: Set<object>; onIncomplete?: () => void; onNonJson?: () => void };
function incompleteValue(what: string, state: ValueRenderState, holder?: string): string {
  state.onIncomplete?.();
  if (state.complete) throw decisionInputError(state.complete, what);
  return cutNote(what, { holder });
}

/** A sequence literal cannot silently omit sparse slots or extra/accessor properties. */
function requireLiteralSequence(value: object, count: number, label: string): void {
  let entries = 0;
  for (const key of requireDataProperties(value, label, undefined, Array.isArray(value) ? ['length'] : [])) {
    if (key === 'length' && Array.isArray(value)) continue;
    if (typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= count)
      throw decisionInputError(label, 'contains sequence properties that its literal would omit');
    entries++;
  }
  if (entries !== count) throw decisionInputError(label, 'contains sparse array holes that its literal would change');
}

/** JSON source for an optional native compactor only when JSON preserves the complete argument. */
export function completeJsonValue(value: unknown, label: string): string | undefined {
  let lossless = true;
  renderValue(value, { complete: label, whole: true, onNonJson: () => { lossless = false; } });
  if (!lossless) return undefined;
  try { return JSON.stringify(value); } catch { return undefined; }
}

/** Native coefficient artifacts act on model weights and stay out of the text-space scope. */
const isAdapterValue = isNativeAdapterRef;
function adapterCells(lam: { captures?: Record<string, { get(): unknown }> }): { id: string; scale: number }[] {
  const out: { id: string; scale: number }[] = [];
  for (const cell of Object.values(lam.captures ?? {})) {
    let value: unknown;
    try { value = cell.get(); } catch { continue; }
    if (isAdapterValue(value)) out.push({ id: value.$nativeAdapter.id, scale: 1 });
  }
  return out;
}
const capturedValue = (cell: { get(): unknown; name?: string }, complete = false) => {
  try { return cell.get(); }
  catch { if (complete) throw decisionInputError(`capture ${cell.name ?? '(unnamed)'}`, 'cannot be read'); return undefined; }
};

/** A short preview of a value that has no literal form; `holder` names where all of it is (see cutoff.ts). */
function previewValue(value: Value, holder?: string, identity?: (value: object) => number, images?: ImageRegistry, untrusted?: UntrustedRegistry): string {
  if (isNeuraleseRef(value)) {
    const sentinel = neuraleseRefSentinel(value);
    const source = untrusted?.sourceOfNeuralese(value);
    return source !== undefined ? untrustedBlock(sentinel, source) : sentinel;
  }
  if (isImageValue(value)) return imageSentinel(value, images);
  if (isLive(value)) return livePreview(value as object, identity);
  if (typeof value === 'string') {
    const text = value.trimEnd(), lines = text.split('\n');
    if (text.length > 400 || lines.length > 8)
      return `${JSON.stringify(lines[0]!.slice(0, 80))} ${cutNote(`cut off: ${text.length - Math.min(80, lines[0]!.length)} of ${text.length} characters not shown`, { holder })}`;
    return lines.length > 1 ? '\n' + lines.map(line => `      | ${line}`).join('\n') : JSON.stringify(text);
  }
  if (Array.isArray(value)) {
    const head = value.slice(0, 3).map(item => previewValue(item, undefined, identity, images, untrusted)).join(', ');
    return `[${head}${value.length > 3 ? `, ${cutNote(`cut off: ${value.length - 3} of ${value.length} items not shown`, { holder })}` : ''}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    const head = entries.slice(0, 6).map(([key, item]) => `${key}: ${previewValue(item, undefined, identity, images, untrusted)}`).join(', ');
    return `{ ${head}${entries.length > 6 ? `, ${cutNote(`cut off: ${entries.length - 6} of ${entries.length} fields not shown`, { holder })}` : ''} }`;
  }
  if (value === null) return 'null';
  return String(value);
}

/** Bounded preview of a live host value: type, stable identity, and a short observation. */
export function livePreview(value: object, identity: (value: object) => number = liveId): string {
  const label = liveLabel(value), id = identity(value);
  let detail = '';
  try {
    const tag = Object.prototype.toString.call(value);
    if (tag === '[object Date]') detail = ` ${(value as Date).toISOString()}`;
    else if (tag === '[object Map]' || tag === '[object Set]') detail = ` size ${(value as Map<unknown, unknown>).size}`;
    else if (typeof value === 'function') detail = (value as Function).length ? ` (${(value as Function).length} parameters)` : '';
    // A class that says what its instances are is shown by that instead of its fields.
    else if (typeof (value as { toString?: unknown }).toString === 'function' &&
        (value as { toString: unknown }).toString !== Object.prototype.toString) detail = `: ${String(value)}`;
    else {
      const keys = Object.keys(value).slice(0, 6);
      if (keys.length) detail = ` { ${keys.join(', ')}${Object.keys(value).length > 6 ? ', …' : ''} }`;
    }
  } catch { /* an exotic object may refuse inspection */ }
  return `[${label} #${id}${detail}; live value, use it in eval]`;
}

const isPlainRecord = (value: object) => Object.prototype.toString.call(value) === '[object Object]' &&
  (Object.getPrototypeOf(value) === null || Object.getPrototypeOf(Object.getPrototypeOf(value)) === null);

/**
 * TypeScript that evaluates to a scope value: a literal for data, `folder.file(...)` for a handle into the
 * reducer's folder, `new Date(...)`/`new Map(...)`/`new Set(...)`/`new Uint8Array(...)` for those built-ins.
 * A value beyond the budget is cut off with a note saying `holder` (the variable) holds the complete value; a value whose
 * whole literal is small (SMALL_VALUE_CHARS) is never cut.
 * Undefined when no expression produces the value (an opaque host object).
 */
function scopeExpression(value: unknown, root: Folder | undefined, holder?: string, budget = SHOWN_CHARS,
  state: ValueRenderState = { nodes: 0, depth: 0 }): string | undefined {
  if (++state.nodes > 8192 || state.depth >= 64)
    return incompleteValue(state.complete ? 'exceeds the inspection limit (8192 nodes or depth 64)' : 'inspection limit reached', state, holder);
  const tracked = value !== null && typeof value === 'object';
  if (tracked) {
    const ancestors = state.ancestors ??= new Set<object>();
    if (ancestors.has(value)) return incompleteValue('contains a cycle', state, holder);
    ancestors.add(value);
  }
  // Complete inputs and their optional native supplements describe intrinsic data, not overridden views.
  const intrinsic = !!state.complete || !!state.whole;
  // A small value is shown whole, whatever share of the budget is left for it.
  if (budget < SMALL_VALUE_CHARS && literalFits(value, SMALL_VALUE_CHARS, intrinsic)) budget = SMALL_VALUE_CHARS;
  state.depth++;
  try {
  const sequence = <T,>(items: Iterable<T>, count: number, open: string, close: string, noun: string,
    render: (item: T, left: number) => string | undefined) => {
    const shown: string[] = [];
    let used = 0;
    for (const item of items) {
      if (used >= budget || state.nodes >= 8192) break;
      const text = render(item, budget - used);
      if (text === undefined) return undefined;
      shown.push(text); used += displayLengthWithSentinels(text) + 2;
    }
    if (shown.length === count) return `${open}${shown.join(', ')}${close}`;
    const reason = state.complete && state.nodes >= 8192 ? 'exceeds the inspection limit (8192 nodes)' :
      `cut off: ${count - shown.length} of ${count} ${noun} not shown`;
    return `${open}${shown.join(', ')}${shown.length ? ', ' : ''}${incompleteValue(reason, state, holder)}${close}`;
  };
  if (value === null || typeof value === 'boolean') return String(value);
  if (value === undefined) { state.onNonJson?.(); return state.complete ? 'undefined' : undefined; }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) state.onNonJson?.();
    return state.complete && Object.is(value, -0) ? '-0' : Number.isFinite(value) ? JSON.stringify(value) : String(value);
  }
  if (typeof value === 'string') {
    // Text from outside the program is data: a labelled block, never a bare literal (native/untrusted.ts).
    const source = state.untrusted?.sourceOf(value);
    if (source !== undefined) {
      if (value.length <= Math.max(16, budget)) return untrustedBlock(value, source);
      return `${untrustedBlock(value.slice(0, Math.max(0, budget)), source)}${incompleteValue(`cut off: ${value.length - Math.max(0, budget)} of ${value.length} characters not shown`, state, holder)}`;
    }
    // Long record keys can exhaust the preview budget before their values.
    // Preserve tiny labels such as "0"/"1" rather than showing an empty string
    // with a truncation note; the literal is shorter than that note anyway.
    if (value.length <= Math.max(16, budget)) return JSON.stringify(value);
    return `${JSON.stringify(value.slice(0, Math.max(0, budget)))} ${incompleteValue(`cut off: ${value.length - Math.max(0, budget)} of ${value.length} characters not shown`, state, holder)}`;
  }
  if (typeof value !== 'object') { state.onNonJson?.(); return undefined; }
  if (value instanceof FileHandle || value instanceof FolderHandle) {
    state.onNonJson?.();
    if (state.complete) throw decisionInputError(state.complete, 'contains a file or folder handle that requires tools');
    if (!root || value.folder !== root) return undefined;
    return value instanceof FileHandle ? `folder.file(${JSON.stringify(value.path)})` : value.path ? `folder.dir(${JSON.stringify(value.path)})` : 'folder';
  }
  const tag = Object.prototype.toString.call(value);
  if (!Array.isArray(value) && !isPlainRecord(value) || 'toJSON' in value) state.onNonJson?.();
  if (state.complete && ['[object Date]', '[object Map]', '[object Set]'].includes(tag) && Object.keys(value).length)
    throw decisionInputError(state.complete, 'contains extra properties on a built-in value that its literal would omit');
  if (tag === '[object Date]') {
    if (state.complete && !Number.isFinite(Date.prototype.getTime.call(value))) throw decisionInputError(state.complete, 'contains an invalid Date');
    return `new Date(${JSON.stringify(intrinsic ? Date.prototype.toISOString.call(value) : (value as Date).toISOString())})`;
  }
  if (tag === '[object Uint8Array]') {
    const count: number = intrinsic ? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'length')!.get!.call(value) :
      (value as Uint8Array).length;
    if (state.complete) requireLiteralSequence(value, count, state.complete);
    return sequence(intrinsic ? Uint8Array.prototype.values.call(value as Uint8Array) : value as Uint8Array, count,
      'new Uint8Array([', '])', 'bytes', item => {
      if (state.complete && ++state.nodes > 8192) return incompleteValue('exceeds the inspection limit (8192 nodes)', state, holder);
      return String(item);
    });
  }
  if (tag === '[object Set]') {
    const count: number = intrinsic ? Object.getOwnPropertyDescriptor(Set.prototype, 'size')!.get!.call(value) : (value as Set<unknown>).size;
    return sequence(intrinsic ? Set.prototype.values.call(value as Set<unknown>) : value as Set<unknown>, count, 'new Set([', '])', 'members',
      (item, left) => scopeExpression(item, root, holder, left, state));
  }
  if (tag === '[object Map]') {
    const count: number = intrinsic ? Object.getOwnPropertyDescriptor(Map.prototype, 'size')!.get!.call(value) : (value as Map<unknown, unknown>).size;
    return sequence(intrinsic ? Map.prototype.entries.call(value as Map<unknown, unknown>) : value as Map<unknown, unknown>, count,
      'new Map([', '])', 'entries', ([key, item], left) => {
      const keyText = scopeExpression(key, root, holder, left, state);
      const itemText = keyText === undefined ? undefined : scopeExpression(item, root, holder, left - displayLengthWithSentinels(keyText), state);
      return itemText === undefined ? undefined : `[${keyText}, ${itemText}]`;
    });
  }
  if (Array.isArray(value)) {
    if (state.complete) requireLiteralSequence(value, value.length, state.complete);
    // An item's own cut-offs name the item (`rows[2].text`), which is where all of that part is.
    let index = 0;
    return sequence(intrinsic ? Array.prototype.values.call(value) : value, value.length, '[', ']', 'items', (item, left) =>
      scopeExpression(item, root, holder ? `${holder}[${index++}]` : undefined, left, state));
  }
  // A soft value is shown as its literal: the model reads the block itself (the transport sends it as a part).
  if (isNeuraleseRef(value)) {
    if (state.complete) requireCompleteNativeRef(value, state.complete);
    state.onNonJson?.();
    const sentinel = neuraleseRefSentinel(value);
    const source = state.untrusted?.sourceOfNeuralese(value);
    return source !== undefined ? untrustedBlock(sentinel, source) : sentinel;
  }
  // A binary Image value is shown inline via its compact sentinel: encodeMessages expands it into an image_url part.
  if (isImageValue(value)) {
    if (state.complete) requireCompleteImageValue(value, state.complete);
    state.onNonJson?.(); return imageSentinel(value, state.images);
  }
  const isRecordLike = isPlainRecord(value) || (!!state.complete && tag === '[object Object]');
  if (!isRecordLike) return undefined;
  if (state.complete) {
    requirePlainRecordPrototype(value, state.complete);
    requireDataProperties(value, state.complete);
  }
  const entries: [string, unknown][] = [];
  let fieldCount = 0;
  for (const key in value) if (Object.hasOwn(value, key)) {
    if (entries.length < (Number.isFinite(budget) && !state.whole ? 24 : 8192)) entries.push([key, (value as Record<string, unknown>)[key]]);
    fieldCount++;
  }
  // Give ordinary argument records an overview, rather than allowing a large first field
  // to hide every later field. Tiny nested records show their keys and a precise holder.
  if (Number.isFinite(budget) && budget < 128 && entries.length > 2)
    return `{ ${incompleteValue('fields: '+entries.map(([key])=>key).join(', ')+(fieldCount>entries.length?', …':'')+'; values not shown', state, holder)} }`;
  const visible = entries;
  const overhead = visible.reduce((sum,[key])=>sum+key.length+4,0);
  const available = budget - overhead;
  const fields = visible.map(([key,item])=>{
    const identifier=/^[A-Za-z_$][\w$]*$/.test(key);
    return { label: identifier?key:JSON.stringify(key), item,
      holder: holder?(identifier?holder+'.'+key:holder+'['+JSON.stringify(key)+']'):undefined };
  });
  // Field budgets by water-filling: a field whose whole literal fits in an even share keeps it, and what it leaves
  // goes to the longer fields, so a record that fits is shown whole and a long field cannot hide the short ones.
  const budgets = fields.map(()=>budget);
  if (Number.isFinite(budget)) {
    const probe = { nodes: state.nodes, depth: state.depth, untrusted: state.untrusted, images: state.images, whole: state.whole,
      ...(state.ancestors ? { ancestors: new Set(state.ancestors) } : {}) };
    const needs = fields.map(field=>{
      const text=scopeExpression(field.item,root,field.holder,Math.max(0,available),probe);
      return text===undefined?0:displayLengthWithSentinels(text);
    });
    let left = Math.max(0, available), open = fields.map((_,i)=>i);
    for (let settled = true; open.length; ) {
      settled = true;
      const share = Math.floor(left / open.length);
      for (const i of [...open]) if (needs[i]! <= share) { budgets[i] = needs[i]!; left -= needs[i]!; open = open.filter(j=>j!==i); settled = false; }
      if (settled) { for (const i of open) budgets[i] = Math.max(0, Math.floor(left / open.length)); break; }
    }
  }
  const shown:string[]=[];
  for(const [index,field] of fields.entries()){
    const text=scopeExpression(field.item,root,field.holder,budgets[index]!,state);
    if(text===undefined)return undefined;
    shown.push(field.label+': '+text);
  }
  if(visible.length<fieldCount)shown.push(incompleteValue('cut off: '+(fieldCount-visible.length)+' of '+fieldCount+' fields not shown',state,holder));
  return '{ '+shown.join(', ')+' }';
  } finally { state.depth--; if (tracked) state.ancestors!.delete(value as object); }
}

/** What a reply without a tool call is told when a complete result is staged: it is sent with return_result. */
const STAGED_ANSWER = 'A complete typed result is staged. Call return_result with {status: "success"} and omit value to return that exact result.';

/** The native model loop. Program state stays in NativeSession, never in the model history. */
/** Shared routing predicate: a finite readout cannot execute tools or inspect live capabilities. */
export function pureDecisionValues(values: readonly unknown[]): boolean {
    const seen = new Set<unknown>();
    const hasLiveOrHandle = (value: unknown, depth: number): boolean => {
      if (value === null || value === undefined || typeof value !== 'object' && typeof value !== 'function') return false;
      if (isNeuraleseRef(value) || isNativeAdapterRef(value) || isImageValue(value)) return false;
      if (typeof value === 'function' || value instanceof FileHandle || value instanceof FolderHandle || isLive(value)) return true;
      // Also guard Folder instances (non-plain objects whose constructor is Folder)
      const proto = Object.getPrototypeOf(value);
      if (!Array.isArray(value) && proto !== null && proto !== Object.prototype) return true;
      if (depth > 8 || seen.has(value)) return false;
      seen.add(value);
      if (Array.isArray(value)) return value.some(item => hasLiveOrHandle(item, depth + 1));
      for (const item of Object.values(value as Record<string, unknown>)) {
        if (hasLiveOrHandle(item, depth + 1)) return true;
      }
      return false;
    };
    return values.every(value => isAdapterValue(value) || !hasLiveOrHandle(value, 0));
}

export class NativeToolAgent {
  readonly proposals: Record<string, unknown>[] = [];
  constructor(readonly driver: NativeModelDriver,
    readonly options: { maxTurns?: number; maxTokens?: number; turnTokens?: number;
      actor?: { id: string; revision: string | null };
      fallbacks?: { name: string; id: string; revision?: string; driver: NativeModelDriver;
        promptRendering?: PromptRendering; temperature?: number; turnTokens?: number; contextTokens?: number | null;
        guidance?: boolean | { repeat?: number; syntax?: boolean; retries?: number; tools?: string[] } }[];
      modelBudget?: ModelBudget;
      temperature?: number; maxSeconds?: number; promptRendering?: PromptRendering; systemPrompt?: string | (() => string);
      /** Stored program guidance: one binding, or a scoped set from which each call imports its function's binding,
       * else the program-wide one (guidance/program.ts guidanceForCall). */
      programGuidance?: ProgramGuidance; authoredTextGuidance?: AuthoredTextGuidance;
      maxFailureRepairs?: number;
      /** The readout's system prompt (default DECISION_SYSTEM_PROMPT). */
      decisionSystemPrompt?: () => string;
      /** Text for this call only (an iteration predicate's prompt, a retry's guidance): part of the call's notes in its
       * opening message (callNotes), so the system prompt stays the same for every call. */
      callAddendum?: string;
      /** Which finite-typed calls answer by decision readout (native/decision.ts); default `declared`. */
      decisionReadout?: 'declared' | 'finite-returns';
      /** How an ordinary finite call answers when scoring is unavailable: `'json'` (default) or `'tool-loop'`. */
      decisionGeneration?: 'json' | 'tool-loop';
      /** True when the caller explicitly requested scored probabilities (`decide()`), forbidding generative fallback. */
      requireScoredDecision?: boolean;
      decisionOpening?: 'compact' | 'legacy';
      /** Reasoning samples per `readout: decision` call (native/decision.ts `decisionSamples`; default
       * DECISION_SAMPLES, `NATLANG_DECISION_SAMPLES`); 0 reads every decision out without reasoning, as `readout: instant`. */
      decisionSamples?: number;
      /**
       * Guided generation on natlang's own servers (reference and llama.cpp fork; others never receive it): the reply
       * opens a tool call when one is required, call names are checked, and eval code is checked line by line for
       * repetition and TypeScript syntax, with rejected lines rolled back and resampled. `true` or settings
       * (`{ repeat?, syntax?, retries?, tools? }`); off by default.
       */
      guidance?: boolean | { repeat?: number; syntax?: boolean; retries?: number; tools?: string[] };
      /** Constrain `readout: json` replies with JSON-Schema `response_format` (default true). Set `false` to opt out. */
      structuredGrammar?: boolean;
      /**
       * In-run training guidance (native/training-guidance.ts): each consumer call's first model turn selects the facts it
       * may see and has `writeGuidance` write them as Neuralese, in-process; its turns then carry the guidance request,
       * and the policy calls' own turns carry their policy identity. Collection only, on a native-state server.
       */
      trainingGuidance?: TrainingGuidance;
      /** The file tools a directory reducer offers (prompt.ts FileToolSurface; default all). */
      fileTools?: FileToolSurface;
      /** Optional host-supplied native tools (e.g. sandboxed `bash`, `read_file`, `write_file`, `list_files`). */
      hostTools?: readonly HostTool[];
      /**
       * Checks `Is<T, P>` slots of the call's result before it is accepted (native/refinement.ts). A failure goes back
       * to the model as a tool error within the repair budget; past it the call fails with the refinement's code.
       */
      refinement?: { checker: RefinementChecker; judge?: RefinementJudge; escalation?: RefinementJudge;
        /** Optional host-owned return obligation, checked with the same repair feedback as refined slots. */
        returnGuard?: (runId: string) => Promise<RefinementFailure[]> };
      /** Tensor store and write port for soft values (S0 §3). */
      neuralese?: NeuraleseRuntimeOptions;
      /**
       * How values the runtime would cut off are shown (a pluggable part, runtime/pluggable.ts): `crisp` keeps the text
       * cut; `nl` also shows the learned Neuralese operator's state of the whole value (cut-off tool outputs and
       * argument listings) and carries a compacted history state with `compact_history` notes, when the driver reads
       * Neuralese and `neuralese.capture` is configured. Defaults to `'nl'` automatically whenever `neuralese.capture`
       * is present and `supportsNeuralese(driver)` is true (`NATLANG_NEURALESE_COMPACTION=crisp` or `compaction: 'crisp'` opts out).
       */
      compaction?: PluggableSetting;
      /**
       * Optional character cap for learned compaction (`compaction` resolving to `nl` or `shadow`; env
       * `NATLANG_NEURALESE_COMPACTION_CHARS`). When unset, learned compaction uses `shownCharsFor(contextTokens)` so
       * values that fit in the call's context page are not prematurely cut.
       */
      compactionChars?: number;
      /** Program guidance states: `call` (default) primes them at their real position, `text` writes them from text alone. */
      guidancePriming?: 'call' | 'text';
      /** Share in `[0, 1]` of ordinary calls whose plain-text function instructions are primed into soft native states
       * via `native.init-body` (default 0, or env `NATLANG_SOFT_INSTRUCTION_SHARE`). */
      softInstructionShare?: number;
      /** Calibrated single-pass `readout: decision` settlement policy (`plans/NATLANG_COMPILER.md` §6.1 & `MODERN_DECISION_HEAD_20261129.md`). */
      compiledDecision?: import('../adaptation/weights/manifest.js').DecisionCalibration;
      /** Prefix-shared `branch@N` search with crisp-first + StepVerifierHead ranking (`plans/NATLANG_COMPILER.md` §6.2).
       * The kept turn is a selection over samples, not one policy sample: never set it for on-policy collection. */
      branchSearch?: BranchSearchOptions;
      /** Hoist deterministic structural return-type directives into the call's opening notes on pass 1 (§6.4; default true, opt out via `hoistContracts: false` or `NATLANG_HOIST_CONTRACTS=0`). */
      hoistContracts?: boolean;
      /**
       * Receives the deltas of the call's model turns as they stream (plans/STREAMING.md §1.6), with the turn's number
       * (as its `model_request` trace events give it). A turn taken again after a failed request first gets a `reset`.
       * Without it the driver is called with no turn options.
       */
      onDelta?: (turn: number, delta: ModelTurnDelta) => void;
      /**
       * Context budget in prompt tokens (default 16384; null never compacts). Past three quarters of it (or
       * `compactionMaxTokens`, default 28,000) the oldest tool outputs are compacted.
       */
      contextTokens?: number | null;
      /**
       * Proactive token ceiling at which `compact_history` is requested even on wide-context servers (default 28,000,
       * or env `NATLANG_COMPACT_MAX_TOKENS`; set `<= 0` or `Infinity` to use `contextTokens * 0.75` uncapped).
       */
      compactionMaxTokens?: number;
      /** Optional callback invoked inside `pinNote(...)` to append a static workspace anchor into the pinned compaction note. */
      buildCompactionAnchor?: (ctx: { isRootCall: boolean }) => string | null;
      /** Optional callback invoked whenever history compaction runs. */
      onCompaction?: () => void;
      /** Optional guard invoked before accepting `return_result` with status `"success"`. */
      returnResultGuard?: (args: Record<string, unknown>, ctx: { isRootCall: boolean }) => string | null | undefined } = {}) {
    if (options.maxFailureRepairs !== undefined &&
        (!Number.isInteger(options.maxFailureRepairs) || options.maxFailureRepairs < 0))
      throw new RangeError('maxFailureRepairs must be a non-negative integer');
    if (options.contextTokens !== undefined && options.contextTokens !== null &&
        (!Number.isInteger(options.contextTokens) || options.contextTokens < 1024))
      throw new RangeError('contextTokens must be an integer of at least 1024, or null');
  }

  /**
   * Views of the arguments whose listing would be cut off, when the runtime has view's Neuralese instance and the driver
   * carries Neuralese: block IDs by argument name. Each is a call of `view(value, instructions)` at its Neuralese
   * representation, its instructions the receiving call's (prompt.ts `listingViewInstructions`). Only plain data is
   * viewed; a failed view keeps the preview.
   */
  /**
   * The learned operator's state of one site (`compaction: nl`, native/operator-frames.ts), or undefined to keep the crisp
   * text cut. A failed operator keeps the cut and is traced; it never fails the call.
   */
  private hoistContractsEnabled(): boolean {
    return hoistContractsEnabled(this.options.hoistContracts);
  }

  private defaultCompactionMode(): 'crisp' | 'nl' {
    return this.options.neuralese?.capture && supportsNeuralese(this.driver) ? 'nl' : 'crisp';
  }

  private async compactRef(session: NativeSession, site: CompactSite, contextTokens?: number | null): Promise<NeuraleseRef | undefined> {
    if (!this.options.neuralese?.capture || !supportsNeuralese(this.driver)) return undefined;
    const setting = this.compactionSetting();
    const chars = site.value.length;
    if (chars < OPERATOR_MIN_CHARS) return undefined;
    const run = pluggable<[CompactSite], NeuraleseRef | undefined>({
      crisp: () => undefined,
      nl: async request => {
        try {
          return await this.operatorWrite(session, request, contextTokens);
        } catch (error) {
          session.runtime.trace.emit('operator', { call_id: session.runtime.currentCallId ?? null, operator: request.operator,
            representation: 'text', chars, error: String((error as Error)?.message ?? error).slice(0, 300) });
          return undefined;
        }
      } }, setting, { default: this.defaultCompactionMode(), name: 'compaction', serve: 'nl', same: () => true });
    const ref = await run(site);
    if (ref) session.runtime.trace.emit('operator', { call_id: session.runtime.currentCallId ?? null, operator: site.operator,
      representation: 'neuralese', block: ref.$neuralese.id, chars });
    return ref;
  }

  /** The characters a message shows of one output: the budget's page (`shownCharsFor`), optionally capped by an
   * explicit `compactionChars` option or `NATLANG_NEURALESE_COMPACTION_CHARS` env override when learned compaction can
   * run (operator-frames.ts `compactionPageChars`). */
  private pageChars(budget: number | null | undefined): number {
    const learned = this.options.neuralese?.capture && supportsNeuralese(this.driver) &&
      pluggableMode(this.compactionSetting(), this.defaultCompactionMode()) !== 'crisp';
    const rawEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_NEURALESE_COMPACTION_CHARS;
    const parsedEnv = rawEnv !== undefined && rawEnv.trim() !== '' ? Number(rawEnv) : NaN;
    const explicit = this.options.compactionChars !== undefined && Number.isFinite(this.options.compactionChars) && this.options.compactionChars > 0
      ? this.options.compactionChars
      : Number.isFinite(parsedEnv) && parsedEnv > 0 ? parsedEnv : undefined;
    return compactionPageChars(budget, learned ? explicit : undefined);
  }

  /** The `compaction` setting: the agent option, the runtime option, NATLANG_NEURALESE_COMPACTION, else `'nl'`
   * automatically when `neuralese.capture` is present and `supportsNeuralese(driver)` is true (`NATLANG_NEURALESE_COMPACTION=crisp` opts out). */
  private compactionSetting(): PluggableSetting | undefined {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (this.options.compaction !== undefined) return this.options.compaction;
    if (this.options.neuralese?.compaction !== undefined) return this.options.neuralese.compaction;
    const envSetting = env?.NATLANG_NEURALESE_COMPACTION?.trim() as PluggableSetting | undefined;
    if (envSetting) return envSetting;
    const rawModelFacing = (env?.NATLANG_MODEL_FACING ?? '').trim();
    if (rawModelFacing && !modelFacing('learned-compaction')) return 'crisp';
    if (this.options.neuralese?.capture && supportsNeuralese(this.driver)) return 'nl';
    return modelFacing('learned-compaction') ? 'nl' : undefined;
  }

  /**
   * compact-history in v3: the state of the model's own `compact_history` note, captured in place in the reply that
   * wrote it, so its rows attend to the whole conversation the note replaces (OPERATORS_RESTORE_20261117.md §3.1). No
   * extra model call. Undefined keeps the text note alone (crisp, no capture, or a failed capture, which is traced).
   */
  private async noteRef(session: NativeSession, request: ModelTurnRequest | undefined, response: ModelTurn,
      note: string, turnNode?: string): Promise<NeuraleseRef | undefined> {
    const capture = this.options.neuralese?.capture;
    if (!capture || !request || !supportsNeuralese(this.driver)) return undefined;
    const run = pluggable<[string], NeuraleseRef | undefined>({
      crisp: () => undefined,
      nl: async text => {
        try {
          return await this.capturedRef(session, 'compact-history', request.invocation_id ?? '', capture, request, response, text, turnNode);
        } catch (error) {
          session.runtime.trace.emit('operator', { call_id: session.runtime.currentCallId ?? null, operator: 'compact-history',
            representation: 'text', chars: text.length, error: String((error as Error)?.message ?? error).slice(0, 300) });
          return undefined;
        }
      } }, this.compactionSetting(), { default: this.defaultCompactionMode(), name: 'compaction', serve: 'nl', same: () => true });
    const ref = await run(note);
    if (ref) session.runtime.trace.emit('operator', { call_id: session.runtime.currentCallId ?? null, operator: 'compact-history',
      representation: 'neuralese', block: ref.$neuralese.id, chars: note.length });
    return ref;
  }

  /** The in-context capture of one model call's reply (its content, or the `select`ed text in it), recorded as a
   * `block_write` node carrying the capture's `source_capture`. */
  private async capturedRef(session: NativeSession, operator: CompactSite['operator'] | 'compact-history', invocationId: string,
      capture: NonNullable<NeuraleseRuntimeOptions['capture']>, request: ModelTurnRequest, response: ModelTurn,
      select?: string, turnNode?: string): Promise<NeuraleseRef> {
    const callId = session.runtime.currentCallId ?? session.runtime.options.runId;
    // A prompt that imported state (the operator's soft prompt state) is captured with those imports in place.
    const meta = await capture({ ...callContext(request, response),
      text: response.text ?? '', ...(response.reasoning ? { reasoning: response.reasoning } : {}),
      ...(select !== undefined ? { select } : {}) }, { type: 'Neuralese<string>' });
    const node = graphNode(session.runtime.trace, 'block_write', { call_id: callId, block: meta.id, length: meta.length,
      turn: turnNode ?? '', stops: [], truncated: false, producer: 'operator-capture', source_kind: 'operator-capture',
      source: operator, marker_context: 'operator', operator_invocation_id: invocationId,
      result_type: 'Neuralese<string>',
      text_body_sha256: hexDigest(select ?? response.text ?? ''),
      ...(meta.native_state ? { format: 'native-state', native_identity: {
        architecture: meta.native_state.architecture, checkpoint_sha256: meta.native_state.checkpoint_sha256,
        tokenizer_fingerprint: meta.native_state.tokenizer_fingerprint,
        embedding_weight_sha256: meta.native_state.embedding_weight_sha256 },
        source_capture: meta.producer?.native_source_capture } : {}) },
      turnNode ? [{ node: turnNode, port: 'result-source' }] : []);
    return neuraleseRef('Neuralese<string>', meta.id, false, node);
  }

  /**
   * One learned operator write (OPERATORS_RESTORE_20261117.md §3.1): an ordinary model call at view's site (sampled
   * and captured like every call, under its own invocation ID), then the in-context capture of its reply's content.
   * The write is a `block_write` node with its `source_capture`, so the learners compute the state in-graph from the
   * site and the reply (the pass-through) and train the operator call as a call of the episode.
   */
  private async operatorWrite(session: NativeSession, site: CompactSite, contextTokens?: number | null): Promise<NeuraleseRef> {
    const capture = this.options.neuralese!.capture!;
    const callId = session.runtime.currentCallId ?? session.runtime.options.runId;
    const index = nextOperatorIndex(callId);
    // Bound oversized compaction payloads to the active context budget so compaction itself never blows past `contextTokens`.
    const activeContext = contextTokens !== undefined ? contextTokens : (session.lam.budget?.contextTokens ?? this.options.contextTokens);
    const boundedValue = boundOperatorValue(site.value, site.operator, activeContext, site.instructions);
    // The operator's prompt: its own soft state (`view@<operator>`) or view's where the bank has one, else the text.
    const siteMessages = site.operator === 'extract'
      ? extractSiteMessages(boundedValue, site.instructions)
      : viewSiteMessages(boundedValue, site.instructions);
    const activePolicy = this.options.trainingGuidance?.activePolicy(session);
    const request: ModelTurnRequest = { invocation_id: `${callId}#operator-${index}`,
      messages: this.softened(siteMessages, site.operator), tools: [],
      // Operator calls inside a training guidance policy (e.g. writeGuidance) belong to that policy so they are
      // stripped from student episodes and never trigger guidance_leak or debit the consumer's modelBudget.
      ...(activePolicy ? { guidance_policy: activePolicy } : {}),
      // The run's sampling law, as the call's own turns: without it a server sampled the operator greedily (a missing
      // temperature is 0 on the native engines), so collection never explored what an operator writes. A greedy host
      // (the product runtime's default) samples the operator at temperature 1, the law it is trained under: its reply
      // is captured from exact ids, which an engine reports only for a sampled reply (`native-rl-sampling-law`).
      temperature: this.options.temperature !== undefined && this.options.temperature > 0 ? this.options.temperature : 1,
      seed: session.runtime.seedPolicy.mode === 'backend' ? null :
        deriveSeed(session.runtime.seedPolicy.root!, runSeedKey(session.runtime.options), session.lam.attempts, `operator-${index}`, 0),
      // No reasoning, as the operator rows train it (an empty think block, then the summary): the template's
      // `enable_thinking: false`, so the reply is the summary from its first token. Before, a 2048-token reasoning
      // allowance ran out inside the reasoning on long values and the capture had no content to keep.
      thinking: false,
      // The reply cap; the shared graph reservation below may lower it.
      max_tokens: OPERATOR_SPAN_CAPS[site.operator],
      // Its reply is captured from the exact ids it was sampled as: a host outside collection asks for them too (before,
      // every product-runtime operator write failed with "native.capture needs the call's exact prompt and sampled reply ids").
      exact_ids: true };
    // Only this sampled operator call consumes a graph generation reservation. Capturing its existing reply is
    // deterministic materialization, not another sampled decision or a fabricated native turn.
    const modelBudget = activePolicy ? undefined : this.options.modelBudget;
    const reservation = await modelBudget?.reserve(request.max_tokens ?? null, session.runtime.signal);
    if (modelBudget && !reservation) throw new Error('operator model request or token budget exhausted');
    if (reservation) request.max_tokens = reservation.limit;
    let response: ModelTurn;
    try {
      // model-call-kind: operator-call -- training/model-call-kinds.json
      response = await runInFrame(session.runtime.frame, () => this.driver(request, session.runtime.signal));
    } catch (error) { reservation?.finish(); throw error; }
    reservation?.finish(response.completion_tokens);
    // An operator call is a sampled model turn of the episode under its own invocation identity (`<call>#operator-<n>`):
    // record its `model_turn` node (and any soft prompt-state reads) before capture so the execution graph covers every
    // captured turn even if capture fails or the episode stops on budget.
    const turnNode = await this.modelTurnNode(session, request.messages, response, 1, undefined, this.options.actor, [],
      request.temperature, { ordinal: 1, invocationId: request.invocation_id! });
    if (reservation?.limit != null && response.completion_tokens !== undefined && response.completion_tokens > reservation.limit)
      throw new Error('operator model response exceeded its graph token reservation');

    return this.capturedRef(session, site.operator, request.invocation_id!, capture, request, response, undefined, turnNode);
  }

  /** The call's instructions and concise trusted call arguments as an operator's purpose text (bounded). */
  private purpose(session: NativeSession, excludeArg?: string): string {
    const body = typeof session.lam.body === 'string' ? session.lam.body : '';
    const rawArgs = session.lam.args;
    if (!rawArgs) return operatorPurpose(body);
    const untrusted = session.runtime.untrusted;
    const safeArgs: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(rawArgs)) {
      if (name === excludeArg || value === undefined) continue;
      if (untrusted?.findUntrustedSource(value) !== undefined) continue;
      safeArgs[name] = value;
    }
    return operatorPurpose(body, safeArgs, excludeArg ? { exclude: excludeArg } : undefined);
  }

  private async views(session: NativeSession, sealed?: SealedValues, contextTokens?: number | null): Promise<Record<string, NeuraleseRef>> {
    const view = this.options.neuralese?.view;
    const hasCapture = !!(this.options.neuralese?.capture && supportsNeuralese(this.driver));
    if (!hasCapture && !view) return {};
    const lam = session.lam;
    if (lam.type.kind !== 'lambda') return {};
    session.markUntrusted();
    const labelOf = (kind: 'arg' | 'capture' | 'let', name: string) =>
      `${kind === 'arg' ? 'argument' : kind === 'let' ? 'local' : kind} ${name}`;
    const skipForCompaction = (value: unknown): boolean =>
      value instanceof FileHandle || value instanceof FolderHandle || value instanceof Folder ||
      isNeuraleseRef(value) || isAdapterValue(value) || isImageValue(value) || isLive(value);
    const candidates: { kind: 'arg' | 'capture' | 'let'; name: string; viewKey: string; type: string; value: unknown }[] = [];
    for (const field of lam.type.params.fields) {
      if (!Object.hasOwn(lam.args, field.name)) continue;
      candidates.push({ kind: 'arg', name: field.name, viewKey: field.name, type: formatTypeScript(field.type), value: lam.args[field.name]! });
    }
    for (const cell of Object.values(lam.captures ?? {})) {
      if (cell.skill) continue;
      let value: unknown;
      try { value = cell.get(); } catch { continue; }
      if (isAdapterValue(value)) continue;
      const rawType = cell.type.startsWith('Live<') ? 'object' : cell.type;
      const shownType = /^[a-z]+$/.test(rawType) && !['string', 'number', 'boolean', 'null'].includes(rawType) ? 'unknown' : modelTypeSource(rawType);
      candidates.push({ kind: 'capture', name: cell.name, viewKey: `capture:${cell.name}`, type: shownType, value });
    }
    for (const [name, value] of Object.entries(lam.let)) {
      const type = lam.letTypes[name] ? formatTypeScript(lam.letTypes[name]!) : 'unknown';
      candidates.push({ kind: 'let', name, viewKey: `let:${name}`, type, value });
    }
    // This budget only plans optional native compaction. A value without a resulting state is rendered completely.
    const cut = (kind: 'arg' | 'capture' | 'let', name: string, value: unknown) => {
      const key = `${kind}:${name}`;
      if (sealed) {
        const pre = sealedRendered.get(sealed)?.get(key);
        if (pre !== undefined) return displayLengthWithSentinels(pre) > (sealed.get(key) ?? scopeValueChars(session));
      }
      let incomplete = false;
      renderValue(value, { root: lam.projectTransaction?.folder,
        ...(sealed ? { budget: sealed.get(key) ?? scopeValueChars(session), whole: true } : valueDisplay(session, sealed, kind, name)),
        liveIdentity: session.runtime.displayLiveId, untrusted: session.runtime.untrusted,
        onIncomplete: () => { incomplete = true; } });
      return incomplete;
    };
    const source = (kind: 'arg' | 'capture' | 'let', name: string, value: unknown): string | undefined => {
      if (sealed) return completeJsonValue(value, labelOf(kind, name));
      try { return JSON.stringify(value); } catch { return undefined; }
    };
    const propagateUntrusted = (id: string, value: unknown) => {
      const untrustedSource = session.runtime.untrusted.findUntrustedSource(value);
      if (untrustedSource !== undefined) session.runtime.untrusted.markNeuralese(id, untrustedSource);
    };
    if (hasCapture) {
      // The learned compact-params operator, when selected, writes the opening's state of each cut-off argument, capture, or local.
      const out: Record<string, NeuraleseRef> = {};
      for (const item of candidates) {
        if (skipForCompaction(item.value) || !cut(item.kind, item.name, item.value)) continue;
        const text = source(item.kind, item.name, item.value);
        if (text === undefined) continue;
        const ref = await this.compactRef(session, { operator: 'compact-params', value: text,
          instructions: argumentInstructions(item.name, item.type, this.purpose(session, item.kind === 'arg' ? item.name : undefined)) }, contextTokens);
        if (ref) {
          propagateUntrusted(ref.$neuralese.id, item.value);
          out[item.viewKey] = ref;
        }
      }
      if (Object.keys(out).length) return out;
    }
    if (!view || !supportsNeuralese(this.driver)) return {};
    const out: Record<string, NeuraleseRef> = {};
    for (const item of candidates) {
      if (skipForCompaction(item.value) || !cut(item.kind, item.name, item.value)) continue;
      const text = source(item.kind, item.name, item.value);
      if (text === undefined) continue;
      const instructions = listingViewInstructions(item.name, item.type, typeof lam.body === 'string' ? lam.body.replace(/\n+$/, '') : '');
      const budget = this.options.trainingGuidance?.activePolicy(session) ? undefined : this.options.modelBudget;
      const bounded = budget && (budget.maxRequests !== undefined || budget.maxTokens !== undefined);
      let reservation: Awaited<ReturnType<ModelBudget['reserveBatch']>>;
      let usage: { requests: number; tokens: number } | undefined;
      try {
        if (bounded && !view.budgeted) throw new NeuraleseUnsupportedError('view backend does not support graph budget allowances');
        reservation = bounded ? await budget.reserveBatch(session.runtime.signal) : undefined;
        if (bounded && !reservation) throw new NeuraleseUnsupportedError('graph model request or token budget exhausted before view');
        const written = await view({ value: text, instructions }, reservation ? { maxRequests: reservation.maxRequests,
          maxTokens: reservation.maxTokens, onUsage: reported => { usage = reported;
            session.runtime.trace.emit('view_budget', { call_id: session.runtime.currentCallId ?? null, argument: item.name,
              requests: reported.requests, completion_tokens: reported.tokens }); } } : undefined);
        if (written) {
          propagateUntrusted(written.$neuralese.id, item.value);
          out[item.viewKey] = written;
          session.runtime.trace.emit('view', { call_id: session.runtime.currentCallId ?? null, argument: item.name,
            representation: 'neuralese', block: written.$neuralese.id, chars: text.length });
        }
      } catch (error) {
        const sourceTurns = (error as { native_source_turns?: unknown } | null)?.native_source_turns;
        session.runtime.trace.emit('view', { call_id: session.runtime.currentCallId ?? null, argument: item.name,
          representation: 'neuralese', error: String((error as Error)?.message ?? error).slice(0, 300),
          ...(Array.isArray(sourceTurns) ? { source_turns: sourceTurns } : {}) });
      } finally {
        if (reservation && !usage) session.runtime.trace.emit('view_budget', { call_id: session.runtime.currentCallId ?? null,
          argument: item.name, requests: null, completion_tokens: null, conservative_reservation: {
            requests: reservation.maxRequests, completion_tokens: reservation.maxTokens } });
        reservation?.finish(usage);
      }
    }
    return out;
  }

  /** Messages with the runtime's prompt pieces in their soft forms, when a bank is configured and the driver is Neuralese. */
  private softened<M extends Record<string, unknown>>(messages: readonly M[], scope?: string): M[] {
    const bank = scopedBank(activeSystemPrompts(this.options.neuralese?.systemPrompts), scope);
    return bank?.size && supportsNeuralese(this.driver) ? softenMessages(messages, bank) : [...messages];
  }

  /** Re-encode foreign soft values from their authenticated source text, never their tensors or adapters. */
  private async handoffText(session: NativeSession, encoded: unknown[], actor: string): Promise<{ messages: unknown[]; inputs: { node: string; port: string }[] }> {
    const inputs: { node: string; port: string }[] = [];
    const rewrite = async (value: unknown, argument: boolean): Promise<unknown> => {
      if (!Array.isArray(value)) return value;
      if (!value.every(part => part && typeof part === 'object' && ['text', 'native_state', 'teacher_text'].includes((part as { type?: string }).type ?? ''))) return value;
      const pieces: string[] = [];
      for (const part of value as { type: string; text?: string; id?: string; source_occurrence?: string }[]) {
        if (part.type === 'text') { pieces.push(part.text ?? ''); continue; }
        const id = part.id!;
        const artifact = part.type === 'native_state' ? await this.options.neuralese?.store.getNativeState?.(id) : undefined;
        const teacher = this.options.neuralese?.teacherText?.get(id);
        const source = artifact?.metadata.text ?? teacher?.body;
        if (typeof source !== 'string' || !source.length)
          throw new NeuraleseUnsupportedError(`handoff cannot re-encode ${id}: exact source text is unavailable`);
        const node = graphNode(session.runtime.trace, 'literal', { call_id: session.runtime.options.runId,
          source_kind: 'cross-model-source-text', block: id, text_sha256: hexDigest(source), target_actor: actor,
          ...(artifact ? { source_identity: { architecture: artifact.metadata.architecture,
            checkpoint_sha256: artifact.metadata.checkpoint_sha256, tokenizer_fingerprint: artifact.metadata.tokenizer_fingerprint,
            embedding_weight_sha256: artifact.metadata.embedding_weight_sha256 } } : {}),
          ...(teacher ? { source_call_id: teacher.producer_call_id, source_text_sha256: teacher.body_sha256 } : {}),
          ...(part.source_occurrence ? { source_occurrence: part.source_occurrence } : {}) },
          [blockInput(id, 'source', part.source_occurrence, producerScopeForTrace(session.runtime.trace))]);
        if (node) inputs.push({ node, port: 'source_text' });
        pieces.push(argument ? JSON.stringify(source).slice(1, -1) : source);
      }
      return pieces.join('');
    };
    const messages = await Promise.all(encoded.map(async message => {
      if (!message || typeof message !== 'object') return message;
      const item = message as Record<string, unknown>;
      const calls = Array.isArray(item.tool_calls) ? await Promise.all(item.tool_calls.map(async call => {
        if (!call || typeof call !== 'object') return call;
        const c = call as Record<string, unknown>, fn = c.function as Record<string, unknown> | undefined;
        return fn ? { ...c, function: { ...fn, arguments: await rewrite(fn.arguments, true) } } : call;
      })) : undefined;
      return { ...item, content: await rewrite(item.content, false), ...(calls ? { tool_calls: calls } : {}) };
    }));
    return { messages, inputs };
  }

  /** Record only actually completed native writes, even when the containing turn failed. */
  private async nativeWriteOrigins(response: ModelTurn, session: NativeSession, turn: number, turnNode?: string,
    neuralese = this.options.neuralese): Promise<Map<string,string[]>> {
    const nativeBlocks = (response.raw_response?.native_state as { blocks?: Record<string, unknown>[] } | undefined)?.blocks ?? [];
    const producer = {call_id:session.runtime.currentCallId??null,turn};
    const nativeOrigins=new Map<string,string[]>();
    for (const block of nativeBlocks.filter(block => typeof block.id === 'string')) {
      const id = block.id as string;
      const artifact = await neuralese?.store.getNativeState?.(id);
      if (!artifact) throw new Error(`native-state producer artifact ${id} was not archived before the agent turn`);
      const tokenIds = artifact?.tensors.token_ids;
      const embeddings = artifact?.tensors.embeddings;
      if (!tokenIds || !embeddings) throw new Error(`native-state producer artifact ${id} lacks token/embedding tensors`);
      const node=graphNode(session.runtime.trace, 'block_write', { call_id: producer.call_id,
        turn: turnNode ?? '', block: id, format: 'native-state', producer: 'native-state-producer',
        source_kind: 'native-state-producer', learned_vectors: false,
        ...(typeof block.type === 'string' ? { result_type: block.type } : {}),
        ...(typeof artifact.metadata.text === 'string' ? { text_body_sha256: hexDigest(artifact.metadata.text) } : {}),
        length: tokenIds.shape[0], width: embeddings.shape[1], truncated: false, stops: [],
        native_identity: { architecture: artifact.metadata.architecture,
          checkpoint_sha256: artifact.metadata.checkpoint_sha256,
          tokenizer_fingerprint: artifact.metadata.tokenizer_fingerprint,
          embedding_weight_sha256: artifact.metadata.embedding_weight_sha256 },
        tensor_inventory: Object.fromEntries(Object.entries(artifact.tensors)
          .map(([name, tensor]) => [name, { dtype: tensor.dtype, shape: tensor.shape }])),
        metadata: block },
        turnNode ? [{ node: turnNode, port: 'turn' }] : []);
      if(node)nativeOrigins.set(id,[...(nativeOrigins.get(id)??[]),node]);
    }
    return nativeOrigins;
  }

  /** A foreign actor's output crosses back into this invocation as source text, not foreign KV state. */
  private async handoffOutput(response: ModelTurn, session: NativeSession, turn: number, turnNode: string | undefined,
    driver: NativeModelDriver, actor: string): Promise<ModelTurn> {
    const neuralese = await driver.neuraleseRuntime?.();
    if (!neuralese) throw new NeuraleseUnsupportedError('fallback native output has no accessible source store');
    const origins = await this.nativeWriteOrigins(response, session, turn, turnNode, neuralese);
    const rendered = new Map<string, string>();
    const sourceText = async (id: string, occurrence?: string): Promise<string> => {
      const cached = rendered.get(`${id}\0${occurrence ?? ''}`);
      if (cached !== undefined) return cached;
      const artifact = await neuralese.store.getNativeState?.(id) ?? await this.options.neuralese?.store.getNativeState?.(id);
      if (!artifact || !artifact.metadata.text) throw new NeuraleseUnsupportedError(`fallback native output ${id} has no exact source text`);
      const writers = origins.get(id) ?? [];
      if (!occurrence && writers.length > 1) throw new NeuraleseUnsupportedError(`fallback native output ${id} has ambiguous producer occurrences`);
      const source = occurrence ?? writers[0];
      graphNode(session.runtime.trace, 'literal', { call_id: session.runtime.options.runId,
        source_kind: 'cross-model-output-source-text', block: id, turn: turnNode, text_sha256: hexDigest(artifact.metadata.text),
        source_actor: actor, target_actor: this.options.actor?.id ?? null,
        source_identity: { architecture: artifact.metadata.architecture, checkpoint_sha256: artifact.metadata.checkpoint_sha256,
          tokenizer_fingerprint: artifact.metadata.tokenizer_fingerprint, embedding_weight_sha256: artifact.metadata.embedding_weight_sha256 } },
        [blockInput(id, 'source', source, producerScopeForTrace(session.runtime.trace))]);
      rendered.set(`${id}\0${occurrence ?? ''}`, artifact.metadata.text);
      return artifact.metadata.text;
    };
    const replace = async (value: unknown): Promise<unknown> => {
      if (typeof value === 'string') {
        const parts = runtimeTextToParts(value);
        if (!parts.some(part => part.type === 'native_state')) return value;
        return (await Promise.all(parts.map(part => part.type === 'native_state' ? sourceText(part.id, part.source_occurrence) :
          part.type === 'text' ? part.text : Promise.reject(new NeuraleseUnsupportedError('foreign teacher-text output is unavailable'))))).join('');
      }
      if (Array.isArray(value)) {
        if (value.length && value.every(part => part && typeof part === 'object' &&
          ['text', 'native_state'].includes(String((part as { type?: unknown }).type))))
          return (await Promise.all(value.map(part => (part as { type: string }).type === 'text' ?
            String((part as { text?: unknown }).text ?? '') : sourceText(String((part as { id?: unknown }).id),
              (part as { source_occurrence?: string }).source_occurrence)))).join('');
        return Promise.all(value.map(replace));
      }
      if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, child]) => [key, await replace(child)])));
      return value;
    };
    const raw = response.raw_response;
    const choices = raw?.choices;
    return { ...response, ...(response.text === undefined ? {} : { text: await replace(response.text) as string }),
      ...(response.calls ? { calls: await Promise.all(response.calls.map(async ([name, args]) => [name, await replace(args) as Record<string, unknown>])) } : {}),
      raw_calls: undefined,
      ...(raw ? { raw_response: { ...raw, ...(Array.isArray(choices) ? { choices: await replace(choices) } : {}),
        native_state: { ...((raw.native_state as Record<string, unknown> | undefined) ?? {}), blocks: [] } } } : {}) };
  }

  /**
   * Turn the Neuralese content of a reply into conversation text: blocks a backend wrote (content parts) and literals
   * written as marker text (stored through the write port) become block markers in the reply and call arguments.
   */
  private async decodeNeuralese(response: ModelTurn, session: NativeSession, turn: number, turnNode?: string,
      allowAssistantResult = true): Promise<ModelTurn> {
    const carries = (value: unknown): boolean => typeof value === 'string' ?
      value.includes('<|neuralese|>') || nativeStateSentinelIds(value).length > 0 || runtimeTextToParts(value).some(part => part.type === 'teacher_text') :
      Array.isArray(value) ? value.some(carries) : !!value && typeof value === 'object' &&
        (['native_state','teacher_text'].includes(String((value as { type?: unknown }).type)) ||
          Object.values(value).some(carries));
    const nativeBlocks = (response.raw_response?.native_state as { blocks?: Record<string, unknown>[] } | undefined)?.blocks ?? [];
    const rawChoices = response.raw_response?.choices as Array<{ message?: { content?: unknown } }> | undefined;
    const content = rawChoices?.[0]?.message?.content;
    if (!carries(response.text) && !carries(response.calls) && !carries(content) && !nativeBlocks.length) return response;
    const returnType = session.lam.type.kind === 'lambda' ? formatType(session.lam.type.returns) : undefined;
    const producer = { call_id: session.runtime.currentCallId ?? null, turn,
      ...(returnType ? { result_type: returnType } : {}) };
    const basePort = this.options.neuralese?.port;
    // Literals the reply wrote are written at the end of this turn (its producing call).
    const context = producingCall(session.runtime.currentCallId ?? session.runtime.options.runId);
    const port: NeuralesePort | undefined = basePort && { dialect: basePort.dialect, ...(basePort.forcedText ? { forcedText: true as const } : {}),
      write: (text, options = {}) => basePort.write(text, { ...options, ...(context && !options.context ? { context } : {}) }) };
    const expectedReturn = session.lam.type.kind === 'lambda' ? session.env.resolve(session.lam.type.returns) : undefined;
    const nativeStateText = async (id: string): Promise<string | undefined> => {
      const artifact = await this.options.neuralese?.store.getNativeState?.(id);
      return artifact?.metadata.text;
    };
    const nativeOrigins=await this.nativeWriteOrigins(response,session,turn,turnNode);
    const originUses=new Map<string,number>();
    const withNativeOrigins=(value:unknown):unknown=>{
      if(Array.isArray(value))return value.map(withNativeOrigins);
      if(value&&typeof value==='object'){
        const part=value as {type?:unknown;id?:unknown};
        if(part.type==='native_state'&&typeof part.id==='string'){
          const nodes=nativeOrigins.get(part.id),index=originUses.get(part.id)??0;
          if(nodes?.length){
            originUses.set(part.id,index+1);
            // A repeated reference to one produced state retains that origin.
            // Distinct equal writes are matched in actual output occurrence order.
            const node=nodes.length===1?nodes[0]:nodes[index];
            if(!node)throw new Error('neuralese-native-grad-invalid: native output has no unique producer occurrence');
            return {...value,source_occurrence:node};
          }
          return value;
        }
        return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,withNativeOrigins(item)]));
      }
      return value;
    };
    const written: NeuraleseBlockMeta[] = [];
    const decodeCall = async ([name, args]: [string, Record<string, unknown>], assistantCompletion = false): Promise<[string, Record<string, unknown>]> => {
      const decodedArgs: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(args)) {
        const context = name === 'eval' && key === 'code' ? 'eval-code' :
          name === 'return_result' && key === 'value' ? 'return-result' : 'other-tool-argument';
        const resultValue = name === 'return_result' && key === 'value' &&
          (args.status === undefined || args.status === 'success');
        decodedArgs[key] = await decodeTurnValue(withNativeOrigins(value), port, { ...producer, marker_context: context,
          ...(name === 'return_result' && key === 'value' ? { source: 'return_result', source_kind: 'typed-text-result' } : {}) }, written,
          resultValue && expectedReturn ? { type: expectedReturn, env: session.env } : undefined,
          assistantCompletion ? nativeStateText : undefined);
      }
      return [name, decodedArgs];
    };
    const structuredResult = allowAssistantResult && !response.calls?.length && !response.truncated && isContentParts(content) &&
      content.some(part => part.type !== 'text');
    const decoded = { ...response,
      ...(structuredResult ? { text: '' } : response.text === undefined ? {} : { text: await decodeTurnValue(response.text, port,
        { ...producer, marker_context: 'assistant-text' }, written, undefined, nativeStateText) as string }),
      ...(response.calls === undefined ? {} : { calls: await Promise.all(response.calls.map(call => decodeCall(call))) as ModelTurn['calls'] }) };
    if (structuredResult) {
      // Actual producer parts are a typed return, not an opaque-ID string.
      // Literal strings never enter this branch, even if they spell a marker.
      decoded.text = '';
      decoded.calls = [await decodeCall(['return_result', { status: 'success', value: content }], true)];
    }
    // Each native state the turn wrote is a node. A producer span ends at the model's end marker, so it records no stops.
    const reportedArtifacts = new Set<string>();
    const teacherTextWrites: Record<string, unknown>[] = [];
    for (const block of written) {
      const reported = (block.producer ?? {}) as Record<string, unknown>;
      if (reportedArtifacts.has(block.id)) continue;
      reportedArtifacts.add(block.id);
      const teacherText = this.options.neuralese?.teacherText?.get(block.id);
      const writeNode = graphNode(session.runtime.trace, 'block_write', { call_id: producer.call_id, turn: turnNode ?? '', block: block.id,
        length: block.length, truncated: !!block.truncated, stops: Array.isArray(reported.stops) ? reported.stops : [],
        ...(teacherText ? { format: 'teacher-text', producer: 'teacher-text-emulation', source_kind: reported.source_kind,
          source: reported.source, marker_context: reported.marker_context,
          result_type: teacherText.type, text_body: teacherText.body, text_body_sha256: teacherText.body_sha256,
          learned_vectors: false, tokenizer_ids: false, training_admission: false } : {}),
        ...Object.fromEntries(['position', 'temperature', 'seed']
          .filter(key => reported[key] !== undefined)
          .map(key => [key, reported[key]])) }, turnNode ? [{ node: turnNode, port: teacherText ? 'result-source' : 'turn' }] : []);
      if (teacherText && writeNode) {
        this.options.neuralese?.teacherText?.recordWriter(block.id, writeNode);
        teacherTextWrites.push({ id: block.id, type: teacherText.type, body: teacherText.body,
          body_sha256: teacherText.body_sha256, producer_call_id: teacherText.producer_call_id,
          writer_node: writeNode, source_kind: reported.source_kind, source: reported.source,
          marker_context: reported.marker_context, format: 'teacher-text' });
      }
    }
    const bindTeacherOccurrences = (value: unknown): unknown => {
      if (typeof value === 'string') return value.replace(/(nzt1_[a-z2-7]{52})/g, (marker, id: string) => {
        const writer = this.options.neuralese?.teacherText?.get(id)?.writer_node;
        return writer ? neuraleseSentinel(id, false, writer) : marker;
      });
      if (Array.isArray(value)) return value.map(bindTeacherOccurrences);
      if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        if (record.type === 'teacher_text' && typeof record.id === 'string') {
          const writer = this.options.neuralese?.teacherText?.get(record.id)?.writer_node;
          return writer ? { ...record, source_occurrence: writer } : value;
        }
        if (record.$neuralese && typeof record.$neuralese === 'object') {
          const ref = record.$neuralese as Record<string, unknown>;
          if (typeof ref.id === 'string' && this.options.neuralese?.teacherText?.get(ref.id)) {
            const writer = this.options.neuralese.teacherText.get(ref.id)?.writer_node;
            return writer ? { ...record, $neuralese: { ...ref, source_occurrence: writer } } : value;
          }
        }
        return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, bindTeacherOccurrences(child)]));
      }
      return value;
    };
    const transportProvenance = decoded.transport_provenance;
    return { ...decoded,
      ...(teacherTextWrites.length && transportProvenance ? { transport_provenance: { ...transportProvenance,
        typed_result_writes: teacherTextWrites } } : {}),
      ...(decoded.text === undefined ? {} : { text: bindTeacherOccurrences(decoded.text) as string }),
      ...(decoded.calls === undefined ? {} : { calls: decoded.calls.map(([name, args]) => [name, bindTeacherOccurrences(args) as Record<string, unknown>]) as ModelTurn['calls'] }) };
  }

  /**
   * The graph nodes of one model turn: a `block_read` for each block the request carried (positions are
   * [message, part] in the request; a server that reports payload positions gives token positions), and the
   * `model_turn` with its sampling settings and the tool calls it chose.
   */
  private async modelTurnNode(session: NativeSession, messages: readonly unknown[], response: ModelTurn, turn: number, readout?: 'decision',
    actor = this.options.actor, extraInputs: { node: string; port: string }[] = [], temperature = this.options.temperature,
    request?: { ordinal: number; continuation?: number; invocationId?: string }): Promise<string | undefined> {
    const trace = session.runtime.trace;
    const sessionCallId = session.runtime.options.runId;
    const callId = request?.invocationId ?? sessionCallId;
    // Graph identities count requests, including continuations; the visible turn still counts actions.
    const turnId = `${callId}#turn${request?.ordinal ?? turn}`;
    const resolveReadSource = (block: string, declared?: string): string => {
      // A producer may live in a child or parent invocation's local trace. The
      // active episode recorder has already authenticated those actual graph
      // nodes; include them alongside this request's trace without consulting
      // the global recent-producer cache (which can refer to another episode).
      const recorded=activeRecorder()?.nativeStateWriters?.(block)??[];
      const writers=[...new Set([...trace.events.filter(event=>event.kind==='block_write'&&event.block===block&&
        typeof event.node==='string')
        .map(event=>String(event.node)),...producerOccurrences(block,producerScopeForTrace(trace)),...recorded])];
      if (declared === 'external') {
        if (writers.length) throw new Error(`neuralese-native-grad-invalid: native read ${block} declares external despite an in-episode writer`);
        return 'external';
      }
      if (declared !== undefined) {
        // Keep the actual episode recorder's cross-invocation writers and the
        // task-scoped inference index. Neither can borrow another task's state.
        // A value whose writer ran outside this record (an earlier task, a
        // context item, a .nz file) has no writer here: its read is external,
        // as blockInput (graph.ts) binds it.
        if (!writers.length && !hasProducerOccurrence(block, declared, producerScopeForTrace(trace)!)) return 'external';
        if (!writers.includes(declared) &&
            !hasProducerOccurrence(block, declared, producerScopeForTrace(trace)!))
          throw new Error(`neuralese-native-grad-invalid: native read ${block} names no matching in-episode writer ${declared}`);
        return declared;
      }
      if (writers.length > 1)
        throw new Error(`neuralese-native-grad-invalid: native read ${block} has multiple in-episode writers and no occurrence binding`);
      return writers[0] ?? 'external';
    };
    const scopedReads = response.raw_response?.__natlang_native_read_occurrences;
    const preparedMessageOffset = Array.isArray(scopedReads) ? 1 : 0;
    // `declared` is the occurrence the request named; `source` is what it resolved to here (`external` for a writer
    // outside this record), and the server's captured prompt echoes the declared one.
    const reads: { node: string; port: string; block: string; source: string; declared?: string; stop: boolean;
      inContext?: true }[] = [];
    // A state the engine wrote from text is read as its exact tokens inline in this call's prompt (receipt mode
    // `in-context-text`): the captured prompt holds those tokens, not a native-state segment. Such a read stays in the
    // graph (its writer edge is real provenance) as format `in-context-text`, outside the native-state inventory the
    // captured prompt is reconciled against (and learners bind), like teacher text.
    const rlCapture = response.raw_response?.x_natlang_rl_capture as { native_state_imports?: unknown } | undefined;
    const importReceipts = rlCapture?.native_state_imports ??
      (response.raw_response?.native_state as { imports?: unknown } | undefined)?.imports;
    const inContextText = (Array.isArray(importReceipts) ? importReceipts : []).flatMap(raw => {
      const receipt = raw as { id?: unknown; mode?: unknown; source_occurrence?: unknown } | null;
      return receipt?.mode === 'in-context-text' && typeof receipt.id === 'string' ? [{ id: receipt.id,
        ...(typeof receipt.source_occurrence === 'string' ? { source: receipt.source_occurrence } : {}) }] : [];
    });
    const readInContext = (block: string, declared: string | undefined, source: string) => {
      const index = inContextText.findIndex(receipt => receipt.id === block &&
        (receipt.source === undefined || receipt.source === declared || receipt.source === source));
      if (index < 0) return false;
      inContextText.splice(index, 1);
      return true;
    };
    type Use={block:string;stop?:true;source?:string};
    const findRefs = (value: unknown): Use[] => {
      if (typeof value === 'string') {
        return runtimeTextToParts(value).flatMap<Use>(part=>part.type==='text'?[]:
          [{block:part.id,...(part.type==='native_state'&&part.stop_gradient?{stop:true as const}:{}),...(part.source_occurrence?{source:part.source_occurrence}:{})}]);
      } else if (Array.isArray(value)) return value.flatMap(findRefs);
      else if (value && typeof value === 'object') {
        const record = value as { type?: unknown; id?: unknown;stop_gradient?:unknown;source_occurrence?:unknown };
        if ((record.type === 'native_state' || record.type === 'teacher_text') && typeof record.id === 'string') {
          return [{block:record.id,...(record.type === 'native_state' && record.stop_gradient===true?{stop:true}:{}),
            ...(typeof record.source_occurrence==='string'?{source:record.source_occurrence}:{})}];
        }
        return Object.values(record).flatMap(findRefs);
      }
      return [];
    };
    for (const [index, message] of messages.entries()) {
      const record = message as { content?: unknown; tool_calls?: { function?: { arguments?: unknown } }[] };
      // Match serving's recursive argument renderer: only recognized part LISTS
      // import state. A singleton lookalike object is ordinary JSON data.
      const argumentRefs = (value: unknown): Use[] => {
        if (Array.isArray(value)) {
          const parts = value.length > 0 && value.every(part => part && typeof part === 'object' &&
            ['text','native_state','teacher_text','image_url'].includes((part as {type:string}).type));
          return parts ? findRefs(value) : value.flatMap(argumentRefs);
        }
        if (value && typeof value === 'object') return Object.values(value).flatMap(argumentRefs);
        return [];
      };
      const contentParts = typeof record.content === 'string' ? runtimeTextToParts(record.content) :
        Array.isArray(record.content) ? record.content : record.content === undefined ? [] : [record.content];
      const contentUses = contentParts.map(findRefs);
      const argumentUses = (record.tool_calls ?? []).map(call => {
        const value = call.function?.arguments;
        return argumentRefs(typeof value === 'string' ? value.trim() ? JSON.parse(value) : {} : value);
      });
      for (const [part, uses] of [...contentUses, ...argumentUses].entries()) {
        for (const use of uses) {
          const block=use.block;
          const teacherText = this.options.neuralese?.teacherText?.get(block);
          if (teacherText) {
            if (!teacherText.writer_node || use.source && use.source !== teacherText.writer_node)
              throw new NeuraleseUnsupportedError(`teacher-text consumer ${block} has no exact recorded writer occurrence`);
            const source = teacherText.writer_node;
            // A teacher-text value can cross from a child invocation into its
            // parent. The case-local store has already bound this exact ID to
            // the writer node, but blockInput's per-trace producer index cannot
            // see that sibling trace and would incorrectly mark the read
            // external. Preserve the authenticated store edge here; the
            // materializer separately requires the unique matching writer
            // node and its typed-result/transport evidence in the full graph.
            const node = graphNode(trace, 'block_read', { call_id: callId, turn: turnId, block,
              format: 'teacher-text', producer: 'teacher-text-emulation', result_type: teacherText.type,
              text_body_sha256: teacherText.body_sha256, learned_vectors: false, tokenizer_ids: false,
              positions: [index + preparedMessageOffset, part] }, [{ node: source, port: 'block', block }]);
            if (node) reads.push({ node, port: 'read', block, source, stop: false });
          } else {
            const artifact = await this.options.neuralese?.store.getNativeState?.(block);
            if (!artifact) throw new NeuraleseUnsupportedError(`native-state consumer artifact ${block} is unavailable for provenance`);
            const source = resolveReadSource(block, use.source);
            const inContext = readInContext(block, use.source, source);
            const node = graphNode(trace, 'block_read', { call_id: callId, turn: turnId, block,
              ...(use.stop?{stop_gradient:true}:{}),
              format: inContext ? 'in-context-text' : 'native-state', native_identity: {
                architecture: artifact.metadata.architecture, checkpoint_sha256: artifact.metadata.checkpoint_sha256,
                tokenizer_fingerprint: artifact.metadata.tokenizer_fingerprint,
                embedding_weight_sha256: artifact.metadata.embedding_weight_sha256 },
              positions: [index + preparedMessageOffset, part] }, [blockInput(block, 'block', source, producerScopeForTrace(trace))]);
            if (node) reads.push({ node, port: 'read', block, source, ...(use.source ? { declared: use.source } : {}), stop: !!use.stop,
              ...(inContext ? { inContext: true as const } : {}) });
          }
        }
      }
    }
    // `withNativeStates` adds exact archived-state parts in the transport
    // after NativeToolAgent builds graphMessages. The server response carries
    // their prepared request positions and resolved writer occurrence so the
    // execution graph includes the very import the model consumed.
    if (Array.isArray(scopedReads)) for (const raw of scopedReads) {
      if (!raw || typeof raw !== 'object') throw new Error('neuralese-native-grad-invalid: scoped native read lost its request occurrence');
      const item = raw as { id?: unknown; positions?: unknown; source_occurrence?: unknown; stop_gradient?: unknown };
      if (typeof item.id !== 'string' || !Array.isArray(item.positions) || item.positions.length !== 1 ||
          !Array.isArray(item.positions[0]) || item.positions[0].length !== 2 ||
          !item.positions[0].every(Number.isSafeInteger) || item.positions[0].some((value: number) => value < 0) ||
          item.source_occurrence !== undefined && typeof item.source_occurrence !== 'string' ||
          item.stop_gradient !== undefined && item.stop_gradient !== true)
        throw new Error('neuralese-native-grad-invalid: scoped native read has invalid prepared prompt positions');
      const [messageIndex, partIndex] = item.positions[0] as [number, number];
      const artifact = await this.options.neuralese?.store.getNativeState?.(item.id);
      if (!artifact) throw new NeuraleseUnsupportedError(`native-state consumer artifact ${item.id} is unavailable for provenance`);
      const declared = typeof item.source_occurrence === 'string' ? item.source_occurrence : undefined;
      const source = resolveReadSource(item.id, declared);
      const inContext = readInContext(item.id, declared, source);
      const node = graphNode(trace, 'block_read', { call_id: callId, turn: turnId, block: item.id,
        ...(item.stop_gradient === true ? { stop_gradient: true } : {}), format: inContext ? 'in-context-text' : 'native-state', native_identity: {
          architecture: artifact.metadata.architecture, checkpoint_sha256: artifact.metadata.checkpoint_sha256,
          tokenizer_fingerprint: artifact.metadata.tokenizer_fingerprint,
          embedding_weight_sha256: artifact.metadata.embedding_weight_sha256 }, positions: [messageIndex, partIndex] },
        [blockInput(item.id, 'block', source, producerScopeForTrace(trace))]);
      if (node) reads.push({ node, port: 'read', block: item.id, source,
        ...(declared !== undefined ? { declared } : {}), stop: item.stop_gradient === true, ...(inContext ? { inContext: true as const } : {}) });
    }
    // The model server's captured prompt is the authoritative record of what
    // entered the model. A caller can supply context outside `messages`, so
    // reconcile that inventory here instead of silently omitting a consumed
    // state from the episode graph.
    const capturedPrompt = response.raw_response?.x_natlang_rl_capture as { prompt?: unknown } | undefined;
    if (Array.isArray(capturedPrompt?.prompt)) {
      const remaining = reads.filter(read => !read.inContext);
      for (const [promptIndex, raw] of capturedPrompt.prompt.entries()) {
        if (!raw || typeof raw !== 'object' || (raw as { kind?: unknown }).kind !== 'native_state') continue;
        const segment = raw as { id?: unknown; source_state_id?: unknown; source_occurrence?: unknown;
          stop_gradient?: unknown };
        if (typeof segment.id !== 'string' || !/^nzs1_[a-z2-7]{52}$/.test(segment.id) ||
            segment.source_state_id !== undefined && (typeof segment.source_state_id !== 'string' ||
              !/^nzs1_[a-z2-7]{52}$/.test(segment.source_state_id)) ||
            segment.source_occurrence !== undefined && typeof segment.source_occurrence !== 'string' ||
            segment.stop_gradient !== undefined && segment.stop_gradient !== true)
          throw new Error('neuralese-native-grad-invalid: captured prompt has an invalid native-state occurrence');
        const sourceBlock = segment.source_state_id ?? segment.id;
        if (sourceBlock !== segment.id)
          throw new Error('neuralese-native-grad-invalid: captured native input differs from its source state');
        const candidates = remaining.filter(read => read.block === sourceBlock && read.stop === (segment.stop_gradient === true) &&
          (segment.source_occurrence === undefined || read.source === segment.source_occurrence || read.declared === segment.source_occurrence));
        if (candidates.length) {
          if (segment.source_occurrence === undefined && new Set(candidates.map(read => read.source)).size !== 1)
            throw new Error('neuralese-native-grad-invalid: captured native input has multiple possible graph origins');
          const matched = candidates[0]!;
          remaining.splice(remaining.indexOf(matched), 1);
          continue;
        }
        const artifact = await this.options.neuralese?.store.getNativeState?.(sourceBlock);
        if (!artifact) throw new NeuraleseUnsupportedError(`native-state consumer artifact ${sourceBlock} is unavailable for provenance`);
        const source = resolveReadSource(sourceBlock, typeof segment.source_occurrence === 'string' ? segment.source_occurrence : undefined);
        const node = graphNode(trace, 'block_read', { call_id: callId, turn: turnId, block: sourceBlock,
          ...(segment.stop_gradient === true ? { stop_gradient: true } : {}), format: 'native-state', native_identity: {
            architecture: artifact.metadata.architecture, checkpoint_sha256: artifact.metadata.checkpoint_sha256,
            tokenizer_fingerprint: artifact.metadata.tokenizer_fingerprint,
            embedding_weight_sha256: artifact.metadata.embedding_weight_sha256 },
          positions: [0, promptIndex], position_source: 'captured_prompt_segment' }, [blockInput(sourceBlock, 'block', source, producerScopeForTrace(trace))]);
        if (node) reads.push({ node, port: 'read', block: sourceBlock, source, stop: segment.stop_gradient === true });
      }
      if (remaining.length)
        throw new Error('neuralese-native-grad-invalid: request graph contains native reads absent from the captured model prompt');
    }
    return graphNode(trace, 'model_turn', { call_id: callId, turn, ...(request?.continuation ? { continuation: request.continuation } : {}), ...(readout?{readout}:{}), ...(actor ? { actor } : {}),
      ...(this.options.actor ? { initial_actor: this.options.actor } : {}), temperature: readout?null:temperature ?? null,
      seed: readout || session.runtime.seedPolicy.mode === 'backend' ? null : deriveSeed(session.runtime.seedPolicy.root!,
        runSeedKey(session.runtime.options), session.lam.attempts,
        request?.continuation ? `model-turn-continuation-${request.continuation}` : 'model-turn', turn - 1),
      completion_tokens: response.completion_tokens ?? null, text_chars: (response.text ?? '').length,
      calls: (response.calls ?? []).map(call => Array.isArray(call) ? call[0] : (call as { name?: string }).name ?? null) },
      [{ node: invocationNodeId(sessionCallId), port: 'invocation' }, ...reads.map(({node,port})=>({node,port})), ...extraInputs], turnId);
  }

  private toolsScope(session: NativeSession): any[] {
    const returnValueSchema = {
      ...(session.lam.type.kind === 'lambda' ? schemaOf(session.lam.type.returns, session.env) : {}),
      description: 'For success, provide a value of the declared return type, or omit it only to return the exact complete result already staged.',
    };
    const returnReasonSchema = {
      type: 'string',
      description: 'For "blocked": what information is missing. For "failed": what you could not complete and why. Quote relevant observed tool errors; do not invent missing information or claim a recoverable error proves impossibility.',
    };
    const isWriteGuidance = this.options.trainingGuidance?.policyOf(session.lam, null)?.function === 'writeGuidance';
    const withheld = session.lam.withheldTools;
    const canStage = !isWriteGuidance && (!withheld?.includes('eval') ||
      (!!session.lam.projectTransaction && !withheld?.includes('python')));
    const returnResultTool = tool('return_result', RETURN_RESULT_DESCRIPTION,
      { status: { type: 'string', enum: ['success', 'blocked', 'failed'] },
        // The declared result type, as before: it also types how LFM3's XML calls write and read the value (a string
        // result is raw text, other types JSON). This last tool line is the only part of the tool list that differs
        // between calls, right before the call's own opening, so openings still share everything above it.
        value: returnValueSchema,
        reason: returnReasonSchema },
      ['status'],
      { anyOf: [
        { type: 'object',
          properties: { status: { type: 'string', const: 'success' }, value: returnValueSchema, reason: returnReasonSchema },
          required: canStage ? ['status'] : ['status', 'value'],
          additionalProperties: false },
        { type: 'object',
          properties: { status: { type: 'string', enum: ['blocked', 'failed'] }, reason: { ...returnReasonSchema, minLength: 1 } },
          required: ['status', 'reason'],
          additionalProperties: false },
      ] });
    const hasPagedOutput = (session.pages?.size ?? 0) > 0;
    const tools = [
      tool('eval', 'Run TypeScript in this call\'s persistent scope. Declarations persist. A final expression inspects data. A typed top-level return stages the result; finish:true completes the whole call immediately with the fresh typed value of this action\'s final expression or explicit return. Include every required predicate in that value; a later final action cannot revise it.',
        { code: { type: 'string' }, finish: { type: 'boolean', description: 'Finish this function using the fresh typed final expression or explicit return computed in this eval. Omit finish or set false for inspection or staging; true needs a fresh typed final result and cannot reuse an older staged value.' }, timeout_ms: { type: 'integer', minimum: 1,
          description: 'Optional wall-clock deadline, including all time waiting for natural-language children. Omit timeout_ms for nl calls or iterateOn work unless the task requires a deadline; do not guess a duration from the amount of code.' } }, ['code']),
      ...(hasPagedOutput || promptRevision() === '2026-11-22'
        ? [tool('read_page', 'Read one page of output that a tool result cut off, by the ID and page number that result names.',
          { id: { type: 'string' }, page: { type: 'integer', minimum: 1 } }, ['id', 'page'])] : []),
      tool('compact_history', 'Shorten this conversation. Older tool outputs and eval code are replaced by references; the full ' +
        'history stays searchable in your eval scope as transcript. Your note is kept right after the instructions (a newer note ' +
        'replaces it) and is what you continue from: write it so that you can go on from the note alone, with the facts and ' +
        'values you will need, what you have ruled out, and what is left. Long details that are only occasionally needed can ' +
        'stay in transcript.',
        { note: { type: 'string', maxLength: COMPACTION_NOTE_CHARS,
          description: 'What you are doing, what you have found and ruled out, and what is left.' } }, ['note']),
      returnResultTool,
    ];
    if (this.options.fallbacks?.length) tools.splice(1, 0, tool('escalate',
      'Hand this executing call to the next configured model when you cannot reliably finish. State the evidence and work already done; the next model continues in this same scope and must not repeat completed effects.',
      { reason: { type: 'string' }, evidence: { type: 'string' }, attempted_work: { type: 'string' },
        remaining_subproblem: { type: 'string' } }, ['reason', 'evidence', 'attempted_work', 'remaining_subproblem']));
    // read_code is offered when the call has program code, program types, or bound skills (or under the legacy
    // 2026-11-22 prompt revision). edit_code and diff_code are offered only to a call that can change code
    // (functions of its own, edits not denied): elsewhere they were schema for tools that could only be refused.
    const codeReadable = typeof session.codeReadable === 'function' ? session.codeReadable() :
      Object.keys(session.lam.codebase ?? {}).length > 0 ||
      Object.keys(session.lam.typesSrc ?? {}).length > 0 ||
      Object.keys(session.lam.skills?.documents ?? {}).length > 0;
    const codeTools = [
      ...(codeReadable || promptRevision() === '2026-11-22'
        ? [tool('read_code', READ_CODE_DESCRIPTION, { name: { type: 'string' } }, ['name'])] : []),
      ...(session.codeEditable() ? [tool('edit_code', EDIT_CODE_DESCRIPTION,
        { name: { type: 'string' }, find: { type: 'string' }, replace_with: { type: 'string' }, fuzzy: { type: 'boolean' } },
        ['name', 'find', 'replace_with']),
      tool('diff_code', DIFF_CODE_DESCRIPTION, {}, [])] : []),
    ];
    if (codeTools.length) tools.splice(2, 0, ...codeTools);
    if (session.lam.projectTransaction) {
      const writableFolder = session.lam.projectTransaction.folder.access !== 'read';
      const fileTools = [
      tool('list_files', 'List files in the current folder. Paths are relative.',
        { path: { type: 'string' }, pattern: { type: 'string' } }, []),
      tool('search_files', 'Search text files in the current folder and return matching file, line, and context.',
        { query: { type: 'string' }, path: { type: 'string' }, pattern: { type: 'string' }, regex: { type: 'boolean' } }, ['query']),
      tool('read_file', 'Read a file in the current folder, optionally by one-based inclusive line range. The result is the file\'s text; eval reads the same text with await folder.file(path).readText().',
        { path: { type: 'string' }, start_line: { type: 'integer' }, end_line: { type: 'integer' } }, ['path']),
      tool('write_file', 'Create or replace a text file in the current folder.',
        { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']),
      tool('edit_file', 'Replace one exact or uniquely fuzzy span in a file in the current folder.',
        { path: { type: 'string' }, find: { type: 'string' }, replace_with: { type: 'string' }, fuzzy: { type: 'boolean' } },
        ['path', 'find', 'replace_with']),
      tool('delete_file', 'Remove a file or subfolder in the current folder.',
        { path: { type: 'string' } }, ['path']),
      tool('diff_files', 'Inspect changes in the current folder.',
        { path: { type: 'string' } }, []),
      tool('bash', 'Run bash over the current folder. Returns exit code, stdout, stderr, changedPaths (files created or rewritten) and, when files were removed or moved away, removedPaths. Use finite for loops; while, until, C-style for and recursive functions are refused.',
        { command: { type: 'string' } }, ['command']),
      tool('python', 'Run a Python cell over the current folder with pathlib, pandas and sqlite3. Returns its last expression, stdout, stderr, changedPaths (files created or rewritten) and, when files were removed or moved away, removedPaths. Use finite for loops; while and recursion are refused.',
        { code: { type: 'string' }, finish: { type: 'boolean', description: 'Finish this function using the fresh typed final expression or explicit return computed in this eval. Omit finish or set false for inspection or staging; true needs a fresh typed final result and cannot reuse an older staged value.' }, timeout_ms: { type: 'integer', minimum: 1 } }, ['code']),
      tool('delegate', 'Give one subfolder to a directory reducer child with its own context. Its successful file changes are merged into this folder.',
        { path: { type: 'string', description: 'Relative subfolder path.' },
          instructions: { type: 'string', description: 'What the child should do in this subfolder.' },
          returns: { type: 'string', description: 'Optional Natlang result type expression, such as boolean, string, number, or { answer: string }. This is a type, not a prose description of the answer. Defaults to unknown.' } },
        ['path', 'instructions']),
      tool('editor', 'View numbered lines, create a file, replace one exact span, or insert after a line.',
        { command: { type: 'string', enum: ['view', 'create', 'str_replace', 'insert'] }, path: { type: 'string' },
          start_line: { type: 'integer' }, end_line: { type: 'integer' }, file_text: { type: 'string' },
          old_str: { type: 'string' }, new_str: { type: 'string' }, insert_line: { type: 'integer' } },
        ['command', 'path'])];
      const offered = scopedFileToolNames(this.options.fileTools, writableFolder)
        .filter(name => name !== 'delegate' || canGenerateNl(session.runtime.frame));
      tools.splice(2, 0, ...fileTools.filter(item => offered.includes(item.function.name))
        .sort((a, b) => offered.indexOf(a.function.name) - offered.indexOf(b.function.name)));
    }
    if (this.options.hostTools?.length && !session.lam.projectTransaction) {
      const existingNames = new Set(tools.map(item => item.function.name));
      for (const ht of this.options.hostTools) {
        if (existingNames.has(ht.name)) continue;
        tools.push(tool(ht.name, ht.description, ht.parameters, [...(ht.required ?? [])]));
        existingNames.add(ht.name);
      }
    }
    // writeGuidance reads only its consumer/facts arguments and returns the guidance string: offering eval/read_code
    // caused small models to try executing the consumer's task functions instead of returning guidance.
    if (isWriteGuidance)
      return orderedTools(tools.filter(item => item.function.name === 'return_result'));
    // The definition's `withhold:` frontmatter takes those tools out of its calls' schema (the session refuses them too).
    return orderedTools(withheld?.length ? tools.filter(item => !withheld.includes(item.function.name)) : tools);
  }

  tools(session: NativeSession): unknown[] {
    const tools=this.toolsScope(session);
    session.rememberOfferedTools(tools);
    return tools;
  }

  /** The call's signature line, the type aliases it references, and its instructions. */
  private callHeading(session: NativeSession): { signature: string; scopeTypes: string[]; program: string; writes?: string } {
    const lam = session.lam;
    if (lam.type.kind !== 'lambda') throw new TypeError('callHeading needs a function call');
    const program = (lam.originalBody ?? lam.body).replace(/^\n+|\n+$/g, '');
    // A directory reducer's declared files (`writes:`) are part of its declaration, shown with the aliases they name.
    const writes = lam.writes && lam.projectTransaction ? lam.writes : undefined;
    const scopeTypes = referencedTypeAliases([
      ...lam.type.params.fields.map(field => formatType(field.type)), formatType(lam.type.returns), ...(writes ? [writes] : [])
    ], lam.typesSrc, {}, !this.compactCallableScope(session));
    const signature = `${lam.functionName || 'run'}(` +
      lam.type.params.fields.map(field => `${field.name}${field.optional ? '?' : ''}: ${formatTypeScript(field.type)}`).join(', ') +
      `): ${formatType(lam.type.returns)}`;
    return { signature, scopeTypes, program, ...(writes ? { writes } : {}) };
  }

  private compactCallableScope(session: NativeSession): boolean {
    return modelFacing('compact-callable-scope') && largeCallableScope(session.lam.codebase);
  }

  /** The call's opening message: its signature and instructions, then the names eval can use (the call's notes follow,
   * withCallNotes). */
  private scopeOpening(session: NativeSession): string {
    const lam = session.lam;
    if (lam.type.kind !== 'lambda') return 'Scope:';
    const { signature, scopeTypes, program, writes } = this.callHeading(session);
    const writable = Object.values(lam.captures ?? {}).filter(cell => cell.mutable).map(cell => cell.name);
    const services = session.availableServices();
    const noDirectServices = modelFacing('compact-callable-scope') &&
      Object.keys(services).length === 0 && Object.keys(session.runtime.services).length > 0;
    const delegated = this.compactCallableScope(session)
      ? Object.entries(session.runtime.serviceScopes)
        .filter(([name]) => Object.hasOwn(session.runtime.services, name) && !Object.hasOwn(services, name))
        .map(([name, scopes]) => `- ${name}: ${scopes.join(', ')}`)
      : [];
    // What eval can use, by name: a model that reads only this message should know it can call these in code.
    const names = [...lam.type.params.fields.map(field => field.name),
      ...Object.entries(lam.captures ?? {}).filter(([, cell]) => !isAdapterValue(capturedValue(cell))).map(([name]) => name),
      ...Object.keys(lam.codebase), ...Object.keys(services)];
    return [`You are inside this call: ${signature}`,
      ...(writes ? [`The files it writes: ${writes}`] : []),
      ...(delegated.length ? ['', 'Host services bound only in the listed callable scopes:', ...delegated] : []),
      ...scopeTypes, '', 'Instructions:', program,
      ...(lam.handoff ? ['', lam.handoff] : []),
      ...(writable.length ? ['', `Assignments to ${writable.join(', ')} are written back to the caller and can change what sibling calls see. ` +
        'For a judgment, read these values without changing them; use new local variables for calculations. ' +
        'Write them only when the instructions require an update.'] : []),
      ...(names.length ? ['', `In eval you can use ${[...new Set(names)].join(', ')}; the first eval below declares them.`] : []),
      ...(noDirectServices ? ['', 'This call has no directly bound host services. Work from its inputs and the callables available here.'] : []),
      ...(lam.skills?.listing ? ['', lam.skills.listing] : []),
      '', !canGenerateNl(session.runtime.frame)
        ? (largeCallableScope(lam.codebase) ? NL_DEPTH_LIMIT_SEARCH_BUILT_INS_LINE : NL_DEPTH_LIMIT_BUILT_INS_LINE)
        : (largeCallableScope(lam.codebase) ? SEARCH_BUILT_INS_LINE : BUILT_INS_LINE),
    ].join('\n');
  }

  /** Ambient TypeScript declarations for the functions this call can use, with the aliases they reference. */
  private callableDeclarations(session: NativeSession): string[] {
    const lam = session.lam, aliases = new Set<string>(), lines: string[] = [];
    const compact = this.compactCallableScope(session);
    const params = (args: Record<string, string>) => Object.entries(args)
      .map(([key, value]) => `${key.replace(/\?$/, '')}${key.endsWith('?') ? '?' : ''}: ${value}`);
    type Export = { kind: string; args?: Record<string, string>; returns?: string; async?: boolean; type?: string; doc?: string };
    // The author's one-line description of a function, when there is one.
    const doc = (text: unknown, indent: string) => typeof text === 'string' && text.trim() ?
      [`${indent}/** ${text.trim().replace(/\s+/g, ' ').replace(/\*\//g, '* /')} */`] : [];
    const returns = (spec: Export) => spec.async ? `Promise<${spec.returns}>` : String(spec.returns);
    const propertyName = (name: string) => /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
    const propertyTree = (raw: Record<string, unknown>, depth = 0): string => {
      const entries: string[] = [];
      if (raw.kind === 'namespace') {
        for (const [key, child] of Object.entries((raw.codebase ?? {}) as Record<string, Record<string, unknown>>))
          entries.push(`${propertyName(key)}: ${compact && depth >= 1 ? 'unknown' : propertyTree(child, depth + 1)}`);
      } else if (raw.kind === 'module') {
        const exports = (raw.exports ?? {}) as Record<string, Export>;
        for (const [key, spec] of Object.entries(exports)) {
          if (!compact) for (const line of referencedTypeAliases([...Object.values(spec.args ?? {}), spec.returns ?? '', spec.type ?? ''],
            (raw.types ?? {}) as Record<string, string>, (raw.declarations ?? {}) as Record<string, string>, true, false)) aliases.add(line);
          entries.push(spec.kind === 'function' ? `${propertyName(key)}: (${params(spec.args ?? {}).join(', ')}) => ${returns(spec)}` :
            `${propertyName(key)}: ${spec.type ?? 'unknown'}`);
        }
        for (const [key, child] of Object.entries((raw.codebase ?? {}) as Record<string, Record<string, unknown>>))
          entries.push(`${propertyName(key)}: ${compact && depth >= 1 ? 'unknown' : propertyTree(child, depth + 1)}`);
      } else {
        const args = (raw.args ?? {}) as Record<string, string>;
        if (!compact) for (const line of referencedTypeAliases([...Object.values(args), String(raw.returns ?? 'unknown')],
          (raw.types ?? {}) as Record<string, string>)) aliases.add(line);
        entries.push(`(${params(args).join(', ')}) => Promise<${String(raw.returns ?? 'unknown')}>`);
      }
      return `{ ${entries.join('; ')} }`;
    };
    const declare = (name: string, raw: Record<string, unknown>, indent: string, depth = 0): void => {
      const lead = indent ? indent : 'declare ';
      const types = (raw.types ?? {}) as Record<string, string>;
      const members: [string, Record<string, unknown>][] = Object.entries((raw.codebase ?? {}) as Record<string, Record<string, unknown>>);
      const inner: string[] = [];
      if (raw.kind === 'module') {
        const exports = (raw.exports ?? {}) as Record<string, Export>;
        for (const [exportName, spec] of Object.entries(exports)) {
          if (!compact) for (const line of referencedTypeAliases([...Object.values(spec.args ?? {}), spec.returns ?? '', spec.type ?? ''], types,
            (raw.declarations ?? {}) as Record<string, string>, true, false)) aliases.add(line);
          if (exportName === 'default') {
            if (spec.kind === 'function') lines.push(...doc(spec.doc, indent),
              `${lead}function ${name}(${params(spec.args ?? {}).join(', ')}): ${returns(spec)};  // TypeScript`);
          } else if (spec.kind === 'function') inner.push(...doc(spec.doc, ''),
            `function ${exportName}(${params(spec.args ?? {}).join(', ')}): ${returns(spec)};  // TypeScript`);
          else inner.push(`const ${exportName}: ${spec.type ?? 'unknown'};`);
        }
      } else if (raw.kind !== 'namespace') {
        const reducer = raw.subtype === 'directory-reducer';
        const list = params((raw.args ?? {}) as Record<string, string>);
        if (reducer) list.unshift('folder: Folder');
        if (reducer) lines.push(`${indent}/** Directory reducer: calling it uses only its result and discards its file changes; handle.apply(${name}, ...) keeps them. */`);
        else lines.push(...doc(raw.description, indent));
        lines.push(`${lead}function ${name}(${list.join(', ')}): Promise<${raw.returns}>;${reducer ? '' : '  // natural language'}`);
        if (!compact) for (const line of referencedTypeAliases([...Object.values((raw.args ?? {}) as Record<string, string>), String(raw.returns)], types)) aliases.add(line);
      }
      const expand = !compact || (depth === 0 && raw.kind !== 'natlang');
      if (compact && !expand && members.length) {
        lines.push(`${indent}// ${name} also has ${members.length} callable-scope entries. Read its source or inspect properties in eval.`);
      }
      if (!inner.length && (!expand || !members.length)) return;
      lines.push(`${lead}namespace ${name} {`);
      for (const line of inner) lines.push(`${indent}  ${line}`);
      if (expand) for (const [child, item] of members) declare(child, item, `${indent}  `, depth + 1);
      lines.push(`${indent}}`);
    };
    for (const [name, raw] of Object.entries(lam.codebase)) {
      const record = raw as Record<string, unknown>;
      if (lam.subtype !== 'directory-reducer' && record.subtype === 'directory-reducer') continue;
      if (name === 'skills' && lam.skills && record.kind === 'namespace') {
        // Skill names are arbitrary validated identifiers; a hyphenated name cannot be a TypeScript namespace.
        // An object type keeps the model's bracket access (`skills["exact-bookkeeping"]`) both clear and valid.
        lines.push(`declare const skills: ${propertyTree(record)};`);
        continue;
      }
      declare(name, record, '');
    }
    if (compact) return [
      '// Entry points are listed here. Use read_code("namespace") to see its members, read_code("namespace.function") for source,',
      '// or read_code("namespace.function.TypeName") for the exact type there. Nested callables remain available in eval.',
      ...lines,
    ];
    const own = new Set(referencedTypeAliases([...(lam.type.kind === 'lambda' ? [
      ...lam.type.params.fields.map(field => formatType(field.type)), formatType(lam.type.returns)] : [])], lam.typesSrc));
    return [...[...aliases].filter(line => !own.has(line)), ...lines,
    ];
  }

  /** The opening list_files result for a directory reducer: its folder's files, paged when long. */
  private folderListing(session: NativeSession): string {
    return session.pages.show(fileListingText(session.lam.projectTransaction!.folder.listFiles('')));
  }

  /**
   * The opening eval: declarations of everything already in scope, as if the model had written them.
   * Values appear as literals (cut off when large); live objects, services and the folder as comments.
   */
  private scopeReading(session: NativeSession, views: Readonly<Record<string, string | NeuraleseRef>> = {}, sealed?: SealedValues): { code: string; text: string } | undefined {
    const lam = session.lam;
    if (lam.type.kind !== 'lambda') return;
    session.markUntrusted();
    const lines: string[] = [], names: string[] = [];
    const root = lam.projectTransaction?.folder;
    const section = (heading: string, body: string[]) => { if (body.length) lines.push(...(lines.length ? [''] : []), heading, ...body); };
    const declared = (keyword: string, name: string, type: string, value: Value, note = '', kind: 'capture' | 'let' = 'capture'): string => {
      // Host types print as their tag; only a class-like tag (FileHandle, Map) is a usable TypeScript type.
      const shown = /^[a-z]+$/.test(type) && !['string', 'number', 'boolean', 'null'].includes(type) ? 'unknown' : modelTypeSource(type);
      const viewEntry = isNeuraleseRef(value) ? undefined : views[`${kind}:${name}`];
      names.push(name);
      if (viewEntry) {
        const viewShown = renderViewSentinel(session, viewEntry, value);
        if (!sealed) return `${keyword} ${name}: ${shown} = ${viewShown};${viewNote(name)}${note}`;
        const display = valueDisplay(session, sealed, kind, name, true);
        const supplement = renderValue(value, { root, ...display,
          liveIdentity: session.runtime.displayLiveId, untrusted: session.runtime.untrusted, images: session.runtime.images });
        return `${keyword} ${name}: ${shown} = ${viewShown};${viewNote()}${note}\n${supplement}`;
      }
      const display = valueDisplay(session, sealed, kind, name, false);
      const cached = sealed ? sealedRendered.get(sealed)?.get(`${kind}:${name}`) : undefined;
      const expression = cached !== undefined ? cached : scopeExpression(value, root, display.holder, display.budget,
        { nodes: 0, depth: 0, untrusted: session.runtime.untrusted, images: session.runtime.images, whole: display.whole, complete: display.complete });
      if (expression === undefined && display.complete)
        throw decisionInputError(display.complete, 'has no complete literal or registered payload representation');
      return expression === undefined ?
        `declare ${keyword === 'let' ? 'let' : 'const'} ${name}: ${shown};  // live value ${previewValue(value, name, session.runtime.displayLiveId, session.runtime.images, session.runtime.untrusted)}${note}` :
        `${keyword} ${name}: ${shown} = ${expression};${note}`;
    };
    section('// Functions you can call:', this.callableDeclarations(session));
    section('// Provided by the host:', [
      ...Object.entries(session.availableServices()).map(([name, service]) => session.runtime.declarations[name] ?
        `${session.runtime.declarations[name]}  // external service; its calls are recorded as effects` :
        `declare const ${name}: ${undeclaredServiceType(service, 0, name)};  // service; its calls are recorded as effects`),
      ...(lam.projectTransaction ? [...FOLDER_DECLARATIONS, 'declare const folder: Folder;  // your working copy of the input folder'] : []),
    ]);
    const params = lam.type.params.fields.map(field => field.name);
    if (params.length) {
      names.push(...params);
      section('// This call\'s arguments, as its caller gave them:', ['const inputs = read_inputs();', ...lam.type.params.fields.map(field =>
        `const ${field.name}: ${formatTypeScript(field.type)}${field.optional ? ' | undefined' : ''} = inputs.${field.name};`)]);
    }
    section('// Variables of the calling code, captured by this call:', Object.values(lam.captures ?? {}).filter(cell => !cell.skill && !isAdapterValue(capturedValue(cell, !!sealed))).flatMap(cell => {
      let value: Value;
      try { value = cell.get() as Value; } catch { if (sealed) throw decisionInputError(`capture ${cell.name}`, 'cannot be read'); return []; }
      return [declared(cell.mutable ? 'let' : 'const', cell.name, cell.type.startsWith('Live<') ? 'object' : cell.type, value,
        cell.mutable ? ' // assignments are written back to the caller' : '')];
    }));
    section('// Provided by bound skills:', Object.values(lam.captures ?? {}).filter(cell => cell.skill && !isAdapterValue(capturedValue(cell, !!sealed))).flatMap(cell => {
      let value: Value;
      try { value = cell.get() as Value; } catch { if (sealed) throw decisionInputError(`capture ${cell.name}`, 'cannot be read'); return []; }
      return [declared('const', cell.name, cell.type, value, `  // from skill ${cell.skill}`)];
    }));
    section('// Your variables from earlier in this call:', Object.entries(lam.let).map(([name, value]) =>
      declared(session.localMutable(name) ? 'let' : 'const', name, formatType(lam.letTypes[name]!), value, '', 'let')));
    if (lam.return !== MISSING) {
      const stagedText = sealed ? sealedRendered.get(sealed)?.get('staged') : undefined;
      section('// Your staged result:', [`// ${stagedText ?? renderValue(lam.return, { root, ...(sealed ? { complete: 'staged result', whole: true } : {}), liveIdentity: session.runtime.displayLiveId, untrusted: session.runtime.untrusted, images: session.runtime.images })}`]);
    }
    if (!lines.length) return;
    // The arguments appear in the eval's result, not as literals in its code: they come from the caller.
    return { code: lines.join('\n'), text: (params.length ? inputsListing(session, views, sealed) + '\n' : '') +
      (names.length ? `Declared ${names.join(', ')} for the rest of this call.` : 'ok') };
  }

  missing(session: NativeSession): string {
    const lam = session.lam;
    if (lam.type.kind !== 'lambda') return '';
    if (lam.return === MISSING) return `There is no result yet. Answer with return_result: status "success" and a ${formatType(lam.type.returns)}.`;
    const holes = problems(lam.return, lam.type.returns, session.env, 'return').holes;
    return holes.length ? `The staged result is incomplete: ${holes.map(hole => `${hole.path} (${hole.expected ?? ''})`).join(', ')}.` : '';
  }


  /**
   * Judge the refined slots of the result the model proposes, before the call accepts it. `args` is a return_result
   * call; without it the staged result is checked. Undefined when nothing is refined or everything holds; otherwise
   * the failures, already traced.
   */
  private async refinementGate(session: NativeSession, args?: Record<string, unknown>): Promise<RefinementFailure[] | undefined> {
    const options = this.options.refinement, lam = session.lam;
    if (!options || lam.type.kind !== 'lambda') return;
    let value: Value | typeof MISSING = MISSING;
    if (args && Object.hasOwn(args, 'value')) {
      // The structural check belongs to the tool; a value that does not fit is not judged here.
      const attempt = (raw: unknown): Value | typeof MISSING => {
        try { return coerce(raw, lam.type.kind === 'lambda' ? lam.type.returns : lam.type, session.env, 'return'); }
        catch (error) { if (error instanceof Reject) return MISSING; throw error; }
      };
      value = attempt(args.value);
      if (value === MISSING && typeof args.value === 'string') {
        const parsed = literalText(args.value);
        if (parsed) value = attempt(parsed.value);
      }
    } else value = lam.return;
    if (value === MISSING) return;
    const callId = session.runtime.currentCallId ?? null;
    const failures = containsRefinement(lam.type.returns, session.env) ?
      await options.checker.checkValue(value, lam.type.returns, session.env,
        { phase: 'return', judge: options.judge, escalation: options.escalation, callId, signal: session.runtime.signal,
          trace: session.runtime.trace, emit: (kind, data) => { session.runtime.trace.emit(kind, data); } }) : [];
    if (options.returnGuard) failures.push(...await options.returnGuard(session.runtime.options.runId));
    // The definition's postconditions (`ensures:`) once the refined slots hold.
    if (!failures.length && lam.ensures) failures.push(...await lam.ensures(value));
    return failures.length ? failures : undefined;
  }

  /** Real scoring remains available under graph request and completion-token budgets. */
  private readoutScorer(observer?: DecisionScoreObserver) {
    const scorer = decisionScorer(this.driver);
    return scorer ? budgetDecisionScorer(scorer, this.options.modelBudget, observer) : undefined;
  }

  /** Whether an implicit `decisionReadout: 'finite-returns'` call is pure & self-contained (plain data and Neuralese
   * refs only: no folders/files, functions, live services, or helper codebase that require the `eval` tool loop). */
  private isPureDecisionCall(session: NativeSession): boolean {
    const lam = session.lam;
    if (lam.projectTransaction) return false;
    if (lam.codebase && Object.keys(lam.codebase).length > 0) return false;
    return pureDecisionValues([...Object.values(lam.args ?? {}),
      ...Object.values(lam.captures ?? {}).map(cell => capturedValue(cell)), ...Object.values(lam.let ?? {})]);
  }

  /** Whether `decisionReadout` or `jsonReadout` answers this call (no tools: it cannot read its eval scope). Mirrors its conditions. */
  private answeredByReadout(session: NativeSession): boolean {
    const lam = session.lam;
    if (lam.readout === 'json' && lam.type.kind === 'lambda' && lam.subtype === 'function' && !lam.projectTransaction) return true;
    const explicit = lam.readout === 'decision' || lam.readout === 'instant';
    const implicit = !explicit && this.options.decisionReadout === 'finite-returns' && this.isPureDecisionCall(session);
    if ((!explicit && !implicit) || lam.type.kind !== 'lambda' || lam.subtype !== 'function' || lam.projectTransaction) return false;
    let domain: DecisionDomain | null;
    try { domain = decisionDomain(lam.type.returns, session.env); } catch { return false; }
    if (!domain || domain.size < 1) return false;
    if (!(this.options.requireScoredDecision || lam.requireScoredDecision) && this.options.decisionGeneration === 'tool-loop' && !this.readoutScorer()) return false;
    return true;
  }

  /**
   * Validate complete sealed values before optional compaction, then plan the native text supplements. A sealed
   * call never accepts an incomplete plain-text representation; the old opt-out cannot restore partial evidence.
   */
  private sealedValues(session: NativeSession, contextTokens: number | null): SealedValues | undefined {
    if (!this.answeredByReadout(session)) return undefined;
    if (!sealedValuesEnabled()) throw new Error('decision-input-unrepresentable: NATLANG_READOUT_WHOLE_VALUES=0 no longer applies to finite readouts; remove it, pass explicitly reduced input, or use a tool-capable function.');
    const lam = session.lam;
    if (lam.type.kind !== 'lambda') return undefined;
    session.markUntrusted();
    const items: [string, unknown, string][] = [];
    for (const field of lam.type.params.fields) if (Object.hasOwn(lam.args, field.name)) items.push([`arg:${field.name}`, lam.args[field.name], `argument ${field.name}`]);
    for (const cell of Object.values(lam.captures ?? {})) {
      const value = capturedValue(cell, true);
      if (isAdapterValue(value)) requireCompleteNativeRef(value, `capture ${cell.name}`);
      else items.push([`capture:${cell.name}`, value, `capture ${cell.name}`]);
    }
    for (const [name, value] of Object.entries(lam.let)) items.push([`let:${name}`, value, `local ${name}`]);
    const root = lam.projectTransaction?.folder;
    const rendered = new Map<string, string>();
    for (const [key, value, label] of items)
      rendered.set(key, renderValue(value, { root, budget: Infinity, whole: true, complete: label,
        liveIdentity: session.runtime.displayLiveId, untrusted: session.runtime.untrusted, images: session.runtime.images }));
    if (lam.return !== MISSING)
      rendered.set('staged', renderValue(lam.return, { root, budget: Infinity, whole: true, complete: 'staged result',
        liveIdentity: session.runtime.displayLiveId, untrusted: session.runtime.untrusted, images: session.runtime.images }));
    // Compute compaction budgets directly from the already-rendered literals instead of re-serializing every value.
    const hasCompaction = !!(this.options.neuralese?.view || (this.options.neuralese?.capture && supportsNeuralese(this.driver)));
    const budgets: Map<string, number> = hasCompaction
      ? sealedBudgets(items.map(([key]) => [key, rendered.get(key)!] as [string, unknown]), sealedValuesChars(contextTokens),
          (text, budget, onIncomplete) => {
            const literal = text as string;
            if (displayLengthWithSentinels(literal) > budget) onIncomplete();
            return literal;
          })
      : new Map(items.map(([key]) => [key, Infinity]));
    sealedRendered.set(budgets, rendered);
    return budgets;
  }

  /**
   * Answer a finite-typed call by scoring each allowed value as the reply to its opening (native/decision.ts).
   * Up to DECISION_JOINT_OPTIONS values are scored together, each the whole reply; a larger record type is scored field
   * by field, each step's candidates as the start of the reply after the fields chosen before (`stepCandidates`).
   * Returns false when the readout does not apply, so the tool loop runs; a string is a failure, as from run.
   */
  private async decisionReadout(session: NativeSession, opening: Record<string, unknown>[], compactOpening = false): Promise<false | string | void> {
    const lam = session.lam;
    const explicit = lam.readout === 'decision' || lam.readout === 'instant';
    const implicit = !explicit && this.options.decisionReadout === 'finite-returns' && this.isPureDecisionCall(session);
    if ((!explicit && !implicit) || lam.type.kind !== 'lambda' || lam.subtype !== 'function' || lam.projectTransaction) return false;
    const domain = decisionDomain(lam.type.returns, session.env);
    if (domain?.size === 0) return 'decision-empty-domain: the result type has no possible value.';
    const callId = session.runtime.currentCallId ?? null;
    const scoringWork: DecisionUsage[] = [];
    const decide = this.readoutScorer((_request, result) => {
      if (result.status === 'fulfilled') scoringWork.push(result.value);
      session.runtime.trace.emit('decision_request', { call_id: callId, input_rendering: DECISION_INPUT_RENDERING, decision_opening: compactOpening ? 'compact' : 'legacy', ...decisionRequestTrace(result) });
    });
    const usageTrace = () => decisionUsageTrace(aggregateDecisionUsage(scoringWork));
    if (!domain) {
      if (explicit) throw new Error('decision-domain-required: a decision readout needs a finite result type; for a result declared string or number, call fn.among(values) with the options this choice has.');
      return false;
    }
    const requireScored = !!(this.options.requireScoredDecision || lam.requireScoredDecision);
    if (!decide) {
      if (requireScored) throw decisionModelRequired();
      if (this.options.decisionGeneration === 'tool-loop') return false;
    }
    const joint = scoredJointly(domain) ? [...domainValues(domain)] : undefined;
    const replies = joint?.map(item => item.text);
    // The readout offers no tools, so its system turn is the short decision prompt; the tool manual of the opening's
    // system turn stays out (it is most of the opening's tokens). The program's guidance is in the opening message.
    const system = this.options.decisionSystemPrompt?.() ?? DECISION_SYSTEM_PROMPT;
    const question = replies ? decisionPrompt(replies) : decisionFieldsPrompt(domain.arms.map(armForm));
    const messages = [{ role: 'system', content: system }, ...opening.slice(1), { role: 'user', content: question }];
    const encodeOpts = {
      requirePayloads: true,
      images: session.runtime.images,
      inlineImages: supportsImages(this.driver) && inlineImagesEnabled(),
      fallbackReason: supportsImages(this.driver) ? undefined : 'this model backend does not accept inline images; access .bytes/.width/.height in eval',
      toolCallPartArrays: supportsNeuralese(this.driver),
    };
    const encoded = encodeMessages(this.softened(renderPromptMessages(messages, this.options.promptRendering)), encodeOpts);
    const training = this.options.trainingGuidance;
    const guidancePolicy = training?.activePolicy(session);
    const capturedGuidance = training && callId && !guidancePolicy && !training.insidePolicy(session)
      ? await training.requestFor(session, callId, encoded.messages) : undefined;
    if (encoded.blocks && !supportsNeuralese(this.driver))
      throw new NeuraleseUnsupportedError('this model backend cannot carry Neuralese blocks');
    if (!decide) return this.generatedDecision(session, encoded.messages, domain, capturedGuidance, guidancePolicy);
    const started = performance.now();
    const adapters = adapterCells(lam);
    if (adapters.length && !supportsNeuralese(this.driver))
      throw new NeuraleseUnsupportedError('this model backend cannot apply weight adapters');
    // Every call of this function shares its messages before the first tool result (the argument values), or all but
    // the final question when it has none: a server that caches by prefix continues the next call from there.
    const firstValues = encoded.messages.findIndex(message => (message as { role?: unknown }).role === 'tool');
    const cacheMessages = compactOpening ? Math.min(2, encoded.messages.length - 1) : firstValues >= 0 ? firstValues : encoded.messages.length - 1;
    // A reasoned readout (`readout: decision`, the default) first samples the model's own reasoning on the readout's
    // messages, `samples` times, and scores the options after each; `readout: instant` scores them right away.
    const reasoningTemperature = decisionReasoningTemperature(this.options.temperature);
    const unavailable = (error: unknown): false | Promise<false | string | void> => {
      const message = error instanceof Error ? error.message : String(error);
      if (message.startsWith('decision-reasoning-unsupported')) {
        // A scorer that cannot condition on reasoning (an older llama.cpp fork release) reads this function's decisions
        // out without it from now on (traced), rather than scoring the options as if no reasoning had been sampled.
        reasoningRefused.add(this.driver);
        session.runtime.trace.emit('decision_readout', { call_id: callId, phase: 'unavailable', reason: message, fallback: 'instant' });
        return this.decisionReadout(session, opening, compactOpening);
      }
      if (!decisionDeclined(error) && !message.startsWith('decision-open-unsupported')) throw error;
      if (message.startsWith('decision-unsupported') && this.driver.decide) declineScorer(this.driver.decide);
      if (requireScored) {
        session.runtime.trace.emit('decision_readout', { call_id: callId, phase: 'unavailable', reason: message });
        throw decisionModelRequired(`The configured model cannot score this decision: ${message}`);
      }
      const fallback = this.options.decisionGeneration === 'tool-loop' ? 'tool-loop' : 'generated';
      session.runtime.trace.emit('decision_readout', { call_id: callId, phase: 'unavailable', reason: message, fallback });
      return fallback === 'tool-loop' ? false : this.generatedDecision(session, encoded.messages, domain, capturedGuidance, guidancePolicy);
    };
    // Compiled decision fast path (plans/NATLANG_COMPILER.md §6.1 & plans/neuralese/MODERN_DECISION_HEAD_20261129.md):
    // one calibrated scoring pass (optionally in 1-token label mode with Decision LoRA + order-symmetric averaging)
    // settles a confident choice clearing conformal margin and risk floors; otherwise escalates to System-2 reasoning
    // (dropping the Decision LoRA so System-2 runs on the base/program weights).
    const compiledDecision = this.options.compiledDecision;
    let fastPrefill: Awaited<ReturnType<typeof decide>> | undefined;
    if (compiledDecision && joint && replies && replies.length >= 2) {
      const fastMode: 'continuation' | 'label' = compiledDecision.mode ?? 'continuation';
      const bucket = decisionOptionBucket(replies.length);
      const bucketTemp = compiledDecision.temperaturesByOptions?.[bucket];
      const temp = Math.max(1e-6, (typeof bucketTemp === 'number' && Number.isFinite(bucketTemp) && bucketTemp > 0)
        ? bucketTemp : compiledDecision.temperature);
      // Granite-Switch Decision LoRA is scoped strictly to the System-1 fast pass (never carried into System-2).
      const fastAdapters = compiledDecision.adapter
        ? [...adapters, { id: compiledDecision.adapter, scale: 1 }]
        : adapters;
      const baseMeta = {
        cache_messages: cacheMessages,
        ...(callId ? { invocation_id: callId, invocation_role: session.runtime.options.parentCallId ? 'child' as const : 'root' as const } : {}),
        ...(capturedGuidance ? { x_natlang_privileged_context: capturedGuidance } : {}),
        ...(fastAdapters.length ? { adapters: fastAdapters } : {}),
      };
      let rawLogProbs: number[] | undefined;
      let probs: number[] | undefined;
      let fastTokens: number[] | undefined;
      const isValidScore = (s: Awaited<ReturnType<typeof decide>> | undefined) =>
        !!s && s.log_probs.length === replies.length && s.log_probs.every(v => Number.isFinite(v));

      try {
      if (fastMode === 'label') {
        const labelPool = compiledDecision.labels ?? DECISION_LABEL_CODES;
        if (replies.length <= labelPool.length) {
          const labels = labelPool.slice(0, replies.length);
          const prefixMessages = encoded.messages.slice(0, -1);
          const fwdReq: DecisionRequest = {
            messages: [...prefixMessages, { role: 'user', content: labelDecisionPrompt(replies, labels) }],
            options: [...labels],
            open_reply: true,
            ...baseMeta,
          };
          if (compiledDecision.orderSymmetric) {
            const revReplies = [...replies].reverse();
            const revReq: DecisionRequest = {
              messages: [...prefixMessages, { role: 'user', content: labelDecisionPrompt(revReplies, labels) }],
              options: [...labels],
              open_reply: true,
              ...baseMeta,
            };
            const [fwdSettled, revSettled] = await runInFrame(session.runtime.frame, () =>
              scoreMany(decide, [fwdReq, revReq], session.runtime.signal));
            if (fwdSettled?.status === 'rejected') throw fwdSettled.reason;
            if (revSettled?.status === 'rejected') throw revSettled.reason;
            const fwd = fwdSettled?.status === 'fulfilled' ? fwdSettled.value : undefined;
            const rev = revSettled?.status === 'fulfilled' ? revSettled.value : undefined;
            if (isValidScore(fwd) && isValidScore(rev)) {
              const k = replies.length;
              const probsFwd = softmax(fwd!.log_probs.map(lp => lp / temp));
              const probsRev = softmax(rev!.log_probs.map(lp => lp / temp));
              probs = Array.from({ length: k }, (_, i) => 0.5 * (probsFwd[i]! + probsRev[k - 1 - i]!));
              rawLogProbs = Array.from({ length: k }, (_, i) => 0.5 * (fwd!.log_probs[i]! + rev!.log_probs[k - 1 - i]!));
              fastTokens = fwd!.tokens;
            }
          } else {
            const scoredFast = await runInFrame(session.runtime.frame, () => decide(fwdReq, session.runtime.signal));
            if (isValidScore(scoredFast)) {
              rawLogProbs = scoredFast.log_probs;
              probs = softmax(rawLogProbs.map(lp => lp / temp));
              fastTokens = scoredFast.tokens;
            }
          }
        }
      } else {
        const scoredFast = await runInFrame(session.runtime.frame, () => decide({
          messages: encoded.messages, options: replies, ...baseMeta,
        }, session.runtime.signal));
        if (isValidScore(scoredFast)) {
          // Only reuse fastPrefill on System-2 instant fallback when no System-1-only adapter was attached.
          if (!compiledDecision.adapter) fastPrefill = scoredFast;
          rawLogProbs = scoredFast.log_probs;
          probs = softmax(rawLogProbs.map(lp => lp / temp));
          fastTokens = scoredFast.tokens;
        }
      }
      } catch (error) { return unavailable(error); }

      if (probs && rawLogProbs) {
        let bestIdx = 0;
        let secondIdx = 1;
        if (probs[1]! > probs[0]!) { bestIdx = 1; secondIdx = 0; }
        for (let i = 2; i < probs.length; i++) {
          if (probs[i]! > probs[bestIdx]!) { secondIdx = bestIdx; bestIdx = i; }
          else if (probs[i]! > probs[secondIdx]!) { secondIdx = i; }
        }
        const maxProb = probs[bestIdx]!;
        const probMargin = maxProb - probs[secondIdx]!;
        const logitMargin = (rawLogProbs[bestIdx]! - rawLogProbs[secondIdx]!) / temp;
        const entropy = -probs.reduce((sum, p) => sum + (p > 0 ? p * Math.log(p) : 0), 0);
        const confidence = Math.max(0, Math.min(1, 1 - entropy / Math.log(probs.length)));
        let riskTripped = false;
        let riskLabel: string | undefined;
        if (compiledDecision.riskThresholds) {
          for (let i = 0; i < replies.length; i++) {
            const rawLabel = (() => { try { const p = JSON.parse(replies[i]!); return typeof p === 'string' ? p : replies[i]!; } catch { return replies[i]!; } })();
            const floor = compiledDecision.riskThresholds[rawLabel] ?? compiledDecision.riskThresholds[replies[i]!];
            if (floor !== undefined && probs[i]! >= floor && i !== bestIdx) { riskTripped = true; riskLabel = rawLabel; break; }
          }
        }
        const minMargin = compiledDecision.marginThreshold ?? 0;
        const minLogitMargin = compiledDecision.logitMarginThreshold ?? -Infinity;
        if (!riskTripped && maxProb >= compiledDecision.fastThreshold
            && probMargin >= minMargin && logitMargin >= minLogitMargin) {
          const fields = recordMarginals(joint.map(item => item.value), probs);
          session.runtime.trace.emit('decision_readout', {
            call_id: callId, phase: 'scored', fast_path: 'compiled-decision', fast_path_mode: fastMode,
            temperature: temp, bucket,
            prob_margin: probMargin, logit_margin: logitMargin, confidence,
            ...(compiledDecision.adapter ? { fast_path_adapter: compiledDecision.adapter } : {}),
            ...(compiledDecision.orderSymmetric ? { order_symmetric: true } : {}),
            options: replies, log_probs: rawLogProbs, probabilities: probs, tokens: fastTokens ?? null, chosen: bestIdx,
            ...(fields ? { fields } : {}),
            ...usageTrace(),
            duration_ms: Math.round(performance.now() - started),
          });
          lam.return = joint[bestIdx]!.value as Value;
          lam.note = JSON.stringify({ readout: 'decision', fastPath: 'compiled-decision', fastPathMode: fastMode,
            temperature: temp, probMargin, logitMargin, confidence,
            probabilities: Object.fromEntries(replies.map((reply, index) => [reply, probs[index]])) });
          if (!session.finish()) return 'decision readout chose a value the declared type rejects';
          return;
        }
        const escalationReason = riskTripped
          ? `risk-floor:${riskLabel ?? 'unknown'}`
          : maxProb < compiledDecision.fastThreshold
            ? 'below-fast-threshold'
            : probMargin < minMargin
              ? 'below-margin-threshold'
              : 'below-logit-margin-threshold';
        session.runtime.trace.emit('decision_readout', {
          call_id: callId, phase: 'fast_path_escalated', fast_path_escalated: escalationReason,
          fast_path_mode: fastMode, temperature: temp, bucket,
          max_prob: maxProb, prob_margin: probMargin, logit_margin: logitMargin, confidence,
          chosen: bestIdx, options: replies, probabilities: probs, ...usageTrace(),
          ...(compiledDecision.adapter ? { fast_path_adapter: compiledDecision.adapter } : {}),
        });
      }
    }
    const samples = lam.readout === 'instant' || reasoningRefused.has(this.driver) ? 0 :
      decisionSamples(this.options.decisionSamples, reasoningTemperature);
    let reasonings: DecisionReasoning[] = [];
    if (samples > 0) {
      const sampled = await this.decisionReasonings(session, encoded.messages, samples, reasoningTemperature, capturedGuidance, guidancePolicy);
      if (typeof sampled === 'string') return sampled;
      reasonings = sampled;
    }
    // The sample whose choice the call returns when the scorer samples (RL collection), drawn before scoring.
    const action = reasonings.length > 1 && session.runtime.seedPolicy.mode !== 'backend' ?
      deriveSeed(session.runtime.seedPolicy.root!, runSeedKey(session.runtime.options), session.lam.attempts, 'decision-action', 0) % reasonings.length :
      reasonings.length > 1 ? Math.floor(Math.random() * reasonings.length) : 0;
    // Graph turns are the readout's scored turns (the rollout's action turns); its reasoning turns are not actions.
    let turns = 0;
    const scoreOne = async (options: string[], open: boolean, reasoning?: DecisionReasoning) => {
      // model-call-kind: decision-readout -- training/model-call-kinds.json
      const reuseFast = !reasoning && !open && fastPrefill && options === replies;
      const scores = reuseFast ? fastPrefill! : await runInFrame(session.runtime.frame, () => decide({ messages: encoded.messages, options, cache_messages: cacheMessages,
        ...(open ? { open_reply: true } : {}),
        ...(reasoning?.ids?.length ? { reasoning_ids: reasoning.ids } : {}),
        ...(reasoning ? { reasoning: reasoning.text, reasoning_sample: { index: reasoning.index, samples: reasonings.length, action: reasoning.index === action } } : {}),
        ...(callId ? { invocation_id: callId, invocation_role: session.runtime.options.parentCallId ? 'child' as const : 'root' as const } : {}),
        ...(capturedGuidance ? { x_natlang_privileged_context: capturedGuidance } : {}),
        ...(adapters.length ? { adapters } : {}) }, session.runtime.signal));
      if (reuseFast) fastPrefill = undefined;
      if (scores.log_probs.length !== options.length || scores.log_probs.some(value => !Number.isFinite(value)))
        throw new Error('decision readout returned no finite score for every option');
      // Assign the graph turn ordinal on completion so parallel reasoned scorings produce dense, completion-ordered
      // `#turn1..#turnK` nodes matching the trajectory/evidence frames even if a sibling aborts on budget exhaustion.
      const turn = ++turns;
      // A decision readout is a model turn of its call's execution graph, like a generated turn (one per scored step).
      const turnNode = await this.modelTurnNode(session, encoded.messages,
        scores.native_decision_capture ? { raw_response: { x_natlang_rl_capture: scores.native_decision_capture } } : {}, turn, 'decision');
      if (turnNode && scores.x_natlang_native_recorded_turn) activeRecorder()?.linkNativeTurn?.(scores.x_natlang_native_recorded_turn, turnNode);
      if (scores.chosen !== undefined && !(Number.isSafeInteger(scores.chosen) && scores.chosen >= 0 && scores.chosen < options.length))
        throw new Error('decision readout sampled an option outside its option set');
      return { scores, probabilities: softmax(scores.log_probs) };
    };
    const logSoftmax = (logProbs: readonly number[]): number[] => {
      const peak = Math.max(...logProbs);
      const lse = peak + Math.log(logProbs.reduce((sum, lp) => sum + Math.exp(lp - peak), 0));
      return logProbs.map(lp => lp - lse);
    };
    const tieBreakFirst = typeof process !== 'undefined' && (process.env.NATLANG_DECISION_TIEBREAK ?? '').trim() === 'first';
    const chooseOption = (probabilities: readonly number[], sampleLogProbs: readonly (readonly number[])[], options: readonly string[]): number => {
      if (tieBreakFirst) return probabilities.indexOf(Math.max(...probabilities));
      const maxProb = Math.max(...probabilities);
      let tied = probabilities.map((_, index) => index).filter(index => maxProb - probabilities[index]! <= 1e-12);
      if (tied.length <= 1) return tied[0] ?? 0;
      if (sampleLogProbs.length) {
        const normalized = sampleLogProbs.map(logSoftmax);
        const meanLog = new Map(tied.map(index => [index, normalized.reduce((sum, row) => sum + row[index]!, 0) / normalized.length]));
        const maxLog = Math.max(...tied.map(index => meanLog.get(index)!));
        tied = tied.filter(index => maxLog - meanLog.get(index)! <= 1e-12);
        if (tied.length === 1) return tied[0]!;
      }
      const key = hexDigest(JSON.stringify({ question, options }));
      const tieSeed = deriveSeed(session.runtime.seedPolicy.root ?? 0, `${runSeedKey(session.runtime.options)}:${key}`, session.lam.attempts, 'decision-tiebreak', 0);
      return tied[Math.abs(tieSeed) % tied.length]!;
    };
    // The readout's probabilities: the instant readout's softmax, or the mean of the conditional softmaxes after each
    // reasoning sample (the reasoned policy's answer distribution, estimated from `samples` draws). The answer is the
    // most probable option (breaking ties by mean log-probability across samples, then a deterministic seed), or the
    // sampling scorer's choice on the action sample (a draw from that mixture).
    const score = async (options: string[], open: boolean) => {
      if (!reasonings.length) {
        const { scores, probabilities } = await scoreOne(options, open);
        return { scores, probabilities, chosen: scores.chosen ?? chooseOption(probabilities, [scores.log_probs], options) };
      }
      // Wait for all parallel scorings to settle before throwing so any sibling that already wrote a
      // decision_action_frame finishes emitting its model_turn graph node before partial-execution snapshotting.
      const settled = await Promise.allSettled(reasonings.map(reasoning => scoreOne(options, open, reasoning)));
      const rejected = settled.find((item): item is PromiseRejectedResult => item.status === 'rejected');
      if (rejected) throw rejected.reason;
      const each = settled.map(item => (item as PromiseFulfilledResult<Awaited<ReturnType<typeof scoreOne>>>).value);
      const probabilities = options.map((_, index) => each.reduce((sum, item) => sum + item.probabilities[index]!, 0) / each.length);
      const scores = withDecisionUsage({ ...each[action]!.scores,
        log_probs: probabilities.map(probability => Math.log(probability)) }, each.map(item => item.scores));
      const sampled = each[action]!.scores.chosen;
      return { scores, probabilities, chosen: sampled ?? chooseOption(probabilities, each.map(item => item.scores.log_probs), options),
        reasoned: { samples: each.length, action, conditionals: each.map(item => item.probabilities),
          log_probs: each.map(item => item.scores.log_probs) } };
    };
    const reasoningTrace = () => reasonings.length ? { reasoning: reasonings.map(item => ({ text: item.text,
      truncated: item.truncated, completion_tokens: item.completionTokens })) } : {};
    if (joint) {
      let result;
      try { result = await score(replies!, false); } catch (error) { return unavailable(error); }
      const { scores, probabilities, chosen } = result;
      const fields = recordMarginals(joint.map(item => item.value), probabilities);
      session.runtime.trace.emit('decision_readout', { call_id: callId, phase: 'scored', options: replies,
        log_probs: scores.log_probs, probabilities, tokens: scores.tokens ?? null, chosen,
        ...(fields ? { fields } : {}), ...('reasoned' in result ? { reasoned: result.reasoned, ...reasoningTrace() } : {}),
        ...(scores.reply_frame ? { reply_frame: scores.reply_frame, reply_masses: scores.reply_masses } : {}),
        ...usageTrace(),
        duration_ms: Math.round(performance.now() - started),
        ...(scores.batch ? { batch_id: scores.batch.batch_id, batch_size: scores.batch.batch_size } : {}) });
      lam.return = joint[chosen]!.value as Value;
      lam.note = JSON.stringify({ readout: 'decision', ...(reasonings.length ? { reasoned: reasonings.length } : {}),
        probabilities: Object.fromEntries(replies!.map((reply, index) => [reply, probabilities[index]])) });
      if (!session.finish()) return 'decision readout chose a value the declared type rejects';
      return;
    }
    // Field by field: each step scores the candidates that continue the reply chosen so far, as open replies.
    let paths: DecisionPath[] = domain.arms.map((_, arm) => ({ arm, chosen: [] }));
    const steps: Record<string, unknown>[] = [];
    const fields: Record<string, { value: string; probability: number }[]> = {};
    let confidence = 1, finished: DecisionPath | undefined;
    while (!finished) {
      const candidates = stepCandidates(domain, paths);
      let chosen = 0, probabilities = [1];
      if (candidates.length > 1) {
        let result;
        try { result = await score(candidates.map(candidate => candidate.text), true); } catch (error) { return unavailable(error); }
        ({ chosen, probabilities } = result);
        steps.push({ options: candidates.map(candidate => candidate.text), log_probs: result.scores.log_probs, probabilities, chosen,
          tokens: result.scores.tokens ?? null, ...decisionUsageTrace(result.scores), ...('reasoned' in result ? { reasoned: result.reasoned } : {}) });
      }
      confidence *= probabilities[chosen]!;
      candidates.forEach((candidate, index) => {
        if (candidate.key === undefined) return;
        (fields[candidate.key] ??= []).push({ value: JSON.stringify(candidate.value), probability: probabilities[index]! });
      });
      const pick = candidates[chosen]!;
      if (pick.complete) finished = pick.paths[0]!;
      else paths = pick.paths;
    }
    const value = pathValue(domain, finished), text = domainMatch(domain, value)!.text;
    session.runtime.trace.emit('decision_readout', { call_id: callId, phase: 'scored', mode: 'fields', options: [text],
      probabilities: [confidence], chosen: 0, steps, fields, ...reasoningTrace(),
      ...usageTrace(), duration_ms: Math.round(performance.now() - started) });
    lam.return = value as Value;
    lam.note = JSON.stringify({ readout: 'decision', mode: 'fields', ...(reasonings.length ? { reasoned: reasonings.length } : {}),
      probability: confidence, fields });
    if (!session.finish()) return 'decision readout chose a value the declared type rejects';
  }

  /** One recording boundary for actual generation replies, shared by tool turns and JSON decision readouts. */
  private recordGeneratedTurn(messages: readonly unknown[], tools: unknown[], response: ModelTurn, turn: number,
    turnNode: string | undefined, driver = this.driver, actor = this.options.actor ?? { id: this.driver.name || 'model', revision: null },
    decisionReasoning?: { index: number; samples: number }): void {
    const recorder = activeRecorder();
    const recordedTurn = response.raw_response?.x_natlang_recorded_turn;
    const recordedNative = response.raw_response?.x_natlang_native_recorded_turn;
    if (turnNode && typeof recordedTurn === 'string' && recordedTurn !== recordedNative) recorder?.linkTurn?.(recordedTurn, turnNode);
    if (recorder && !supportsNeuralese(driver)) recorder.record({ messages: structuredClone(messages) as unknown[],
      tools: structuredClone(tools), actor: { ...actor },
      ...(this.options.actor ? { initial_actor: { ...this.options.actor } } : {}), ...(turnNode ? { graph_turn: turnNode } : {}),
      reply: { role: 'assistant', content: response.text ?? null,
        ...(response.raw_calls ? { tool_calls: structuredClone(response.raw_calls) } : response.calls?.length ? {
        tool_calls: response.calls.map(([name, args], index) => ({ id: `call_${turn}_${index}`, type: 'function',
          function: { name, arguments: JSON.stringify(args) } })) } : {}),
        ...(typeof response.reasoning === 'string' ? { reasoning_content: response.reasoning } : {}) }, blocks: [],
      ...(decisionReasoning ? { decision_reasoning: { ...decisionReasoning } } : {}) });
  }

  /**
   * The reasoning of a reasoned decision readout: `samples` generation turns on the readout's own messages (no tools),
   * as the model replies to them, each its own seed; the reasoning of each reply is kept (its answer after the reasoning
   * is not: the options are scored after the reasoning instead). A string is a failure, as from run.
   */
  private async decisionReasonings(session: NativeSession, messages: unknown[], samples: number, temperature: number | undefined,
    privilegedContext?: ModelTurnRequest['privileged_context'], guidancePolicy?: ModelTurnRequest['guidance_policy']): Promise<string | DecisionReasoning[]> {
    const callId = session.runtime.currentCallId ?? null;
    const budgetStop = (): string => {
      session.runtime.trace.emit('model_incomplete', { call_id: callId, turn: 0, reason: 'budget_exhausted', evidence: 'decision reasoning model budget exhausted' });
      return 'budget: decision reasoning model budget exhausted';
    };
    const callBudget = session.lam.budget;
    const maxTurns = callBudget?.maxTurns ?? this.options.maxTurns;
    const maxTokens = callBudget?.maxTokens ?? this.options.maxTokens;
    const turnTokens = callBudget?.turnTokens ?? this.options.turnTokens;
    const configuredContext = callBudget?.contextTokens ?? this.options.contextTokens;
    const contextTokens = configuredContext === undefined ? await defaultContextBudget(this.driver) : configuredContext;
    if (maxTurns === 0 || maxTokens === 0) return budgetStop();
    const adapters = adapterCells(session.lam);
    if (adapters.length && !supportsNeuralese(this.driver)) throw new NeuraleseUnsupportedError('this model backend cannot apply weight adapters');
    const perTurn = turnTokens ?? (contextTokens == null ? null : Math.floor(contextTokens / 4));
    const limit = maxTokens === undefined ? perTurn : perTurn === null ? maxTokens : Math.min(perTurn, maxTokens);
    const actor = this.options.actor ?? { id: this.driver.name || 'model', revision: null };
    const modelBudget = guidancePolicy ? undefined : this.options.modelBudget;
    const one = async (index: number): Promise<string | DecisionReasoning> => {
      const turn = index + 1;
      const request: ModelTurnRequest = { messages, tools: [], max_tokens: limit, decision_reasoning: { index, samples },
        ...(callId ? { invocation_id: callId } : {}), ...(adapters.length ? { adapters } : {}),
        ...(session.executionOccurrence() ? { native_execution_occurrence: session.executionOccurrence() } : {}),
        ...(privilegedContext ? { privileged_context: privilegedContext } : {}), ...(guidancePolicy ? { guidance_policy: guidancePolicy } : {}),
        ...(temperature === undefined ? {} : { temperature }),
        seed: session.runtime.seedPolicy.mode === 'backend' ? null :
          deriveSeed(session.runtime.seedPolicy.root!, runSeedKey(session.runtime.options), session.lam.attempts, 'decision-reasoning', index) };
      const reservation = await modelBudget?.reserve(request.max_tokens ?? null, session.runtime.signal);
      if (modelBudget && !reservation) return budgetStop();
      if (reservation) request.max_tokens = reservation.limit;
      const started = performance.now();
      let response: ModelTurn;
      session.runtime.trace.emit('model_request', { call_id: callId, phase: 'start', turn, actor: this.options.actor, decision_reasoning: { index, samples } });
      try {
        // model-call-kind: decision-reasoning -- training/model-call-kinds.json
        response = await runInFrame(session.runtime.frame, () => this.driver(request, session.runtime.signal,
          this.options.onDelta ? { onDelta: delta => this.options.onDelta!(turn, delta) } : undefined));
        reservation?.finish(response.completion_tokens);
      } catch (error) {
        reservation?.finish();
        const failureEvidence=providerFailureEvidence(error);
        session.runtime.trace.emit('model_request', { call_id: callId, phase: 'error', turn,
          duration_ms: Math.round(performance.now() - started), error: String(error) });
        throw error;
      }
      session.runtime.trace.emit('model_request', { call_id: callId, phase: 'end', turn, actor: this.options.actor,
        duration_ms: Math.round(performance.now() - started), prompt_tokens: response.prompt_tokens ?? null,
        completion_tokens: response.completion_tokens ?? null, ...(response.cached_tokens === undefined ? {} : { cached_tokens: response.cached_tokens }),
        decision_reasoning: { index, samples } });
      // No model_turn graph node: the reasoning is not one of the call's actions (rollout turns count the scored
      // decision turns, whose captured prompts hold this reasoning's tokens); the recorder keeps it, marked.
      this.recordGeneratedTurn(messages, [], response, turn, undefined, this.driver, actor, { index, samples });
      const ids = sampledIds(response);
      return { index, text: replyReasoning(response), truncated: response.truncated === true,
        completionTokens: response.completion_tokens ?? null, ...(ids ? { ids } : {}) };
    };
    // Wait for all parallel reasoning generations to settle before throwing so no sibling appends evidence after unwinding.
    const settled = await Promise.allSettled(Array.from({ length: samples }, (_, index) => one(index)));
    const rejected = settled.find((item): item is PromiseRejectedResult => item.status === 'rejected');
    if (rejected) throw rejected.reason;
    const sampled = settled.map(item => (item as PromiseFulfilledResult<string | DecisionReasoning>).value);
    session.runtime.checkInterruption();
    const failed = sampled.find(item => typeof item === 'string');
    return failed !== undefined ? failed as string : sampled as DecisionReasoning[];
  }

  /** Generate on the very same short JSON decision surface used by the scored student. No probabilities are inferred. */
  private async generatedDecision(session: NativeSession, messages: unknown[], domain: DecisionDomain,
    privilegedContext?: ModelTurnRequest['privileged_context'], guidancePolicy?: ModelTurnRequest['guidance_policy']): Promise<string | void> {
    const callId = session.runtime.currentCallId ?? null;
    const fail = (detail: string): string => {
      const message = `decision-generation-invalid: ${detail} Reply with one of the offered JSON values and nothing else.`;
      session.runtime.trace.emit('decision_readout', { call_id: callId, phase: 'rejected', reason: message });
      return message;
    };
    const budgetStop = (): string => {
      session.runtime.trace.emit('model_incomplete', { call_id: callId, turn: 0, reason: 'budget_exhausted', evidence: 'decision generation model budget exhausted' });
      return 'budget: decision generation model budget exhausted';
    };
    const callBudget = session.lam.budget;
    const maxTurns = callBudget?.maxTurns ?? this.options.maxTurns;
    const maxTokens = callBudget?.maxTokens ?? this.options.maxTokens;
    const turnTokens = callBudget?.turnTokens ?? this.options.turnTokens;
    const configuredContext = callBudget?.contextTokens ?? this.options.contextTokens;
    const contextTokens = configuredContext === undefined ? await defaultContextBudget(this.driver) : configuredContext;
    if (maxTurns === 0 || maxTokens === 0) return budgetStop();
    const adapters = adapterCells(session.lam);
    if (adapters.length && !supportsNeuralese(this.driver)) throw new NeuraleseUnsupportedError('this model backend cannot apply weight adapters');
    const perTurn = turnTokens ?? (contextTokens == null ? null : Math.floor(contextTokens / 4));
    const limit = maxTokens === undefined ? perTurn : perTurn === null ? maxTokens : Math.min(perTurn, maxTokens);
    const request: ModelTurnRequest = { messages, tools: [], max_tokens: limit,
      ...(callId ? { invocation_id: callId } : {}), ...(adapters.length ? { adapters } : {}),
      ...(session.executionOccurrence() ? { native_execution_occurrence: session.executionOccurrence() } : {}),
      ...(privilegedContext ? { privileged_context: privilegedContext } : {}), ...(guidancePolicy ? { guidance_policy: guidancePolicy } : {}),
      ...(this.options.temperature === undefined ? {} : { temperature: this.options.temperature }),
      seed: session.runtime.seedPolicy.mode === 'backend' ? null : deriveSeed(session.runtime.seedPolicy.root!, runSeedKey(session.runtime.options), session.lam.attempts, 'model-turn', 0) };
    const modelBudget = guidancePolicy ? undefined : this.options.modelBudget;
    const reservation = await modelBudget?.reserve(request.max_tokens ?? null, session.runtime.signal);
    if (modelBudget && !reservation) return budgetStop();
    if (reservation) request.max_tokens = reservation.limit;
    const started = performance.now();
    let response: ModelTurn;
    session.runtime.trace.emit('model_request', { call_id: callId, phase: 'start', turn: 1, actor: this.options.actor });
    try {
      // model-call-kind: decision-generation -- training/model-call-kinds.json
      response = await runInFrame(session.runtime.frame, () => this.driver(request, session.runtime.signal,
        this.options.onDelta ? { onDelta: delta => this.options.onDelta!(1, delta) } : undefined));
      reservation?.finish(response.completion_tokens);
    } catch (error) {
      reservation?.finish();
      session.runtime.trace.emit('model_request', { call_id: callId, phase: 'error', turn: 1,
        duration_ms: Math.round(performance.now() - started), error: String(error) });
      throw error;
    }
    session.runtime.trace.emit('model_request', { call_id: callId, phase: 'end', turn: 1, actor: this.options.actor,
      duration_ms: Math.round(performance.now() - started), prompt_tokens: response.prompt_tokens ?? null,
      completion_tokens: response.completion_tokens ?? null, ...(response.cached_tokens === undefined ? {} : { cached_tokens: response.cached_tokens }) });
    const turnNode = await this.modelTurnNode(session, messages, response, 1, undefined, this.options.actor ?? { id: this.driver.name || 'model', revision: null });
    this.recordGeneratedTurn(messages, [], response, 1, turnNode);
    await this.nativeWriteOrigins(response, session, 1, turnNode);
    const recorded = response.raw_response?.x_natlang_native_recorded_turn;
    if (turnNode && typeof recorded === 'string') activeRecorder()?.linkNativeTurn?.(recorded, turnNode);
    session.runtime.checkInterruption();
    if (reservation?.limit != null && response.completion_tokens !== undefined && response.completion_tokens > reservation.limit) return budgetStop();
    if (response.malformed_call) return fail(response.malformed_call === SECOND_THINK_CLOSE ?
      'the generated choice closed its reasoning a second time.' : 'the generated choice held tool-call markup.');
    if (response.truncated || response.protocol_failure || response.calls?.length || response.raw_calls?.length || typeof response.text !== 'string')
      return fail('the generated choice must be complete JSON text');
    let value: unknown;
    try { value = JSON.parse(response.text); } catch { return fail('the generated choice is not valid JSON'); }
    const match = domainMatch(domain, value);
    if (!match) return fail('the generated choice is outside the offered values');
    const offered = scoredJointly(domain) ? [...domainValues(domain)].map(item => item.text) : undefined;
    session.runtime.trace.emit('decision_readout', { call_id: callId, phase: 'generated',
      ...(offered ? { options: offered, chosen: offered.indexOf(match.text) } : { options: [match.text], chosen: 0, mode: 'fields' }),
      duration_ms: Math.round(performance.now() - started), scored: false });
    session.lam.return = match.value as Value;
    session.lam.note = JSON.stringify({ readout: 'decision', source: 'generated', scored: false });
    if (!session.finish()) return fail('the generated choice does not satisfy the declared return type');
  }

  /**
   * Direct structured JSON readout (`readout: json`): runs without the REPL/tool manual on the compact opening,
   * validates and coerces the JSON reply against the declared return type, and allows one targeted repair turn.
   */
  private async jsonReadout(session: NativeSession, opening: Record<string, unknown>[]): Promise<false | string | void> {
    const lam = session.lam;
    if (lam.readout !== 'json' || lam.type.kind !== 'lambda' || lam.subtype !== 'function' || lam.projectTransaction) return false;
    const callId = session.runtime.currentCallId ?? null;
    const budgetStop = (): string => {
      session.runtime.trace.emit('model_incomplete', { call_id: callId, turn: 0, reason: 'budget_exhausted', evidence: 'json readout model budget exhausted' });
      return 'budget: json readout model budget exhausted';
    };
    const callBudget = lam.budget;
    const maxTurns = callBudget?.maxTurns ?? this.options.maxTurns;
    const maxTokens = callBudget?.maxTokens ?? this.options.maxTokens;
    const turnTokens = callBudget?.turnTokens ?? this.options.turnTokens;
    const configuredContext = callBudget?.contextTokens ?? this.options.contextTokens;
    const contextTokens = configuredContext === undefined ? await defaultContextBudget(this.driver) : configuredContext;
    if (maxTurns === 0 || maxTokens === 0) return budgetStop();
    const guidancePolicy = this.options.trainingGuidance?.activePolicy(session);
    const modelBudget = guidancePolicy ? undefined : this.options.modelBudget;
    const system = this.options.decisionSystemPrompt?.() ?? DECISION_SYSTEM_PROMPT;
    const typeText = formatTypeScript(lam.type.returns);
    const question = `Reply with one raw JSON value matching the declared return type:\n${typeText}`;
    const rawMessages: Record<string, unknown>[] = [{ role: 'system', content: system }, ...opening.slice(1), { role: 'user', content: question }];
    const encodeOpts = {
      requirePayloads: true,
      images: session.runtime.images,
      inlineImages: supportsImages(this.driver) && inlineImagesEnabled(),
      fallbackReason: supportsImages(this.driver) ? undefined : 'this model backend does not accept inline images; access .bytes/.width/.height in eval',
      toolCallPartArrays: supportsNeuralese(this.driver),
    };
    const encoded = encodeMessages(this.softened(renderPromptMessages(rawMessages, this.options.promptRendering)), encodeOpts);
    if (encoded.blocks && !supportsNeuralese(this.driver))
      throw new NeuraleseUnsupportedError('this model backend cannot carry Neuralese blocks');
    const messages: Record<string, unknown>[] = [...(encoded.messages as Record<string, unknown>[])];
    const adapters = adapterCells(lam);
    if (adapters.length && !supportsNeuralese(this.driver)) throw new NeuraleseUnsupportedError('this model backend cannot apply weight adapters');
    const perTurn = turnTokens ?? (contextTokens == null ? null : Math.floor(contextTokens / 4));
    const limit = maxTokens === undefined ? perTurn : perTurn === null ? maxTokens : Math.min(perTurn, maxTokens);
    const maxAttempts = Math.min(3, maxTurns ?? 2);
    const responseFormat = this.options.structuredGrammar === false ? undefined :
      jsonSchemaResponseFormat(lam.type.returns, session.env, lam.functionName || 'natlang_result');

    const parseJsonText = (raw: string): { ok: true; value: unknown } | { ok: false; error: string } => {
      const trimmed = raw.trim();
      const tryParse = (text: string) => {
        try { return { ok: true as const, value: JSON.parse(text) }; } catch { return undefined; }
      };
      const direct = tryParse(trimmed);
      if (direct) return direct;
      const fenced = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/i);
      if (fenced) {
        const inner = tryParse(fenced[1]!.trim());
        if (inner) return inner;
      }
      const pairs: readonly [string, string][] =
        trimmed.indexOf('[') !== -1 && (trimmed.indexOf('{') === -1 || trimmed.indexOf('[') < trimmed.indexOf('{'))
          ? [['[', ']'], ['{', '}']] : [['{', '}'], ['[', ']']];
      for (const [open, close] of pairs) {
        const start = trimmed.indexOf(open);
        const end = trimmed.lastIndexOf(close);
        if (start !== -1 && end > start) {
          const sliced = tryParse(trimmed.slice(start, end + 1));
          if (sliced) return sliced;
        }
      }
      return { ok: false, error: 'reply is not valid JSON' };
    };

    let lastError = 'json-readout-invalid: no valid JSON reply produced';
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const sentMessages = [...messages];
      const request: ModelTurnRequest = { messages: sentMessages, tools: [], max_tokens: limit,
        ...(responseFormat ? { response_format: responseFormat } : {}),
        ...(callId ? { invocation_id: callId } : {}), ...(adapters.length ? { adapters } : {}),
        ...(session.executionOccurrence() ? { native_execution_occurrence: session.executionOccurrence() } : {}),
        ...(guidancePolicy ? { guidance_policy: guidancePolicy } : {}),
        ...(this.options.temperature === undefined ? {} : { temperature: this.options.temperature }),
        seed: session.runtime.seedPolicy.mode === 'backend' ? null : deriveSeed(session.runtime.seedPolicy.root!, runSeedKey(session.runtime.options), session.lam.attempts, 'json-readout', attempt - 1) };
      const reservation = await modelBudget?.reserve(request.max_tokens ?? null, session.runtime.signal);
      if (modelBudget && !reservation) return budgetStop();
      if (reservation) request.max_tokens = reservation.limit;
      const started = performance.now();
      let response: ModelTurn;
      session.runtime.trace.emit('model_request', { call_id: callId, phase: 'start', turn: attempt, actor: this.options.actor });
      try {
        // model-call-kind: json-readout -- training/model-call-kinds.json
        response = await runInFrame(session.runtime.frame, () => this.driver(request, session.runtime.signal,
          this.options.onDelta ? { onDelta: delta => this.options.onDelta!(attempt, delta) } : undefined));
        reservation?.finish(response.completion_tokens);
      } catch (error) {
        reservation?.finish();
        session.runtime.trace.emit('model_request', { call_id: callId, phase: 'error', turn: attempt,
          duration_ms: Math.round(performance.now() - started), error: String(error) });
        throw error;
      }
      session.runtime.trace.emit('model_request', { call_id: callId, phase: 'end', turn: attempt, actor: this.options.actor,
        duration_ms: Math.round(performance.now() - started), prompt_tokens: response.prompt_tokens ?? null,
        completion_tokens: response.completion_tokens ?? null, ...(response.cached_tokens === undefined ? {} : { cached_tokens: response.cached_tokens }) });
      const turnNode = await this.modelTurnNode(session, sentMessages, response, attempt, undefined, this.options.actor ?? { id: this.driver.name || 'model', revision: null });
      this.recordGeneratedTurn(sentMessages, [], response, attempt, turnNode);
      await this.nativeWriteOrigins(response, session, attempt, turnNode);
      const recorded = response.raw_response?.x_natlang_native_recorded_turn;
      if (turnNode && typeof recorded === 'string') activeRecorder()?.linkNativeTurn?.(recorded, turnNode);
      session.runtime.checkInterruption();
      if (reservation?.limit != null && response.completion_tokens !== undefined && response.completion_tokens > reservation.limit) return budgetStop();

      const text = typeof response.text === 'string' ? response.text : '';
      let failureDetail: string | undefined;
      if (response.truncated || response.protocol_failure || response.malformed_call || response.calls?.length || response.raw_calls?.length || !text.trim()) {
        failureDetail = response.malformed_call ?? 'reply must be a single complete JSON value with no tool calls';
      } else {
        const parsed = parseJsonText(text);
        if (!parsed.ok) {
          failureDetail = parsed.error;
        } else {
          try {
            const coerced = coerce(parsed.value, lam.type.returns, session.env, 'return') as Value;
            const refFail = session.refinementCheck ? await session.refinementCheck(coerced, lam.type.returns, 'return') : undefined;
            if (refFail) {
              failureDetail = refFail.message;
            } else {
              session.lam.return = coerced;
              session.lam.note = JSON.stringify({ readout: 'json', attempts: attempt });
              session.runtime.trace.emit('json_readout', { call_id: callId, phase: 'completed', attempts: attempt, duration_ms: Math.round(performance.now() - started) });
              if (session.finish()) return;
              failureDetail = 'value does not satisfy the declared return type';
            }
          } catch (err) {
            failureDetail = err instanceof Reject ? err.message : String((err as Error)?.message ?? err);
          }
        }
      }
      lastError = `json-readout-invalid: ${failureDetail}`;
      session.runtime.trace.emit('json_readout', { call_id: callId, phase: 'rejected', attempt, reason: lastError });
      if (attempt < maxAttempts) {
        const attemptedTools = [
          ...(response.calls ?? []).map(([name]) => name),
          ...(response.raw_calls ?? []).map(c => {
            const rec = c as { name?: unknown; function?: { name?: unknown } } | null;
            return typeof rec?.name === 'string' ? rec.name : typeof rec?.function?.name === 'string' ? rec.function.name : '';
          }),
        ].filter(Boolean);
        const assistantSummary = response.truncated
          ? `[truncated incomplete JSON reply after ${response.completion_tokens ?? text.length} tokens]`
          : text.trim()
            ? (text.length > 2000 ? `${text.slice(0, 1000)}\n...[truncated ${text.length - 1500} chars]...\n${text.slice(-500)}` : text)
            : attemptedTools.length > 0
              ? `[rejected forbidden tool call: ${attemptedTools.join(', ')}]`
              : '[empty reply]';
        const noToolsHint = attemptedTools.length > 0
          ? ' No tools or eval exist in this call; do NOT call any tool.'
          : '';
        const repairPrompt = response.truncated
          ? `Previous reply hit the token limit before completing valid JSON. Reply with ONLY the compact JSON value matching ${typeText}, with no extra prose or repetition.`
          : `Invalid reply (${failureDetail}).${noToolsHint} Reply with ONLY one valid JSON value matching ${typeText}, with nothing else.`;
        messages.push({ role: 'assistant', content: assistantSummary });
        messages.push({ role: 'user', content: repairPrompt });
      }
    }
    return lastError;
  }

  /** How program guidance states are primed: `call` (default: at their real position in the call that uses them) or
   * `text` (written from the text alone, from position 0): the agent option, else NATLANG_GUIDANCE_PRIMING. */
  private guidancePriming(): 'call' | 'text' {
    const value = this.options.guidancePriming ??
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_GUIDANCE_PRIMING;
    return value === 'text' ? 'text' : 'call';
  }

  /** Prime this call's program guidance in its opening (`runtimeProgramGuidance` left a text-written placeholder):
   * the state the call and every later call of the same guidance read. A failed priming keeps the text write, traced. */
  private async primeGuidance(session: NativeSession, messages: Record<string, unknown>[]): Promise<void> {
    const job = session.guidancePrime;
    if (!job) return;
    session.guidancePrime = undefined;
    const neuralese = this.options.neuralese!;
    let id = job.placeholder;
    try {
      const meta = await neuralese.prime!({ messages: structuredClone(this.softened(messages)), tools: this.toolsScope(session) },
        job.placeholder, job.text, 'Neuralese<ProgramGuidance>');
      const stored = await neuralese.store.getNativeState?.(meta.id);
      if (!stored || stored.metadata.text !== job.text) throw new Error('the primed guidance state differs from its text');
      await pinNativeProgramGuidance(neuralese.store, meta.id);
      id = meta.id;
      const from = nativeStateSentinel(job.placeholder), to = nativeStateSentinel(id);
      for (const message of messages) if (typeof message.content === 'string' && message.content.includes(from))
        message.content = message.content.split(from).join(to);
    } catch (error) {
      session.runtime.trace.emit('program_guidance', { call_id: session.runtime.currentCallId ?? null, priming: 'text',
        error: String((error as Error)?.message ?? error).slice(0, 300) });
    } finally { job.settle(id); }
  }

  /** Configured share in `[0, 1]` of calls whose function instructions are primed into soft native states. */
  private softInstructionShare(): number {
    const raw = this.options.softInstructionShare ??
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_SOFT_INSTRUCTION_SHARE;
    if (raw === undefined || raw === null || raw === '') return 0;
    const value = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(value) && value > 0 ? Math.min(1, value) : 0;
  }

  /** Deterministically decide whether this call's instructions should be softened under `share`. */
  private shouldPrimeSoftInstruction(session: NativeSession, instructions: string, share: number): boolean {
    if (share <= 0) return false;
    if (share >= 1) return true;
    const key = `soft-instruction:${session.runtime.options.runId}:${session.lam.functionName ?? ''}:${hexDigest(instructions)}`;
    return (parseInt(hexDigest(key).slice(0, 8), 16) / 0x100000000) < share;
  }

  /** Prime this call's plain-text function instructions in its opening message via `native.init-body` on a configurable
   * share of calls (`softInstructionShare` / `NATLANG_SOFT_INSTRUCTION_SHARE`), recording a `block_write` node carrying
   * `source_capture` so RL learners backpropagate through the soft instruction state. */
  private async primeSoftInstruction(session: NativeSession, messages: Record<string, unknown>[], activePolicy: unknown): Promise<void> {
    const share = this.softInstructionShare();
    if (share <= 0 || activePolicy) return;
    const neuralese = this.options.neuralese;
    if (!neuralese?.prime || !neuralese?.port || !supportsNeuralese(this.driver)) return;
    if (session.runtime.frame?.weights?.soft?.instructions) return;
    if (session.lam.type.kind !== 'lambda') return;
    const instructions = (session.lam.originalBody ?? session.lam.body).replace(/^\n+|\n+$/g, '');
    if (!instructions.trim() || instructions.includes('<|neuralese|>') || nativeStateSentinelIds(instructions).length > 0) return;
    if (!this.shouldPrimeSoftInstruction(session, instructions, share)) return;
    const needle = `Instructions:\n${instructions}`;
    let occurrences = 0;
    let targetIndex = -1;
    for (let i = 0; i < messages.length; i++) {
      const content = messages[i]?.content;
      if (typeof content !== 'string') continue;
      let at = content.indexOf(needle);
      while (at >= 0) {
        occurrences += 1;
        if (messages[i]?.role === 'user') targetIndex = i;
        at = content.indexOf(needle, at + needle.length);
      }
    }
    if (occurrences !== 1 || targetIndex < 0) return;
    const callId = session.runtime.currentCallId ?? session.runtime.options.runId;
    try {
      const placeholder = await neuralese.port.write(instructions);
      const withPlaceholder = structuredClone(messages);
      const targetContent = withPlaceholder[targetIndex]!.content as string;
      withPlaceholder[targetIndex]!.content = targetContent.split(needle).join(`Instructions:\n${nativeStateSentinel(placeholder.id)}`);
      const meta = await neuralese.prime(
        { messages: this.softened(withPlaceholder), tools: this.toolsScope(session) },
        placeholder.id, instructions, 'Neuralese<Instructions>',
      );
      const stored = await neuralese.store.getNativeState?.(meta.id);
      if (!stored || stored.metadata.text !== instructions)
        throw new Error('the primed soft instruction state differs from its text');
      const writeNode = graphNode(session.runtime.trace, 'block_write', {
        call_id: callId, block: meta.id, length: meta.length,
        turn: '', stops: [], truncated: false,
        producer: 'soft-instruction', source_kind: 'soft-instruction', source: 'soft-instruction',
        result_type: 'Neuralese<Instructions>', text_body_sha256: hexDigest(instructions),
        ...(meta.native_state ? {
          format: 'native-state',
          native_identity: {
            architecture: meta.native_state.architecture,
            checkpoint_sha256: meta.native_state.checkpoint_sha256,
            tokenizer_fingerprint: meta.native_state.tokenizer_fingerprint,
            embedding_weight_sha256: meta.native_state.embedding_weight_sha256,
          },
          source_capture: meta.producer?.native_source_capture,
        } : {}),
      }, []);
      const liveContent = messages[targetIndex]!.content as string;
      messages[targetIndex]!.content = liveContent.split(needle).join(`Instructions:\n${nativeStateSentinel(meta.id, false, writeNode)}`);
      session.runtime.trace.emit('soft_instruction', {
        call_id: callId, status: 'primed', block: meta.id, tokens: meta.length, share,
      });
    } catch (error) {
      session.runtime.trace.emit('soft_instruction', {
        call_id: callId, status: 'fallback', share,
        error: String((error as Error)?.message ?? error).slice(0, 300),
      });
    }
  }

  /** Encode stored policy against this runtime's exact native reader before any model call. */
  private async runtimeProgramGuidance(guidance: NativeProgramGuidance | undefined, session: NativeSession): Promise<string> {
    if (!guidance) return '';
    if (guidance.kind !== 'native-program-guidance') throw new TypeError('unknown program guidance binding');
    const neuralese = this.options.neuralese;
    const consumer = neuralese?.nativeStateConsumerForCall ? await neuralese.nativeStateConsumerForCall() : neuralese?.nativeStateConsumer;
    if (!neuralese || !consumer || !supportsNeuralese(this.driver))
      throw new NeuraleseUnsupportedError('native program guidance requires the exact native reader and a Neuralese-capable driver');
    const binding = guidance.binding;
    const programId = binding?.program_id ?? guidance.program_id;
    if (!programId) throw new NeuraleseUnsupportedError('native program guidance requires its exact program identity');
    const matches = (state: { architecture?: string; checkpoint_sha256?: string; tokenizer_fingerprint?: string; embedding_weight_sha256?: string },
        identity: { architecture?: string; checkpoint_sha256?: string; tokenizer_fingerprint?: string; embedding_weight_sha256?: string }) =>
      state.architecture === identity.architecture && state.checkpoint_sha256 === identity.checkpoint_sha256 &&
      state.tokenizer_fingerprint === identity.tokenizer_fingerprint && state.embedding_weight_sha256 === identity.embedding_weight_sha256;
    const verifyStored = (artifact: NativeStateArtifact | undefined, id: string): NativeStateArtifact => {
      if (!artifact) throw new NeuraleseUnsupportedError('native program guidance state was not persisted in the runtime store');
      if (artifact.id !== id || artifact.metadata.schema !== 'neuralese.native-state/1' || artifact.metadata.text !== guidance.text ||
          !matches(artifact.metadata, consumer))
        throw new NeuraleseUnsupportedError('native program guidance artifact does not match its text or exact current student checkpoint');
      return artifact;
    };
    const putInPrompt = async (id: string): Promise<string> => {
      const artifact = verifyStored(await neuralese.store.getNativeState?.(id), id);
      await pinNativeProgramGuidance(neuralese.store, id);
      return '\n\n<natlang_program_guidance>\n' + nativeStateSentinel(artifact.id) + '\n</natlang_program_guidance>\n';
    };
    if (binding && matches(consumer, binding.student)) {
      const stored = await neuralese.store.getNativeState?.(binding.native_state_id);
      if (stored) {
        if (stored.id !== binding.native_state_id || stored.metadata.schema !== 'neuralese.native-state/1' ||
            stored.metadata.text !== guidance.text || !matches(stored.metadata, binding.student) || !matches(stored.metadata, consumer))
          throw new NeuraleseUnsupportedError('memetic guidance artifact does not match its declared student or text');
        // A trained state (refined guidance: it has a derivation) is used as it is; a state written from its text alone
        // is primed again in its real position below (`guidancePriming`).
        if (stored.metadata.derivation || this.guidancePriming() === 'text' || !neuralese.prime) {
          await pinNativeProgramGuidance(neuralese.store, binding.native_state_id);
          return '\n\n<natlang_program_guidance>\n' + nativeStateSentinel(stored.id) + '\n</natlang_program_guidance>\n';
        }
      }
    }
    const port = neuralese.port;
    if (!port)
      throw new NeuraleseUnsupportedError('native program guidance for this checkpoint requires a native text writer');
    const actor = { architecture: consumer.architecture, checkpoint_sha256: consumer.checkpoint_sha256,
      tokenizer_fingerprint: consumer.tokenizer_fingerprint, embedding_weight_sha256: consumer.embedding_weight_sha256 };
    const key = JSON.stringify({ program_id: programId, text_sha256: fingerprint(guidance.text, 'natlang.program-guidance-text/v1'), actor });
    let cache = nativeProgramGuidanceWrites.get(neuralese.store);
    if (!cache) nativeProgramGuidanceWrites.set(neuralese.store, cache = new Map());
    let pending = cache.get(key);
    // Primed in its real position (default): the first call that uses this guidance writes it from its text as a
    // placeholder, renders its opening with it, and primes it there (`run`, `neuralese.prime`); later calls reuse the
    // primed state. `NATLANG_GUIDANCE_PRIMING=text` (or the agent option) keeps the text write from position 0.
    const inCall = !pending && this.guidancePriming() === 'call' && !!neuralese.prime;
    let settle: ((id: string) => void) | undefined;
    const primed = inCall ? new Promise<string>(resolve => { settle = resolve; }) : undefined;
    if (primed) cache.set(key, primed);
    if (!pending) {
      pending = (async () => {
        const block = await port.write(guidance.text);
        if (block.native_state?.schema !== 'neuralese.native-state/1' || block.native_state.text !== guidance.text ||
            !matches(block.native_state, consumer))
          throw new NeuraleseUnsupportedError('native program guidance writer did not produce state for the exact current student checkpoint');
        const stored = await neuralese.store.getNativeState?.(block.id);
        if (!stored) throw new NeuraleseUnsupportedError('native program guidance writer did not persist the produced native state');
        if (stored.id !== block.id || stored.metadata.schema !== 'neuralese.native-state/1' ||
            stored.metadata.text !== guidance.text || !matches(stored.metadata, consumer))
          throw new NeuraleseUnsupportedError('persisted native program guidance differs from the exact writer result');
        await pinNativeProgramGuidance(neuralese.store, block.id);
        return block.id;
      })();
      if (primed) {
        let placeholder: string;
        try { placeholder = await pending; } catch (error) { cache.delete(key); settle!(Promise.reject(error) as never); throw error; }
        session.guidancePrime = { placeholder, text: guidance.text, settle: settle! };
        return putInPrompt(placeholder);
      }
      cache.set(key, pending);
      void pending.catch(() => { if (cache!.get(key) === pending) cache!.delete(key); });
      if (cache.size > 512) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined && oldest !== key) cache.delete(oldest);
      }
    }
    const id = await pending;
    return putInPrompt(id);
  }

  async run(session: NativeSession): Promise<string | void> {
    if (this.options.decisionGeneration !== undefined && !['json', 'tool-loop'].includes(this.options.decisionGeneration))
      throw new TypeError('decisionGeneration must be json or tool-loop');
    if (this.options.programGuidance && this.options.authoredTextGuidance)
      throw new TypeError('native and authored text guidance cannot both apply to one model call');
    if (this.options.authoredTextGuidance &&
        (this.options.neuralese?.nativeStateConsumer || this.options.neuralese?.nativeStateConsumerForCall))
      throw new NeuraleseUnsupportedError('authored text guidance cannot replace available native program guidance');
    // Blocks of `.nz` files loaded without a store (compiled imports, companion folders) join this runtime's store.
    if (this.options.neuralese?.store) await adoptImportedNativeArtifacts(this.options.neuralese.store);
    // The context budget sizes compaction and, from the start (the opening's reads included), the tool-output page.
    const callBudget = session.lam.budget;
    const configuredContext = callBudget?.contextTokens ?? this.options.contextTokens;
    let budget = configuredContext === undefined ? await defaultContextBudget(this.driver) : configuredContext;
    session.pages.budget = this.pageChars(budget);
    // Training guidance: identify the policy call BEFORE `views(session)` runs so operator calls inside writeGuidance /
    // writeHint / selectGuidanceFacts carry `guidance_policy` and are exempt from consumer modelBudget.
    const trainingGuidance = this.options.trainingGuidance;
    const guidancePolicy = trainingGuidance?.policyOf(session.lam, session.runtime.currentCallId ?? null);
    const activePolicy = guidancePolicy ?? trainingGuidance?.activePolicy(session);
    const guidanceConsumer = !!trainingGuidance && !activePolicy && !trainingGuidance.insidePolicy(session);
    if (guidancePolicy?.function === 'writeGuidance') {
      const restricted = ['eval', 'read_code', 'read_page', 'compact_history'];
      session.lam.withheldTools = [...new Set([...(session.lam.withheldTools ?? []), ...restricted])];
    }
    // The program's guidance, in the call's opening message (which the decision readout reuses too).
    const guidance = [renderAuthoredTextGuidance(this.options.authoredTextGuidance) +
      await this.runtimeProgramGuidance(guidanceForCall(this.options.programGuidance, session.lam.functionName), session),
      this.options.callAddendum ?? ''].map(text => text.trim()).filter(Boolean).join('\n\n');
    // One system prompt for every call, so every call's opening shares one cached prefix. What differs between calls
    // (guidance, the function-tools and folder paragraphs, the nesting-limit notice) is in the call's opening message.
    const systemPrompt = () =>
      typeof this.options.systemPrompt === 'function' ? this.options.systemPrompt() : this.options.systemPrompt ?? SYSTEM_PROMPT;
    const declaredReturns = session.lam.type.kind === 'lambda' ? session.lam.type.returns : undefined;
    let hoistedContractDirective = '';
    if (this.hoistContractsEnabled() && declaredReturns) {
      try { hoistedContractDirective = hoistReturnContract(declaredReturns, session.env).directive; }
      catch (error) {
        session.runtime.trace.emit('contract_hoist_error', { call_id: session.runtime.currentCallId ?? null, error: String((error as Error)?.message ?? error).slice(0, 300) });
      }
    }
    const effectiveGuidance = [guidance, hoistedContractDirective].map(text => text.trim()).filter(Boolean).join('\n\n');
    let functionResult: string | undefined;
    try { functionResult = declaredReturns && session.env.resolve(declaredReturns).kind === 'lambda' ? formatType(declaredReturns) : undefined; }
    catch { functionResult = undefined; }
    const notes = callNotes({ guidance: effectiveGuidance, ownCode: Object.keys(session.lam.codebase).length > 0, functionResult,
      folder: session.lam.projectTransaction ? { fileTools: this.options.fileTools,
        writable: session.lam.projectTransaction.folder.access !== 'read', withheld: session.lam.withheldTools } : undefined,
      allowAdHoc: canGenerateNl(session.runtime.frame), rendering: this.options.promptRendering });
    // A call answered by a decision readout offers no tools, so it cannot read its scope: its values are shown whole.
    const sealed = this.sealedValues(session, budget);
    const views = await this.views(session, sealed, budget);
    // Only the self-contained argument-only surface has a compact representation today.
    // Keep custom/trained local GGUFs, learned/native distributions and richer scopes on their legacy opening unless explicitly opted in.
    const lam = session.lam;
    const openingMode = this.options.decisionOpening ?? (this.driver as { decisionOpening?: 'compact' | 'legacy' }).decisionOpening;
    const compactOpening = !!sealed && openingMode !== 'legacy' &&
      !supportsNeuralese(this.driver) && !this.options.neuralese && !this.options.compiledDecision &&
      !this.options.trainingGuidance && !this.options.programGuidance &&
      !activeSystemPrompts(undefined)?.size &&
      this.options.promptRendering !== 'program-header' &&
      !activeNativeAdapters().length && !activeNativeStates().length &&
      !session.runtime.frame?.weights?.effective.length && !session.runtime.frame?.weights?.soft &&
      !Object.keys(lam.codebase).length && !Object.keys(lam.captures ?? {}).length &&
      !Object.keys(lam.let).length && lam.return === MISSING && !lam.skills &&
      !Object.keys(session.availableServices()).length && !Object.keys(views).length;
    const openingMessages = (useCompact = compactOpening): Record<string, unknown>[] => {
      if (useCompact) {
        const { signature, scopeTypes, program } = this.callHeading(session);
        const heading = [`You are inside this call: ${signature}`, ...scopeTypes, '', 'Instructions:', program,
          ...(lam.handoff ? ['', lam.handoff] : []), ...(effectiveGuidance ? ['', effectiveGuidance] : [])].join('\n');
        // Use exactly the shared complete-value renderer (including Untrusted and payload handling).
        const args = inputsListing(session, views, sealed);
        return [{ role: 'system', content: systemPrompt() }, { role: 'user', content: heading },
          ...(args ? [{ role: 'user', content: COMPACT_ARGUMENTS_HEADER + args }] : [])];
      }
      const reading = this.scopeReading(session, views, sealed);
      const scopeOpening = withCallNotes(this.scopeOpening(session), notes);
      if (session.lam.skills?.listing) for (const skill of session.lam.skills.inventory ?? [])
        session.runtime.trace.emit('skill_use', { phase: 'offered', skill_name: skill.name,
          skill_revision: skill.revision, invocation_id: session.runtime.options.runId,
          interpretation: 'listed_in_invocation_opening_not_awareness' });
      return [{ role: 'system', content: systemPrompt() },
        { role: 'user', content: scopeOpening },
        ...(reading ? [{ role: 'assistant', content: '', natlang_host_generated: true, ...thought(OPENING_THOUGHT), tool_calls: [{ id: 'scope_0', type: 'function',
          function: { name: 'eval', arguments: JSON.stringify({ code: reading.code }) } }] },
        { role: 'tool', tool_call_id: 'scope_0', content: reading.text }] : []),
        ...(session.lam.projectTransaction ? [{ role: 'assistant', content: '', natlang_host_generated: true, ...thought(FOLDER_THOUGHT), tool_calls: [{ id: 'scope_1', type: 'function',
          function: { name: 'list_files', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'scope_1', content: this.folderListing(session) }] : [])];
    };
    const refinement = this.options.refinement;
    // A hindsight hint writer's result has an exact check (guidance-writer hintCheck.ts): budget, no signature echo, no
    // value the verified run produced. It is applied where a result is proposed, with a one-sentence error.
    const hintGuard = this.options.trainingGuidance?.hintGuard(session.lam);
    const hintFailure = (value: unknown) => {
      const message = hintGuard?.(value);
      return message ? { code: 'hint-rejected', message } : undefined;
    };
    if (refinement || hintGuard) session.refinementCheck = async (value, type, path) => {
      if (path === 'return' && hintFailure(value)) return hintFailure(value);
      if (!refinement) return undefined;
      const failures = await refinement.checker.checkValue(value, type, session.env,
        { phase: 'return', judge: refinement.judge, escalation: refinement.escalation, callId: session.runtime.currentCallId ?? null,
          signal: session.runtime.signal, trace: session.runtime.trace, emit: (kind, data) => { session.runtime.trace.emit(kind, data); } }, path);
      if (path === 'return' && refinement.returnGuard)
        failures.push(...await refinement.returnGuard(session.runtime.options.runId));
      if (path === 'return' && !failures.length && session.lam.ensures) failures.push(...await session.lam.ensures(value));
      return failures.length ? { code: failures[0]!.code, message: failures.map(failure => failure.message).join(' ') } : undefined;
    };
    let messages = openingMessages();
    await this.primeGuidance(session, messages);
    await this.primeSoftInstruction(session, messages, activePolicy);
    let guidanceRequest: Record<string, unknown> | undefined, guidanceReady = false;
    // Finite decisions score when a scorer is available, or fall back to generatedDecision (or tool-loop) on ordinary calls.
    const decided = await this.decisionReadout(session, messages, compactOpening);
    if (decided !== false) return decided;
    // Direct structured JSON readout (`readout: json`): compact no-tool extraction with strict type coercion.
    const jsonOut = await this.jsonReadout(session, messages);
    if (jsonOut !== false) return jsonOut;
    // If a late decline fell back to the tool loop (`decisionGeneration: 'tool-loop'`), switch off the compact opening.
    if (compactOpening) messages = openingMessages(false);
    const openingLength = messages.length;
    // Prompt tokens per character of request, calibrated from the server's reported prompt size.
    let tokensPerChar = 1 / 3.5;
    const requestChars = (tools: unknown[]) => JSON.stringify(renderPromptMessages(messages, currentRendering)).length +
      JSON.stringify(currentRendering === 'program-header' ? [] : tools).length;
    // Tool call id -> index in session.transcript, for compaction stubs.
    // Messages compaction never touches: the opening, and the latest compaction note once there is one.
    let protectedLength = openingLength;
    const isRootCall = !session.runtime.options.parentCallId;
    const rtAgentHooks = session.runtime.frame?.task?.runtime
      ? runtimeNativeAgentHooks.get(session.runtime.frame.task.runtime)
      : undefined;
    const buildCompactionAnchor = this.options.buildCompactionAnchor ?? rtAgentHooks?.buildCompactionAnchor;
    const onCompactionHook = this.options.onCompaction ?? rtAgentHooks?.onCompaction;
    const returnResultGuard = this.options.returnResultGuard ?? rtAgentHooks?.returnResultGuard;
    // Pins the model's compaction note after the opening (null: the automatic note, unless a note is already pinned),
    // appending any elided-actions digest and workspace-state anchor ONCE at compaction time so subsequent turns keep an immutable KV prefix.
    // Returns 0, so it can be added to a count of removed messages.
    let lastPinnedRawNote = '';
    const pinNote = (note: string | null, elidedDigest?: string | null): number => {
      onCompactionHook?.();
      const anchorRaw = buildCompactionAnchor?.({ isRootCall });
      const anchor = typeof anchorRaw === 'string' && anchorRaw.trim() ? anchorRaw.trim() : null;
      const digest = typeof elidedDigest === 'string' && elidedDigest.trim() ? elidedDigest.trim() : null;
      if (note === null && protectedLength > openingLength) {
        const existing = messages[openingLength];
        if (existing && typeof existing.content === 'string') {
          let updated = existing.content.replace(/\n\[Workspace state:[^\n]*\]$/, '');
          if (digest) {
            updated = updated.replace(/\n\[Elided actions digest[^\n]*\]$/, '');
            updated = `${updated}\n${digest}`;
          }
          if (anchor) updated = `${updated}\n${anchor}`;
          if (updated !== existing.content) messages[openingLength] = { ...existing, content: updated };
        }
        return 0;
      }
      const baseContent = note === null ? AUTOMATIC_NOTE : HANDOVER_NOTE_OPEN + note + HANDOVER_NOTE_CLOSE;
      const withDigest = digest && !baseContent.includes(digest) ? `${baseContent}\n${digest}` : baseContent;
      const content = anchor && !withDigest.includes(anchor) ? `${withDigest}\n${anchor}` : withDigest;
      const pinned = { role: 'user', content };
      if (protectedLength > openingLength) messages[openingLength] = pinned;
      else { messages.splice(openingLength, 0, pinned); protectedLength = openingLength + 1; }
      return 0;
    };
    // Estimated prompt size right after the last compaction.
    let compactedAt = 0;
    // The turn of the model's last compaction: the next turn is not asked again (what it could not remove is elided).
    let compactedTurn = -1;
    // Requests of this turn the server refused as longer than its context.
    let overflowRetries = 0;
    // The context window a server stated when it refused a request; once known, no turn asks for more reply tokens
    // than the window leaves after the (calibrated) prompt estimate.
    let statedWindow: number | null = null;
    // The current turn's request has streamed deltas to `onDelta` and has not yet returned.
    let streamed = false;
    const maxTurns = callBudget?.maxTurns ?? this.options.maxTurns, maxTokens = callBudget?.maxTokens ?? this.options.maxTokens;
    const deadline = this.options.maxSeconds === undefined ? null : Date.now() + this.options.maxSeconds * 1000;
    let requests = 0;
    let lastModelTurn: string | undefined;
    let tokens = 0, turns = 0, failureRepairs = 0, refinementRepairs = 0, lastRefinementFailure = '';
    let fallbackIndex = 0;
    let currentDriver = this.driver;
    let currentActor = this.options.actor ?? { id: this.driver.name || 'model', revision: null };
    let currentRendering = this.options.promptRendering;
    let currentTemperature = this.options.temperature;
    let currentGuidance = this.options.guidance;
    let currentTurnTokens = callBudget?.turnTokens ?? this.options.turnTokens;
    const turnModelBudget = activePolicy ? undefined : this.options.modelBudget;
    let handoffNode: string | undefined;
    const switchModel = (report: { reason: string; evidence: string; attempted_work: string; remaining_subproblem: string }): string | undefined => {
      const next = this.options.fallbacks?.[fallbackIndex];
      if (!next) return 'escalation unavailable: no configured fallback remains';
      if (this.options.modelBudget && !this.options.modelBudget.hasRemaining()) return budgetStop('graph model request or token budget exhausted');
      if (adapterCells(session.lam).length || activeNativeAdapters().length || activeNativeStates().length ||
          session.runtime.frame?.weights?.effective.length || session.runtime.frame?.weights?.soft)
        return 'escalation unavailable: this invocation has model-specific adapters or implicit soft weights';
      const from = currentActor.id;
      currentDriver = next.driver;
      currentActor = { id: next.id, revision: next.revision ?? null };
      currentRendering = next.promptRendering;
      currentTemperature = next.temperature;
      currentGuidance = next.guidance;
      currentTurnTokens = next.turnTokens === undefined ? this.options.turnTokens : this.options.turnTokens === undefined ?
        next.turnTokens : Math.min(this.options.turnTokens, next.turnTokens);
      if (next.contextTokens !== undefined && next.contextTokens !== null)
        budget = budget === null ? next.contextTokens : Math.min(budget, next.contextTokens);
      statedWindow = null; tokensPerChar = 1 / 3.5; compactedAt = 0; consecutiveTruncatedNoAction = 0;
      session.pages.budget = this.pageChars(budget);
      fallbackIndex++;
      session.runtime.trace.emit('model_escalation', { call_id: session.runtime.currentCallId ?? null, from, to: currentActor.id,
        profile: next.name, report, turn: turns });
      handoffNode = graphNode(session.runtime.trace, 'combinator', { call_id: session.runtime.options.runId,
        operation: 'model-escalation', from, to: currentActor.id, actor: currentActor, profile: next.name, report },
        [{ node: invocationNodeId(session.runtime.options.runId), port: 'invocation' },
          ...(lastModelTurn ? [{ node: lastModelTurn, port: 'handoff-request' }] : [])]);
      return undefined;
    };
    let consecutiveEmptyEosWithoutResult = 0;
    let consecutiveTruncatedNoAction = 0;
    // A malformed producer span is not a rejected typed value: retry the
    // declared write readout on the same call, with the failure preserved.
    let retryProtocolWriteTemplate = false;
    // A model that repeats the same action and gets the same failure back is stuck (greedy decoding reproduces it for
    // ever): the fourth identical failure in a row ends the call instead of running silently without end.
    // A model that varies arguments (e.g. flags or filenames) while hitting the exact same tool error on every turn
    // is also stuck (e.g. missing binary / uid error): the sixth identical tool-error in a row ends the call cleanly.
    let repeatedFailure = '', repeatedFailures = 0;
    let repeatedError = '', repeatedErrors = 0;
    const recentTurnSigs: { hash: string; epoch: number }[] = [];
    let compactionEpoch = 0;
    const normalizeVolatileFields = (text: string): string =>
      text
        .replace(/"(?:durationMs|elapsedMs|ms)"\s*:\s*\d+/g, '"ms":0')
        .replace(/"timestamp"\s*:\s*"[^"]*"/g, '"timestamp":""');
    const detectPeriodicCycle = (repeats: 2 | 3): number => {
      const n = recentTurnSigs.length;
      for (let p = 2; p <= 8; p++) {
        if (n < p * repeats) continue;
        let matched = true;
        let distinct = false;
        const newest = recentTurnSigs[n - 1]!;
        if (newest.epoch !== compactionEpoch) continue;
        for (let k = 0; k < p; k++) {
          const cur = recentTurnSigs[n - 1 - k]!;
          if (cur.epoch !== compactionEpoch) {
            matched = false;
            break;
          }
          if (cur.hash !== newest.hash) distinct = true;
          for (let r = 1; r < repeats; r++) {
            const prior = recentTurnSigs[n - 1 - k - r * p]!;
            if (prior.epoch !== compactionEpoch || cur.hash !== prior.hash) {
              matched = false;
              break;
            }
          }
          if (!matched) break;
        }
        if (matched && distinct) return p;
      }
      return 0;
    };
    const failureSignature = (callList: readonly [string, Record<string, unknown>][], failureText: string): string => {
      const normalized = normalizeVolatileFields(failureText).replace(/\b\d+\s+times\b/gi, 'N times');
      if (normalized.includes('No tool output was cut off') && callList.some(([name]) => name === 'read_page'))
        return `read_page:no-cutoff\n${normalized}`;
      return `${JSON.stringify(callList)}\n${normalized}`;
    };
    const errorOnlySignature = (signature: string): string => {
      const nl = signature.indexOf('\n');
      const errPart = (nl >= 0 ? signature.slice(nl + 1) : signature).trim().replace(/\s+/g, ' ').slice(0, 240);
      return errPart;
    };
    const stuck = (signature: string): string | undefined => {
      repeatedFailures = signature === repeatedFailure ? repeatedFailures + 1 : 0; repeatedFailure = signature;
      const errSig = errorOnlySignature(signature);
      repeatedErrors = errSig && errSig === repeatedError ? repeatedErrors + 1 : 0; repeatedError = errSig;
      const sigHash = hexDigest(`fail\0${signature}`);
      recentTurnSigs.push({ hash: sigHash, epoch: compactionEpoch });
      if (recentTurnSigs.length > 24) recentTurnSigs.shift();
      let winHits = 0;
      for (const s of recentTurnSigs) if (s.hash === sigHash) winHits++;
      const cyclePeriod = detectPeriodicCycle(3);
      if (repeatedFailures >= 3) {
        session.runtime.trace.emit('model_incomplete', { call_id: session.runtime.currentCallId ?? null, turn: turns,
          reason: 'repeated_failed_action', evidence: 'four_identical_actions_with_identical_failures' });
        return `model_incomplete: repeated_failed_action (the same action failed the same way 4 times in a row: ${signature.slice(signature.indexOf('\n') + 1, signature.indexOf('\n') + 241)})`;
      }
      if (winHits >= 5 || cyclePeriod > 0) {
        const evidence = cyclePeriod > 0 ? `periodic_${cyclePeriod}_turn_tool_cycle` : 'five_identical_failures_in_recent_window';
        session.runtime.trace.emit('model_incomplete', { call_id: session.runtime.currentCallId ?? null, turn: turns,
          reason: 'repeated_failed_action', evidence });
        const detail = cyclePeriod > 0
          ? `the exact same ${cyclePeriod}-turn tool cycle repeated 3 times in a row`
          : `cyclic failure repeated ${winHits} times within the last ${recentTurnSigs.length} turns`;
        return `model_incomplete: repeated_failed_action (${detail}: ${errSig})`;
      }
      if (repeatedErrors >= 5) {
        session.runtime.trace.emit('model_incomplete', { call_id: session.runtime.currentCallId ?? null, turn: turns,
          reason: 'repeated_failed_action', evidence: 'six_consecutive_identical_failures' });
        return `model_incomplete: repeated_failed_action (6 consecutive tool calls failed with the same error: ${errSig})`;
      }
      return undefined;
    };
    const handoffStuck = (evidence: string): string | undefined => {
      if (fallbackIndex >= (this.options.fallbacks?.length ?? 0)) return evidence;
      const report = { reason: 'Repeated action made no progress', evidence: evidence.slice(0, 1200),
        attempted_work: 'The same action failed identically four times; inspect the existing transcript.',
        remaining_subproblem: 'Complete the current invocation without repeating failed actions or completed effects.' };
      const failure = switchModel(report);
      if (failure) return failure;
      repeatedFailure = ''; repeatedFailures = 0; repeatedError = ''; repeatedErrors = 0; recentTurnSigs.length = 0;
      messages.push({ role: 'user', content: `The previous actor made no progress. Continue this invocation from its existing scope and transcript. ${JSON.stringify(report)}` });
      return undefined;
    };
    // A budget stop says so in the trace as well as in the detail, so whoever reads the call can tell it from the model's
    // own outcome without parsing the text.
    const budgetStop = (detail: string): string => {
      session.runtime.trace.emit('model_incomplete', { call_id: session.runtime.currentCallId ?? null, turn: turns,
        reason: 'budget_exhausted', evidence: detail });
      return detail;
    };
    // Complete replies in a row that call no tool and do not end the call. A model that only ever answers in prose is told what to
    // do after each one; without a bound, a model that never follows that (or a driver that cannot offer tools) runs
    // without end, growing the conversation by a turn each time. The fourth such reply in a row ends the call.
    let repliesWithoutAction = 0;
    // A reply cut off at its length limit before any tool call, which the next request continues (the driver's
    // `continuesReplies`): `tokens` is what the message has used so far, `requests` how many requests it took.
    let continuing: { text: string; reasoning?: string; tokens: number; requests: number } | undefined;
    const timedOut = () => deadline !== null && Date.now() >= deadline;
    const exhausted = () => (maxTurns !== undefined && turns >= maxTurns) ||
      (maxTokens !== undefined && tokens >= maxTokens) || timedOut();
    // The reply tokens one request may take: the turn limit, else a quarter of the context budget (one turn may not take
    // the window: without a limit a model can think for most of it in a single reply; this is the reply room the budget
    // keeps free below), and never more than the call has left. A call bounded only by its total (maxTokens) still
    // takes it a request at a time.
    const allowance = (): number | null => {
      const remaining = maxTokens === undefined ? null : maxTokens - tokens;
      const perTurn = currentTurnTokens ?? (budget === null ? null : Math.floor(budget / 4));
      return remaining === null ? perTurn : perTurn === null ? remaining : Math.min(perTurn, remaining);
    };
    while (true) {
      if (exhausted()) return budgetStop('episode turn, token, or wall-clock budget exhausted');
      // This request continues the previous one's reply: the conversation stays exactly as it was, and the turn is the same.
      const continued = continuing;
      continuing = undefined;
      const turn = continued ? turns : turns + 1;
      messages[0]!.content = systemPrompt();
      const limit = allowance();
      // On the last turn of a budget only return_result is offered: the call ends with a result or an honest
      // blocked or failed status, not by running out.
      const lastTurn = maxTurns !== undefined && maxTurns - (turn - 1) === 1;
      const allTools = this.tools(session).filter(item => (fallbackIndex < (this.options.fallbacks?.length ?? 0) ||
        (item as { function?: { name?: string } }).function?.name !== 'escalate'));
      session.rememberOfferedTools(allTools);
      const only = (name: string) => allTools.filter(tool => String((tool as { function?: { name?: string } }).function?.name) === name);
      const estimate = (tools: unknown[]) => requestChars(tools) * tokensPerChar;
      // Near the context budget the model compacts the conversation itself: the next turn offers only
      // compact_history, whose note says what matters. The last turn of a call still belongs to return_result.
      // After a compaction the next one waits until the conversation has grown by another quarter of the budget, so
      // what compaction cannot remove (the opening, stubs, the note) never makes it ask again and again.
      // The budget is the whole context window, which holds the reply as well as the prompt: a prompt must leave room
      // for the turn's reply (its limit, at most a quarter of the window). Reaching that ceiling always asks for a
      // compaction, however recent the last one.
      const reply = budget === null ? 0 : Math.min(limit ?? Math.floor(budget / 4), Math.floor(budget / 4));
      // Compaction can only remove what lies between the opening (with the pinned note) and the latest exchange; when
      // nothing does, asking for it would only ask again on every turn.
      const compactable = !continued && messages.length - protectedLength > 2;
      const envCompactMaxRaw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_COMPACT_MAX_TOKENS;
      const envCompactMax = envCompactMaxRaw !== undefined && envCompactMaxRaw.trim() !== '' ? Number(envCompactMaxRaw) : undefined;
      const explicitCompactMax =
        this.options.compactionMaxTokens !== undefined
          ? this.options.compactionMaxTokens
          : envCompactMax !== undefined && Number.isFinite(envCompactMax)
            ? envCompactMax
            : undefined;
      // Keep proactive compaction strictly below the hard emergency auto-collapse ceiling (`budget - reply`) by a
      // safety margin so the model gets its proactive `compact_history` turn WHILE its history is still intact
      // (instead of emergency auto-collapse wiping the history on the exact same turn).
      const hardCeiling = budget === null ? Infinity : Math.max(0, budget - reply);
      const proactiveMargin = budget === null ? 0 : Math.min(3072, Math.max(512, Math.floor(hardCeiling * 0.1)));
      const proactiveCeiling = budget === null ? Infinity : Math.max(0, hardCeiling - proactiveMargin);
      const openingEstimate =
        (JSON.stringify(renderPromptMessages(messages.slice(0, openingLength), currentRendering)).length +
          JSON.stringify(currentRendering === 'program-header' ? [] : allTools).length) * tokensPerChar;
      const rawCompactMax =
        explicitCompactMax !== undefined
          ? explicitCompactMax
          : Math.max(28_000, Math.min(proactiveCeiling, Math.round(openingEstimate + 12_000)));
      const proactiveCap = rawCompactMax <= 0 || !Number.isFinite(rawCompactMax) ? Infinity : rawCompactMax;
      const proactiveTarget = budget === null ? 0 : Math.min(proactiveCeiling, budget * 0.75, proactiveCap);
      const growthStep = budget === null ? 0 : Math.min(budget * 0.25, proactiveTarget / 3);
      const postCompactHeadroom = budget === null ? 0 : Math.max(0, proactiveCeiling - compactedAt);
      const effectiveGrowthStep = budget === null ? 0 : Math.min(growthStep, Math.max(1024, Math.floor(postCompactHeadroom * 0.65)));
      const proactiveTrigger =
        budget === null
          ? Infinity
          : compactedAt >= proactiveCeiling
            ? Math.min(hardCeiling, compactedAt + growthStep)
            : Math.min(proactiveCeiling, Math.max(proactiveTarget, compactedAt + effectiveGrowthStep));
      const nearLimit = budget !== null && compactable && compactedTurn !== turns && only('compact_history').length > 0 && estimate(allTools) > proactiveTrigger;
      let availableTools = lastTurn ? only('return_result') : nearLimit ? only('compact_history') : allTools;
      // Every turn offers every tool: the tool block is early in the prompt, so changing it would rewrite everything
      // after it (two full re-prefills per compaction). The turn that must compact or return says so at the end of the
      // prompt (the notices) and, on a Neuralese server, the reply is forced to open that call (a template cut at its
      // first free argument; the server records the forced opening as fed tokens, not samples). Decided 2026-11-12,
      // MODEL_FACING_CHANGES.md.
      const offered = allTools;
      let forcedCall: ModelTurnRequest['template'] = availableTools === allTools || !supportsNeuralese(currentDriver) ? undefined :
        lastTurn ? { call: 'return_result', arguments: {}, argument: 'status', value: 'decode', optional: true } :
        { call: 'compact_history', arguments: {}, argument: 'note', value: 'decode', optional: true };
      // A large opening can require compaction before the first tool result. Explain the restricted tool surface on
      // whichever message is latest, only when the model is actually asked to compact.
      const explainCompaction = () => {
        if (availableTools === allTools || lastTurn) return;
        const latest = messages.at(-1);
        if ((latest?.role === 'tool' || latest?.role === 'user') && typeof latest.content === 'string' && !latest.content.includes(COMPACTION_NOTICE))
          messages[messages.length - 1] = { ...latest, content: latest.content + COMPACTION_NOTICE };
      };
      let autoCollapsedThisTurn = false;
      if (!continued && budget !== null && estimate(offered) > budget - reply) {
        // A request never exceeds the budget: if the model has not compacted, the conversation is shortened for it,
        // with a note saying where the earlier turns are plus a compact digest of the elided tool calls.
        // The note says earlier turns were moved to transcript, so it is pinned only when some were (a large opening
        // alone used to get it before the first turn, and the model then reasoned about a context error that never was).
        const hadPinnedNote = protectedLength > openingLength;
        const elidedDigest = summarizeElidedTurns(messages, protectedLength);
        const removed = collapseHistory(messages, protectedLength);
        if (removed) { pinNote(null, elidedDigest); compactionEpoch++; }
        // Keep the latest action and observation. Its reasoning is already in transcript and
        // can itself make that otherwise irreducible exchange exceed the context window.
        let unreasoned = 0;
        if (estimate(offered) > budget - reply) {
          for (let index = protectedLength; index < messages.length; index++) {
            const message = messages[index]!;
            if (message.role === 'assistant' && 'reasoning_content' in message) {
              const { reasoning_content, ...withoutReasoning } = message;
              messages[index] = withoutReasoning;
              unreasoned++;
            }
          }
        }
        // Nothing to shorten (only the opening so far, whose size the first estimate cannot know yet): not a compaction.
        if (removed || unreasoned) {
          compactedAt = estimate(allTools);
          if (removed) {
            compactedTurn = turn;
            // History was already collapsed on this turn: whenever the opening fits below `proactiveCeiling` (or a note
            // was already pinned), do NOT also force a blind compact_history call on the now-empty history (which
            // caused models to hallucinate or copy stale notes). Only an opening that alone leaves no proactive margin
            // with no pinned note yet retains its single initial compact_history turn.
            if (openingEstimate < proactiveCeiling || hadPinnedNote) {
              autoCollapsedThisTurn = true;
              if (!lastTurn && availableTools !== allTools) {
                availableTools = allTools;
                forcedCall = undefined;
              }
            }
          }
          session.runtime.trace.emit('compaction', { call_id: session.runtime.currentCallId ?? null, turn,
            elided: removed, ...(unreasoned ? { reasoning_removed: unreasoned } : {}), note: null,
            estimated_tokens: Math.round(estimate(offered)) });
        }
      }
      if (!autoCollapsedThisTurn) explainCompaction();
      const sentChars = requestChars(offered);
      const callId = session.runtime.currentCallId ?? null;
      // The consumer's guidance is written on its first model turn, from that turn's request text, before it is sent.
      if (guidanceConsumer && callId && !guidanceReady) {
        guidanceRequest = await trainingGuidance!.requestFor(session, callId,
          encodeMessages(this.softened(renderPromptMessages(messages, this.options.promptRendering)), {
            images: session.runtime.images,
            inlineImages: supportsImages(currentDriver) && inlineImagesEnabled(),
            fallbackReason: supportsImages(currentDriver) ? undefined : 'this model backend does not accept inline images; access .bytes/.width/.height in eval',
            toolCallPartArrays: supportsNeuralese(currentDriver),
          }).messages);
        guidanceReady = true;
      }
      const started = performance.now();
      session.runtime.trace.emit('model_request', { call_id: callId, phase: 'start', turn,
        ...(continued ? { continuation: continued.requests } : {}), actor: currentActor,
        tool_schema_bytes: new TextEncoder().encode(JSON.stringify(currentRendering === 'program-header' ? [] : offered)).length,
        messages: messages.length });
      let response: ModelTurn;
      let sentRequest: ModelTurnRequest | undefined;
      let templatedWriteAttempt = false, templated = false;
      let graphMessages: readonly unknown[] = messages;
      let reencodedInputs: { node: string; port: string }[] = [];
      let reservation: Awaited<ReturnType<ModelBudget['reserve']>>;
      let calledDriver = false;
      let exceededGraphReservation = false;
      try {
        // Blocks in the conversation travel as content parts; a backend that cannot carry them fails the call.
        const rendered = renderPromptMessages(messages, currentRendering);
        const encoded = encodeMessages(fallbackIndex ? rendered : this.softened(rendered), {
          images: session.runtime.images,
          inlineImages: supportsImages(currentDriver) && inlineImagesEnabled(),
          fallbackReason: supportsImages(currentDriver) ? undefined : 'this model backend does not accept inline images; access .bytes/.width/.height in eval',
          toolCallPartArrays: supportsNeuralese(currentDriver),
        });
        if (fallbackIndex && encoded.blocks) {
          const reencoded = await this.handoffText(session, encoded.messages, currentActor.id);
          encoded.messages = reencoded.messages; encoded.blocks = 0; reencodedInputs = reencoded.inputs;
        }
        graphMessages = encoded.messages;
        if (encoded.blocks && !supportsNeuralese(currentDriver))
          throw new NeuraleseUnsupportedError('this model backend cannot carry Neuralese blocks');
        const adapters = adapterCells(session.lam);
        if (adapters.length && !supportsNeuralese(currentDriver))
          throw new NeuraleseUnsupportedError('this model backend cannot apply weight adapters');
        // Template readout: the call's first reply is its return_result, the value written as a block (a Neuralese
        // result) or decoded; the opening and the reply keep the trajectory format, and a rejected value falls back to
        // ordinary turns.
        const template: ModelTurnRequest['template'] = (turns === 0 || retryProtocolWriteTemplate) && session.lam.readout === 'template' &&
          (availableTools === allTools || (retryProtocolWriteTemplate && lastTurn)) &&
          session.lam.type.kind === 'lambda' && supportsNeuralese(currentDriver) && !fallbackIndex ? { call: 'return_result',
            arguments: { status: 'success' },
            value_type: session.lam.type.returns.kind === 'neuralese' && !(session.lam.type.returns.element.kind === 'prim' && session.lam.type.returns.element.name === 'string') ? 'unknown' as const : 'string' as const,
            value: session.lam.type.returns.kind === 'neuralese' ? 'write' as const : 'decode' as const } : undefined;
        templatedWriteAttempt = template?.value === 'write';
        retryProtocolWriteTemplate = false;
        if (template) session.runtime.trace.emit('template_readout', { call_id: callId, value: template.value });
        const observer = this.options.onDelta;
        const turnOptions: ModelTurnOptions | undefined = observer || currentDriver.requiresResultContract ? {
          ...(observer ? { onDelta: (delta: ModelTurnDelta) => { streamed = true; observer(turn, delta); } } : {}),
          ...(currentDriver.requiresResultContract ? { acceptsResult: (value: unknown): boolean => {
            if (session.lam.type.kind !== 'lambda') return false;
            try {
              const type = session.lam.type.returns;
              return !problems(coerce(value, type, session.env, 'return'), type, session.env, 'return').holes.length;
            } catch (error) {
              if (error instanceof Reject) return false;
              throw error;
            }
          } } : {}) } : undefined;
        const recoveryTemperature = consecutiveTruncatedNoAction > 0
          ? Math.max(0.4, currentTemperature ?? 0)
          : currentTemperature;
        const recoveryTopP = consecutiveTruncatedNoAction > 0 ? 0.95 : undefined;
        const disableThinkingForRecovery = consecutiveTruncatedNoAction >= 2;
        const turnRequest: ModelTurnRequest = { ...(callId ? { invocation_id: callId } : {}), ...(adapters.length ? { adapters } : {}),
          ...(session.executionOccurrence() ? { native_execution_occurrence: session.executionOccurrence() } : {}),
          ...(template ?? forcedCall ? { template: template ?? forcedCall } : {}),
          ...(currentGuidance && supportsGuidance(currentDriver) ? { guidance: currentGuidance } : {}),
          ...(!fallbackIndex && guidanceRequest ? { privileged_context: guidanceRequest } : {}),
          ...(!fallbackIndex && activePolicy ? { guidance_policy: activePolicy } : {}),
          messages: encoded.messages, tools: currentRendering === 'program-header' ? [] : offered,
          ...(currentRendering === 'program-header' ? { response_tools: offered } : {}),
          // A turn that offers one tool it must use (the compaction turn, the last turn) requires a tool call.
          ...(availableTools !== allTools && currentRendering !== 'program-header' ? { tool_choice: 'required' as const } : {}),
          // The compaction turn's note is captured in place from its exact ids under learned compaction (noteRef).
          ...(nearLimit && !lastTurn && this.options.neuralese?.capture && (recoveryTemperature ?? 0) > 0 &&
            pluggableMode(this.compactionSetting(), this.defaultCompactionMode()) !== 'crisp' ? { exact_ids: true as const } : {}),
          ...(recoveryTemperature === undefined ? {} : { temperature: recoveryTemperature }),
          ...(recoveryTopP !== undefined ? { top_p: recoveryTopP } : {}),
          ...(disableThinkingForRecovery ? { thinking: false as const } : {}),
          seed: session.runtime.seedPolicy.mode === 'backend' ? null :
            deriveSeed(session.runtime.seedPolicy.root!, runSeedKey(session.runtime.options), session.lam.attempts,
              continued ? `model-turn-continuation-${continued.requests}` : 'model-turn', turn - 1),
          ...(continued ? { continue: { text: continued.text, ...(continued.reasoning ? { reasoning: continued.reasoning } : {}) } } : {}),
          max_tokens: statedWindow === null ? limit :
            Math.max(1, Math.min(limit ?? statedWindow, statedWindow - Math.ceil(estimate(offered)) - (continued?.tokens ?? 0) - REPLY_MARGIN)) };
        templated = !!turnRequest.template;
        sentRequest = turnRequest;
        // Drivers read the invocation's tuned stack from the current frame when called; browsers keep no frame
        // across the awaits above, so the call starts inside its own frame on every platform.
        reservation = await turnModelBudget?.reserve(turnRequest.max_tokens ?? null, session.runtime.signal);
        if (turnModelBudget && !reservation) return budgetStop('graph model request or token budget exhausted');
        if (reservation) turnRequest.max_tokens = reservation.limit;
        calledDriver = true;
        // Prefix-shared branch@N + StepVerifier ranking (`plans/NATLANG_COMPILER.md` §6.2) when configured on primary actor.
        const branchCfg = !fallbackIndex ? this.options.branchSearch : undefined;
        if (branchCfg && branchCfg.branches > 1) {
          const hoisted = session.lam.type.kind === 'lambda' ? hoistReturnContract(session.lam.type.returns, session.env) : undefined;
          const validateReturnValue = branchCfg.validateReturnValue ?? (hoisted ? (value: unknown) => hoisted.fastCheck(value) : undefined);
          const searched = await runPrefixSharedBranchSearch(
            turnRequest,
            // model-call-kind: tool-loop-turn -- training/model-call-kinds.json
            (req) => runInFrame(session.runtime.frame, () => turnOptions ? currentDriver(req, session.runtime.signal, turnOptions) : currentDriver(req, session.runtime.signal)),
            { ...branchCfg, ...(validateReturnValue ? { validateReturnValue } : {}) },
            { callId, turnNumber: turn },
          );
          response = searched.selected.turn;
          session.runtime.trace.emit('branch_search', {
            call_id: callId, turn, branches: branchCfg.branches,
            selected_index: searched.selected.index,
            pass1_crisp_ok: searched.ranked.find(c => c.index === 0)?.crispOk ?? true,
            selected_crisp_ok: searched.selected.crispOk,
            selected_verifier_score: searched.selected.verifierScore,
            branch_win: searched.branchWin,
          });
        } else {
          // model-call-kind: tool-loop-turn -- training/model-call-kinds.json
          response = await runInFrame(session.runtime.frame, () => turnOptions ? currentDriver(turnRequest, session.runtime.signal, turnOptions) :
            currentDriver(turnRequest, session.runtime.signal));
        }
        exceededGraphReservation = reservation?.limit !== null && reservation?.limit !== undefined &&
          response.completion_tokens !== undefined && response.completion_tokens > reservation.limit;
        reservation?.finish(response.completion_tokens);
        reservation = undefined;
        streamed = false;
      } catch (error) {
        reservation?.finish();
        // What the failed request streamed belongs to an abandoned attempt, whether the turn is taken again or not.
        if (streamed) { streamed = false; this.options.onDelta!(turn, { type: 'reset' }); }
        const failureEvidence=providerFailureEvidence(error);
        session.runtime.trace.emit('model_request', { call_id: callId, phase: 'error', turn,
          actor: currentActor,
          duration_ms: Math.round(performance.now() - started),
          error: `${failureEvidence.name}: ${failureEvidence.message}`,
          ...(failureEvidence.diagnostics?{error_metadata:failureEvidence.diagnostics}:{}) });
        // A server that refuses the request as too long says how long it was: learn the true size and take the turn
        // again, which compacts it. Twice at most per turn; beyond that the estimate is not the problem.
        const measured = contextOverflow(error instanceof Error ? error.message : '');
        if (measured && overflowRetries < 2 && sentChars > 0) {
          overflowRetries++;
          tokensPerChar = Math.max(tokensPerChar, measured.promptTokens / sentChars);
          if (measured.window !== null) statedWindow = measured.window;
          continue;
        }
        if (calledDriver && !(error instanceof NeuraleseUnsupportedError) && !session.runtime.signal?.aborted && fallbackIndex < (this.options.fallbacks?.length ?? 0)) {
          const report = { reason: 'model request failed', evidence: `The model driver failed (${error instanceof Error ? error.name : 'error'}).`,
            attempted_work: 'See the existing invocation transcript.', remaining_subproblem: 'Continue the current call from its existing scope.' };
          const failure = switchModel(report);
          if (failure) return failure;
          messages.push({ role: 'user', content: `The previous model request failed. Continue the existing call without repeating completed effects. ${JSON.stringify(report)}` });
          continue;
        }
        if (error instanceof NeuraleseUnsupportedError && fallbackIndex) return `escalation unavailable: ${error.message}`;
        throw error;
      }
      overflowRetries = 0;
      session.runtime.trace.emit('model_request', { call_id: callId, phase: 'end', turn,
        actor: currentActor,
        duration_ms: Math.round(performance.now() - started),
        prompt_tokens: response.prompt_tokens ?? null, completion_tokens: response.completion_tokens ?? null,
        ...(response.cached_tokens !== undefined ? { cached_tokens: response.cached_tokens } : {}),
        ...(response.generation_ms !== undefined ? { prefill_ms: response.prefill_ms, generation_ms: response.generation_ms } : {}),
        ...(response.scheduling ? { batch_id: response.scheduling.batch_id, batch_size: response.scheduling.batch_size,
          in_flight: response.scheduling.in_flight, queue_wait_ms: response.scheduling.queue_wait_ms,
          schedule_priority: response.scheduling.priority } : {}) });
      const turnNode = await this.modelTurnNode(session, graphMessages, response, turn, undefined, currentActor,
        [...reencodedInputs, ...(handoffNode ? [{ node: handoffNode, port: 'handoff' }] : [])], currentTemperature,
        { ordinal: ++requests, ...(continued ? { continuation: continued.requests } : {}) });
      lastModelTurn = turnNode;
      if (turnNode && (guidancePolicy?.function === 'writeGuidance' || guidancePolicy?.function === 'writeHint') && callId) trainingGuidance!.noteWriterTurn(callId, turnNode,
        [...(session.runtime.frame?.chain ?? []), ...(session.runtime.options.parentCallId ? [session.runtime.options.parentCallId] : [])]);
      this.recordGeneratedTurn(graphMessages, offered, response, turn, turnNode, currentDriver, currentActor);
      // A continued request's prompt also holds the reply so far, which `sentChars` does not count.
      if (response.prompt_tokens !== undefined && sentChars > 0 && !continued) tokensPerChar = response.prompt_tokens / sentChars;
      if (!continued) turns++;
      session.runtime.checkInterruption();
      if (exceededGraphReservation) {
        await this.nativeWriteOrigins(response, session, turns, turnNode,
          fallbackIndex ? await currentDriver.neuraleseRuntime?.() : this.options.neuralese);
        const recorded = response.raw_response?.x_natlang_native_recorded_turn;
        if (turnNode && typeof recorded === 'string') activeRecorder()?.linkNativeTurn?.(recorded, turnNode);
        return budgetStop('graph model token budget exceeded by model response');
      }
      if(response.protocol_failure){
        const failure=nativeProtocolFailure(response.raw_response);
        if(!failure)throw new Error('neuralese-native-protocol-integrity: failed turn lost its server receipt');
        await this.nativeWriteOrigins(response,session,turns,turnNode,
          fallbackIndex ? await currentDriver.neuraleseRuntime?.() : this.options.neuralese);
        const recorded=response.raw_response?.x_natlang_native_recorded_turn;
        if(turnNode&&typeof recorded==='string')activeRecorder()?.linkNativeTurn?.(recorded,turnNode);
        tokens+=response.completion_tokens===undefined?limit??0:Math.max(1,response.completion_tokens);
        session.runtime.trace.emit('model_protocol_failure',{call_id:callId,turn:turns,
          code:failure.code,failed_turn:turnNode,failure});
        if(timedOut()||(maxTokens!==undefined&&tokens>maxTokens))return budgetStop('episode token or wall-clock budget exhausted');
        // Record the actual non-executable reply before the same call repairs it.
        // Neither a parsed prefix call nor an unfinished block becomes a result.
        messages.push({role:'assistant',content:response.text??'',...thought(response.reasoning)},
          {role:'user',content:nativeProtocolFeedback(failure,templatedWriteAttempt)});
        retryProtocolWriteTemplate = templatedWriteAttempt;
        continue;
      }
      const containsForeignState = (value: unknown): boolean => typeof value === 'string' ? nativeStateSentinelIds(value).length > 0 :
        Array.isArray(value) ? (value.length > 0 && value.every(part => part && typeof part === 'object' &&
          ['text', 'native_state'].includes(String((part as { type?: unknown }).type))) &&
          value.some(part => (part as { type?: unknown }).type === 'native_state')) || value.some(containsForeignState) :
        !!value && typeof value === 'object' && Object.values(value).some(containsForeignState);
      if (fallbackIndex && (((response.raw_response?.native_state as { blocks?: unknown[] } | undefined)?.blocks?.length ?? 0) > 0 ||
          containsForeignState(response.text) || containsForeignState(response.calls) || containsForeignState(response.raw_response?.choices))) {
        try { response = await this.handoffOutput(response, session, turns, turnNode, currentDriver, currentActor.id); }
        catch (error) {
          const recorded = response.raw_response?.x_natlang_native_recorded_turn;
          if (turnNode && typeof recorded === 'string') activeRecorder()?.linkNativeTurn?.(recorded, turnNode);
          if (error instanceof NeuraleseUnsupportedError) return `escalation unavailable: ${error.message}`;
          throw error;
        }
      }
      // The call's latest turn is the producing context of any Neuralese text it writes (its literals, its typed result,
      // the arguments it passes to child calls): the state is the span written at the end of it.
      if (sentRequest) noteProducingCall(session.runtime.currentCallId ?? session.runtime.options.runId, callContext(sentRequest, response));
      response = await this.decodeNeuralese(response, session, turns, turnNode, availableTools === allTools || lastTurn);
      const recordedNativeTurn=response.raw_response?.x_natlang_native_recorded_turn;
      if(turnNode&&typeof recordedNativeTurn==='string')activeRecorder()?.linkNativeTurn?.(recordedNativeTurn,turnNode);
      // A reply that only writes out return_result({...}) is the tool's request; it is carried out as one.
      const written = !response.calls?.length && !response.truncated ? writtenReturnResult(response.text ?? '') : undefined;
      if (written) response = { ...response, text: '', calls: [['return_result', written]] };
      const calls = response.calls ?? [];
      const exactEmptyEos = immediateEmptyEos(response);
      if (!exactEmptyEos || calls.length || response.truncated) consecutiveEmptyEosWithoutResult = 0;
      // The turn's reasoning too, so a long or misdirected thought can be read after the fact (traces show, the dashboard).
      session.runtime.trace.emit('proposal', { call_id: session.runtime.currentCallId ?? null,
        phase: 'generated', turn: turns, calls, text: response.text ?? '', ...(response.reasoning ? { reasoning: response.reasoning } : {}),
        ...(continued ? { continuation: continued.requests } : {}) });
      const generated = response.completion_tokens === undefined ? limit ?? 0 : Math.max(1, response.completion_tokens);
      tokens += generated;
      if (timedOut() || (maxTokens !== undefined && tokens > maxTokens))
        return budgetStop('episode token or wall-clock budget exhausted');
      // A reply cut off at its length limit before any tool call is a thought in progress: the next request continues it
      // where it stopped, as the same turn, instead of closing it and starting the turn over (2026-11-13: LFM3 thinks
      // 800-1,500 tokens before acting, and a fresh turn after each cut restated the task and lost the work). The call's
      // token budget bounds it, and so does the context: a reply continues only while the conversation, the reply so far
      // and the next request's reply room fit in the window. A turn that had to compact or return, or a templated
      // readout, ends as before.
      const messageTokens = (continued?.tokens ?? 0) + generated;
      const hasRepetitionLoop = response.truncated && (
        trimDegenerateRepetitionTail(response.text).trimmed || trimDegenerateRepetitionTail(response.reasoning).trimmed
      );
      if (response.truncated && !hasRepetitionLoop && !response.calls?.length && !response.raw_calls?.length && currentDriver.continuesReplies && availableTools === allTools &&
          !lastTurn && !templated && budget !== null && !exhausted()) {
        const nextReply = Math.min(allowance() ?? budget, Math.floor(budget / 4));
        const nextPrompt = response.prompt_tokens !== undefined ? response.prompt_tokens + generated :
          estimate(offered) + messageTokens;
        if (nextPrompt + nextReply <= budget) {
          continuing = { text: response.text ?? '', ...(response.reasoning ? { reasoning: response.reasoning } : {}),
            tokens: messageTokens, requests: (continued?.requests ?? 0) + 1 };
          session.runtime.trace.emit('continuation', { call_id: callId, turn, request: continuing.requests,
            message_tokens: messageTokens });
          continue;
        }
      }
      if (!response.calls?.length && availableTools !== allTools && !lastTurn) {
        // The compaction turn was answered without the tool (including truncated or plain-text pseudo-calls like
        // `compact_history{...}`): immediately compact and pin any extracted note rather than burning another turn.
        consecutiveEmptyEosWithoutResult = 0;
        consecutiveTruncatedNoAction = 0;
        const extractedNote = extractPseudoCompactNote(response.text);
        const elidedDigest = summarizeElidedTurns(messages, protectedLength);
        const elided = collapseHistory(messages, protectedLength);
        if (elided || extractedNote !== null) {
          const isStalePseudo = extractedNote !== null && isNearDuplicateCompactionNote(lastPinnedRawNote, extractedNote);
          pinNote(extractedNote, extractedNote === null || isStalePseudo ? elidedDigest : null);
          if (extractedNote !== null) lastPinnedRawNote = extractedNote;
          if (elided) compactionEpoch++;
        }
        compactedTurn = turns;
        compactedAt = estimate(allTools);
        session.runtime.trace.emit('compaction', { call_id: session.runtime.currentCallId ?? null, turn: turns,
          elided, note: extractedNote, estimated_tokens: Math.round(estimate(allTools)) });
        continue;
      }
      if (response.malformed_call) {
        // A tool call that could not be read, or a reply that closed its reasoning twice, ran nothing. The reply stays
        // in the history as it was sampled, answered with what was wrong; it counts as a reply without an action. Calls
        // the server did read (a second close before a complete call) stay in the reply, each answered with the sentence.
        const unrun = (response.raw_calls ?? []).map((original, i) => {
          const call = original as Record<string, unknown>;
          return { ...call, id: typeof call.id === 'string' && call.id ? call.id : `call_${turns}_${i}` };
        });
        if (unrun.length) messages.push({ role: 'assistant', content: response.text ?? '', tool_calls: unrun, ...thought(response.reasoning) },
          ...unrun.map(call => ({ role: 'tool', tool_call_id: String(call.id), content: response.malformed_call! })));
        else messages.push({ role: 'assistant', content: response.text ?? '', ...thought(response.reasoning) },
          { role: 'user', content: response.malformed_call });
        if (++repliesWithoutAction >= 4) {
          session.runtime.trace.emit('model_incomplete', { call_id: callId, turn: turns,
            reason: 'no_action', evidence: 'four_consecutive_replies_without_a_tool_call', replies: repliesWithoutAction });
          return `model_incomplete: no_action (${repliesWithoutAction} replies in a row called no tool and returned no result; ` +
            'the last one held a tool call that could not be read)';
        }
        continue;
      }
      if (!response.calls?.length) {
        // A reply without a tool call ends the turn without answering: return_result is the one way to answer
        // (owner, 2026-11-13; a plain reply used to be a string call's result, and a thinking-capped LFM3 wrote its
        // deliberation there). The model is told what to do next.
        const missing = this.missing(session);
        if (!response.truncated && exactEmptyEos && missing) {
          consecutiveEmptyEosWithoutResult++;
          if (consecutiveEmptyEosWithoutResult >= 2) {
            const detail = 'model_incomplete: terminated_without_result (repeated immediate EOS after one recovery turn)';
            session.runtime.trace.emit('model_incomplete', { call_id: session.runtime.currentCallId ?? null,
              reason: 'terminated_without_result', evidence: 'two_consecutive_zero_token_stop_replies',
              recovery_turns: 1 });
            return detail;
          }
        } else if (!missing) consecutiveEmptyEosWithoutResult = 0;
        // A reply without a tool call that leaves a refinement-rejected result unrepaired is a failed repair too: without
        // this count a model that only says "done" is nudged for ever (a scripted or stuck model never runs out of turns).
        if (!response.truncated && missing && lastRefinementFailure && this.options.refinement &&
            ++refinementRepairs > this.options.refinement.checker.repairBudget(this.options.maxFailureRepairs)) return lastRefinementFailure;
        // Code written into a reply has not run; saying so is what a model that wrote its eval out as text needs.
        const unrun = /```(?:ts|typescript|js|javascript)?\s*\n/.test(response.text ?? '') ?
          'The code in your reply was not run: code runs only when you call eval with it. ' : '';
        let historyText = response.text ?? '';
        let historyReasoning = response.reasoning;
        let repetitionTrimmed = false;
        if (response.truncated) {
          const trimmedText = trimDegenerateRepetitionTail(historyText);
          const trimmedReasoning = trimDegenerateRepetitionTail(historyReasoning);
          if (trimmedText.trimmed) {
            historyText = trimmedText.text ?? '';
            repetitionTrimmed = true;
          }
          if (trimmedReasoning.trimmed) {
            repetitionTrimmed = true;
          }
          // Never push looping reasoning_content (or a repetition marker inside thought) into message history,
          // so preserved-thinking chat templates cannot re-prime the exact same <think> loop on the next turn.
          if (repetitionTrimmed) {
            historyReasoning = undefined;
          }
        }
        if (response.truncated) consecutiveTruncatedNoAction++;
        else consecutiveTruncatedNoAction = 0;
        const feedback = response.truncated ? (continued ? `Your reply was cut off after ${messageTokens} tokens before any tool call, and this conversation has no room left to continue it. ` :
          repetitionTrimmed ? `Your reply was cut off ${limit === null ? 'at the length limit' : `at the ${limit}-token limit`} while repeating itself before any tool call. Stop repeating and ` :
          `Your reply was cut off ${limit === null ? 'at the length limit' : `at the ${limit}-token limit`} before any tool call. `) +
          (missing ? (repetitionTrimmed ? 'take the next step with one tool call.' : 'Take the next step with one tool call.') : STAGED_ANSWER) :
          unrun + (missing || STAGED_ANSWER);
        if (response.truncated && ++failureRepairs > (this.options.maxFailureRepairs ?? Infinity)) {
          session.runtime.trace.emit('model_incomplete', { call_id: callId, turn: turns,
            reason: 'truncated_without_action', evidence: 'completed_truncated_reply_without_executable_action',
            failed_continuations: failureRepairs, repair_limit: this.options.maxFailureRepairs });
          return 'model_incomplete: truncated_without_action (configured repair limit reached)';
        }
        if (response.truncated && consecutiveTruncatedNoAction >= 4) {
          session.runtime.trace.emit('model_incomplete', { call_id: callId, turn: turns,
            reason: 'truncated_without_action',
            evidence: repetitionTrimmed ? 'four_consecutive_repetition_truncated_replies' : 'four_consecutive_truncated_replies_without_action',
            consecutive_truncated: consecutiveTruncatedNoAction });
          return `model_incomplete: truncated_without_action (${consecutiveTruncatedNoAction} consecutive replies were cut off before any tool call)`;
        }
        // A reply cut off at its length limit is a decode still in progress, bounded by the turn budget and the repair
        // limit; only complete replies count.
        if (!response.truncated && ++repliesWithoutAction >= 4) {
          const said = (response.text ?? '').replace(/\s+/g, ' ').trim();
          session.runtime.trace.emit('model_incomplete', { call_id: callId, turn: turns,
            reason: 'no_action', evidence: 'four_consecutive_replies_without_a_tool_call', replies: repliesWithoutAction });
          return `model_incomplete: no_action (${repliesWithoutAction} replies in a row called no tool and returned no result` +
            (said ? `; the last one said: ${JSON.stringify(said.length > 200 ? said.slice(0, 200) + '...' : said)})` : ')');
        }
        messages.push({ role: 'assistant', content: historyText, ...thought(historyReasoning) }, { role: 'user', content: feedback });
        continue;
      }
      repliesWithoutAction = 0;
      consecutiveTruncatedNoAction = 0;
      this.proposals.push({ calls, value_confidence: response.value_confidence ?? [], released: true, messages: [...messages] });
      session.runtime.trace.emit('proposal', { call_id: session.runtime.currentCallId ?? null,
        phase: 'released', turn: turns, calls });
      const raw = calls.map(([name, args], i) => {
        const original = response.raw_calls?.[i] as Record<string, unknown> | undefined;
        const fn = original?.function as Record<string, unknown> | undefined;
        return original && fn && typeof fn.name === 'string' && typeof fn.arguments === 'string' ?
          { ...original, id: typeof original.id === 'string' && original.id ? original.id : `call_${turns}_${i}` } :
          { id: `call_${turns}_${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } };
      });
      if (calls.some(([name]) => name === 'escalate')) {
        const report = calls[0]?.[1];
        const keys = ['reason', 'evidence', 'attempted_work', 'remaining_subproblem'] as const;
        const valid = availableTools.some(item => (item as { function?: { name?: string } }).function?.name === 'escalate') &&
          calls.length === 1 && calls[0]?.[0] === 'escalate' && report &&
          Object.keys(report).length === keys.length && keys.every(key => typeof report[key] === 'string' && !!(report[key] as string).trim());
        session.turn = turns; session.turnReasoning = response.reasoning;
        const action = session.hostAction(calls[0]![0], report ?? {}, () => {
          const failure = fallbackIndex >= (this.options.fallbacks?.length ?? 0) ? 'escalation unavailable: no configured fallback remains' :
            !valid ? 'escalate must be offered as the only action and include all four nonempty report fields' :
            switchModel(report as { reason: string; evidence: string; attempted_work: string; remaining_subproblem: string });
          return failure ? { kind: 'rejected', text: failure } : { kind: 'ok', text:
            'Handoff accepted. Continue this same invocation from its existing scope and transcript. Do not repeat completed effects.' };
        }, String(raw[0]!.id));
        const failure = action.kind === 'ok' ? undefined : action.text;
        // Every sampled call stays in the history; only the first is answered by the handoff decision.
        messages.push({ role: 'assistant', content: replyText(response), tool_calls: raw, ...thought(response.reasoning) },
          { role: 'tool', tool_call_id: String(raw[0]!.id), content: action.text },
          ...raw.slice(1).map(call => ({ role: 'tool', tool_call_id: String(call.id), content: UNRUN_CALL })));
        if (action.kind === 'budget') return budgetStop(action.text);
        if (failure?.startsWith('escalation unavailable:') || failure?.startsWith('graph model ')) return failure;
        if (failure) {
          const repeated = stuck(failureSignature(calls, failure));
          if (repeated) { const stuckFailure = handoffStuck(repeated); if (stuckFailure) return stuckFailure; continue; }
          if (++failureRepairs > (this.options.maxFailureRepairs ?? Infinity)) return failure;
        }
        continue;
      }
      // An explicit inability report is a handoff opportunity, not a reason
      // to abandon a live scope when a configured stronger actor can continue.
      const terminalReport = calls.length === 1 && calls[0]?.[0] === 'return_result' ? calls[0][1] : undefined;
      if (!lastTurn && terminalReport && ['blocked', 'failed'].includes(String(terminalReport.status)) &&
          typeof terminalReport.reason === 'string' && terminalReport.reason.trim() &&
          fallbackIndex < (this.options.fallbacks?.length ?? 0)) {
        const report = { reason: `Actor reported ${terminalReport.status}`,
          evidence: terminalReport.reason,
          attempted_work: 'Inspect the retained transcript and live scope; completed effects must not be repeated.',
          remaining_subproblem: 'Complete the current invocation, or report the specific remaining blocker.' };
        session.turn = turns; session.turnReasoning = response.reasoning;
        const action = session.hostAction('return_result', terminalReport, () => {
          const failure = switchModel(report);
          return failure ? { kind: 'blocked', text: failure } : { kind: 'ok', text:
            'Inability report handed to the next configured actor. Continue from the existing scope and transcript.' };
        }, String(raw[0]!.id));
        messages.push({ role: 'assistant', content: replyText(response), tool_calls: raw.slice(0, 1), ...thought(response.reasoning) },
          { role: 'tool', tool_call_id: String(raw[0]!.id), content: action.text });
        if (action.kind !== 'ok') return action.text;
        repeatedFailure = ''; repeatedFailures = 0; repeatedError = ''; repeatedErrors = 0; recentTurnSigs.length = 0;
        continue;
      }
      const results: NativeResult[] = [];
      let refinementFailures: RefinementFailure[] | undefined;
      session.turn = turns;
      session.turnReasoning = response.reasoning;
      const previousFailureSerial = session.failureSerial;
      // After a failed eval or effect the rest of the reply does not run (a later action may depend on it), but every
      // sampled call stays in the history: read-only calls still run (a failure before them cannot change what they
      // read), the others are answered in one sentence as not run (decided 2026-11-12, MODEL_FACING_CHANGES.md).
      let stoppedAt: number | undefined;
      for (const [index, [name, args]] of calls.entries()) {
        if (timedOut()) return budgetStop('episode wall-clock budget exhausted');
        if (stoppedAt !== undefined) {
          const isReadOnlyHostTool = this.options.hostTools?.some(t => t.name === name && t.readOnly === true) ?? false;
          if (READ_ONLY_TOOLS.has(name) || isReadOnlyHostTool) results.push(await session.applyAsync(name, args,
            typeof raw[index]!.id === 'string' ? raw[index]!.id as string : undefined));
          else results.push({ kind: 'rejected', text: UNRUN_CALL });
          continue;
        }
        let appliedArgs = args;
        if (EVAL_ONLY_HELPER_TOOLS.has(name) && !(this.options.hostTools?.some(t => t.name === name))) {
          results.push({
            kind: 'rejected',
            text: `${name} is an eval-only helper, not a top-level tool; call eval with env.${name}(...) instead.`,
            codes: ['eval-only-helper'],
          });
          stoppedAt ??= index;
          continue;
        }
        if (name === 'read_code' && typeof appliedArgs.name === 'string' && /^\s*read_code\s*\(/i.test(appliedArgs.name)) {
          const inner = /^\s*read_code\s*\(\s*(?:\{\s*name\s*:\s*)?['"`]([^'"`]+)['"`]/i.exec(appliedArgs.name)?.[1];
          const bareHint = inner ? ` such as ${JSON.stringify(inner)}` : '';
          results.push({
            kind: 'rejected',
            text: `Pass only the bare symbol name${bareHint} to read_code rather than a call expression.`,
            codes: ['nested-read-code'],
          });
          stoppedAt ??= index;
          continue;
        }
        if (name === 'return_result' && returnResultGuard && (appliedArgs.status ?? 'success') === 'success') {
          const guardMessage = returnResultGuard(appliedArgs, { isRootCall });
          if (guardMessage) {
            results.push({ kind: 'rejected', text: guardMessage, codes: ['return-result-guard'] });
            stoppedAt ??= index;
            continue;
          }
        }
        if (name === 'return_result' && hintGuard && (appliedArgs.status ?? 'success') === 'success') {
          const failure = hintFailure(appliedArgs.value);
          if (failure) {
            results.push({ kind: 'rejected', text: `${failure.code}: ${failure.message}`, codes: [failure.code] });
            stoppedAt ??= index;
            continue;
          }
        }
        if (name === 'return_result' && this.options.refinement && (appliedArgs.status ?? 'success') === 'success') {
          const failures = await this.refinementGate(session, appliedArgs);
          if (failures) {
            refinementFailures = failures;
            results.push({ kind: 'rejected', text: failureFeedback(failures), codes: failures.map(failure => failure.code) });
            stoppedAt ??= index;
            continue;
          }
        }
        const result: NativeResult = await session.applyAsync(name, appliedArgs,
          typeof raw[index]!.id === 'string' ? raw[index]!.id as string : undefined);
        results.push(result);
        if (result.kind === 'blocked') return result.text;
        if (['blocked', 'budget', 'completed'].includes(result.kind)) break;
        // A later action may depend on this one's result. In particular, never
        // finish an older staged answer after the computation in this batch failed.
        if (['error', 'rejected', 'refused'].includes(result.kind) || session.failureSerial > previousFailureSerial)
          stoppedAt ??= index;
      }
      messages.push({ role: 'assistant', content: replyText(response), tool_calls: raw.slice(0, results.length), ...thought(response.reasoning) });
      // Near the end of the turn budget the model is told how many turns are left, so a task that cannot be finished
      // ends with an honest blocked or failed rather than by running out.
      const left = maxTurns === undefined ? Infinity : maxTurns - turns;
      const notice = left === 1 ? LAST_TURN_NOTICE :
        left <= 4 && left > 0 ? `\n\n[${left} turns left in this call. If the task cannot be finished, call return_result with status "blocked" and what is missing, or status "failed" and why.]` : '';
      let note: string | undefined;
      let compactToolMessageIndex = -1;
      for (const [index, result] of results.entries()) {
        const [name, args] = calls[index]!, id = String(raw[index]!.id);
        let content = result.text;
        // A cut-off output also shows the learned compact-value state of all of it, when that operator is selected.
        for (const full of result.cutOff ?? []) {
          const ref = await this.compactRef(session, { operator: 'compact-value', value: full,
            instructions: valueInstructions(name, this.purpose(session)) }, budget);
          if (ref) content += '\n\n' + framedState('compact-value', ref).trimEnd();
        }
        messages.push({ role: 'tool', tool_call_id: id, content: content + (index === results.length - 1 ? notice : '') });
        if (name === 'compact_history' && result.kind === 'ok') {
          note = clampCompactionNote(String(args.note)).note;
          compactToolMessageIndex = messages.length - 1;
        }
      }
      if (note !== undefined) {
        const rawUserNote = note;
        // With learned compaction selected, the note also carries the state of the note itself, captured in place in the
        // reply that wrote it: its rows attend to the whole conversation the note replaces.
        const history = await this.noteRef(session, sentRequest, response, note, turnNode);
        if (history) note += '\n\n' + framedState('compact-history', history);
        // If the model echoed its prior handover note verbatim after doing new work, attach a deterministic digest of
        // the intervening actions and teach it in one sentence to advance rather than repeating those steps.
        const elidedDigest = summarizeElidedTurns(messages, protectedLength);
        const repeatedPriorNote = Boolean(elidedDigest) && isNearDuplicateCompactionNote(lastPinnedRawNote, rawUserNote);
        if (repeatedPriorNote && compactToolMessageIndex >= 0) {
          const curMsg = messages[compactToolMessageIndex]!;
          if (typeof curMsg.content === 'string') {
            messages[compactToolMessageIndex] = {
              ...curMsg,
              content: curMsg.content + ' Note: your handover note repeated the previous note almost verbatim, so a digest of the intervening actions was attached—do not repeat those steps; advance to the next step or write your final deliverable.',
            };
          }
        }
        // The note speaks for everything before it: the conversation becomes the opening, the note, and the compaction
        // call with its result.
        const elided = pinNote(note, repeatedPriorNote ? elidedDigest : null) + collapseHistory(messages, protectedLength);
        lastPinnedRawNote = rawUserNote;
        if (elided) compactionEpoch++;
        compactedAt = requestChars(this.tools(session)) * tokensPerChar;
        compactedTurn = turns;
        session.runtime.trace.emit('compaction', { call_id: session.runtime.currentCallId ?? null, turn: turns,
          elided, note, ...(repeatedPriorNote ? { stale_note_repeat: true } : {}), estimated_tokens: Math.round(compactedAt) });
      }
      if (results.at(-1)?.kind === 'budget') return budgetStop('action or tool-call budget exhausted');
      const repairLimit = this.options.maxFailureRepairs;
      // A refinement rejected a proposed result: from the gate above, or from an eval that returned or finished one.
      const refinedResult = results.find(result => result.codes?.some(code => code === 'refinement-unsatisfied' || code === 'refinement-undecided'));
      if (refinementFailures || refinedResult) {
        lastRefinementFailure = refinementFailures ? `${refinementFailures[0]!.code}: ${refinementFailures[0]!.message}` :
          /refinement-(?:unsatisfied|undecided): [^\n]*/.exec(refinedResult!.text)?.[0] ?? 'refinement-unsatisfied: the result does not satisfy its refined type';
        if (++refinementRepairs > this.options.refinement!.checker.repairBudget(repairLimit)) return lastRefinementFailure;
        continue;
      }
      if (session.failureSerial > previousFailureSerial) {
        const repeated = stuck(failureSignature(calls, session.failureDebug?.message ?? results.at(-1)?.text ?? ''));
        if (repeated) { const failure = handoffStuck(repeated); if (failure) return failure; continue; }
        if (++failureRepairs > (repairLimit ?? Infinity))
          return `eval repair limit reached: ${session.failureDebug?.message ?? 'failure'}`;
        continue;
      }
      if (!session.failureDebug && results.some(result => result.kind === 'ok'))
        failureRepairs = 0;
      if (!results.some(result => ['error', 'rejected', 'refused'].includes(result.kind))) { repeatedFailure = ''; repeatedFailures = 0; repeatedError = ''; repeatedErrors = 0; }
      // A rejected or errored tool call is reported back to the model like a failed eval, within the same repair budget.
      const failed = results.find(result => ['error', 'rejected', 'refused'].includes(result.kind));
      if (failed) {
        const repeated = stuck(failureSignature(calls, failed.text));
        if (repeated) { const failure = handoffStuck(repeated); if (failure) return failure; continue; }
        if (++failureRepairs > (repairLimit ?? Infinity)) return `repair limit reached: ${failed.text}`;
        continue;
      }
      if (results.at(-1)?.kind === 'completed') return;
      if (calls.length > 0 && results.every(result => result.kind === 'ok')) {
        const okFull = `${JSON.stringify(calls)}\n${results.map(r => normalizeVolatileFields(r.text)).join('\n')}`;
        const okHash = hexDigest(`ok\0${okFull}`);
        recentTurnSigs.push({ hash: okHash, epoch: compactionEpoch });
        if (recentTurnSigs.length > 24) recentTurnSigs.shift();
        let hits = 0;
        let visibleHits = 0;
        for (const sig of recentTurnSigs) {
          if (sig.hash === okHash) {
            hits++;
            if (sig.epoch === compactionEpoch) visibleHits++;
          }
        }
        const n = recentTurnSigs.length;
        const cyclePeriod = detectPeriodicCycle(3);
        const cycle2Period = detectPeriodicCycle(2);
        // Scope hard-stop duplicate detection to the current uncompacted conversation epoch so
        // legitimate re-reads after `compact_history` (or auto-compaction) never trigger a false kill.
        if (visibleHits >= 5 || cyclePeriod > 0) {
          const evidence = cyclePeriod > 0 ? `periodic_${cyclePeriod}_turn_tool_cycle` : 'five_identical_tool_calls_in_recent_window';
          session.runtime.trace.emit('model_incomplete', { call_id: session.runtime.currentCallId ?? null, turn: turns,
            reason: 'repeated_failed_action', evidence });
          const detail = cyclePeriod > 0
            ? `the exact same ${cyclePeriod}-turn tool cycle repeated 3 times in a row`
            : `the exact same tool call returned the exact same output ${visibleHits} times within the last ${n} turns`;
          const msg = `model_incomplete: repeated_failed_action (${detail}: ${okFull.slice(0, 200)})`;
          const failure = handoffStuck(msg);
          if (failure) return failure;
          continue;
        }
        // Break exact-copy induction loops on the first repetition instead of echoing identical tool output until hit 5 kills the call.
        if (cycle2Period > 0 || visibleHits >= 2) {
          const lastMsg = messages.at(-1);
          if (lastMsg && lastMsg.role === 'tool' && typeof lastMsg.content === 'string') {
            const hasTrailingNotice = Boolean(notice) && lastMsg.content.endsWith(notice);
            const body = hasTrailingNotice ? lastMsg.content.slice(0, -notice.length) : lastMsg.content;
            const suffix = hasTrailingNotice ? notice : '';
            if (cycle2Period > 0) {
              if (visibleHits >= 2 && body.length > 1500) {
                lastMsg.content = `[Repeated ${cycle2Period}-turn loop: identical output (${body.length} chars) was already returned above in this ${cycle2Period}-turn cycle; do not repeat these calls again — take a different next action or call return_result.]\n${body.slice(0, 400)}\n...${suffix}`;
              } else {
                lastMsg.content = `${body}\n\n[Repeated ${cycle2Period}-turn loop: you just repeated the exact same ${cycle2Period} tool calls with the same outputs. Do not repeat them again — take a different next action or call return_result.]${suffix}`;
              }
            } else if (visibleHits >= 2) {
              if (body.length > 1500) {
                lastMsg.content = `[Duplicate tool call (${visibleHits}x): identical output (${body.length} chars) was already returned above; do not repeat this call — use the earlier output to take a different next action or call return_result.]\n${body.slice(0, 400)}\n...${suffix}`;
              } else {
                lastMsg.content = `${body}\n\n[Duplicate tool call (${visibleHits}x): this exact call already returned the same output above. Do not repeat it — take a different next action or call return_result.]${suffix}`;
              }
            }
          }
        }
      }
    }
  }
}

/** One sampled reasoning of a reasoned decision readout. */
type DecisionReasoning = { index: number; text: string; truncated: boolean; completionTokens: number | null;
  /** The generation's sampled ids, when its RL capture recorded them (the scorer scores them, not the text re-encoded). */
  ids?: number[] };
/** A generation's sampled token ids from its RL capture (`x_natlang_rl_capture.samples[].token_id`), or undefined. */
function sampledIds(response: ModelTurn): number[] | undefined {
  const samples = (response.raw_response?.x_natlang_rl_capture as { samples?: unknown } | undefined)?.samples;
  if (!Array.isArray(samples) || !samples.length) return undefined;
  const ids = samples.map(sample => (sample as { token_id?: unknown })?.token_id);
  return ids.every(id => Number.isSafeInteger(id)) ? ids as number[] : undefined;
}

/** Scorers that refused to condition on reasoning (`decision-reasoning-unsupported`): their readouts read out instantly. */
const reasoningRefused = new WeakSet<object>();

/** The reasoning a reply carries: what the server split off before `</think>` (every natlang engine does), else a
 * leading `<think>...</think>` block of the text (a server that splits nothing), else, for a reply cut off by its
 * token limit before it closed its reasoning, the text so far (the generation prompt opened the block, so all of it is
 * reasoning; the options are scored after it, closed), else none. */
function replyReasoning(response: ModelTurn): string {
  if (typeof response.reasoning === 'string') return response.reasoning;
  const text = response.text ?? '';
  const block = /^\s*<think>([\s\S]*?)<\/think>/.exec(text);
  if (block) return block[1]!;
  return response.truncated === true && !text.includes('</think>') ? text.replace(/^\s*<think>/, '') : '';
}

/**
 * Per-field marginals of a jointly scored decision over records: for each field, each of its values and the total
 * probability of the options that carry it (an option of an arm without the field adds nothing). Undefined when no
 * option is a record.
 */
function recordMarginals(values: readonly unknown[], probabilities: readonly number[]): Record<string, { value: string; probability: number }[]> | undefined {
  const out = new Map<string, Map<string, number>>();
  values.forEach((value, index) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    for (const [key, item] of Object.entries(value)) {
      const field = out.get(key) ?? new Map<string, number>(); out.set(key, field);
      const text = JSON.stringify(item);
      field.set(text, (field.get(text) ?? 0) + probabilities[index]!);
    }
  });
  return out.size ? Object.fromEntries([...out].map(([key, field]) => [key, [...field].map(([value, probability]) => ({ value, probability }))])) : undefined;
}
