/**
 * The runtime's operator sites as data, for training rows built outside a run (`ts-host/scripts/operator-sites.mjs`,
 * scripts/neuralese_data/operator_rows.py; plans/neuralese/OPERATORS_RESTORE_20261117.md §9). Every string here comes
 * from the code the agent runs at that site (agent.ts `views` and the tool-result loop): the operator call's messages,
 * the block the consumer sees with the state in place (split around the state), the crisp text the consumer sees
 * without it, and whether the runtime would compact the value at all.
 */
import { completeJsonValue, listingLine, renderValue } from './agent.js';
import { SCOPE_VALUE_CHARS, sealedValuesChars } from './cutoff.js';
import { boundOperatorValue, compactionPageChars, extractSiteMessages, framedState, OPERATOR_COMPACT_CHARS, OPERATOR_MIN_CHARS, argumentInstructions, operatorPurpose, valueInstructions, viewSiteMessages,
  type ValueOperator } from './operator-frames.js';
import { PageStore } from './pages.js';
import { viewNote } from './prompt.js';
import { neuraleseRefSentinel, type NeuraleseRef } from './neuralese.js';

export type OperatorSiteRequest = {
  operator: ValueOperator;
  /** compact-value / extract: the whole text output or document; compact-params: the argument value (any JSON value). */
  value: unknown;
  /** The calling function's instructions (the call body). */
  purpose: string;
  /** compact-value: the tool whose output it is. */
  tool?: string;
  /** compact-params: the argument's name and type text. */
  argument?: { name: string; type: string };
  /** Optional call arguments included as concise parameters in `operatorPurpose`. */
  args?: Readonly<Record<string, unknown>>;
  /** The call's context budget in prompt tokens (sizes the shown page; null or absent: the floor). */
  context_tokens?: number | null;
  /** Explicit learned-compaction threshold for offline operator rows (default OPERATOR_COMPACT_CHARS; live runtime
   * calls use `shownCharsFor(context_tokens)` unless `compactionChars` / `NATLANG_NEURALESE_COMPACTION_CHARS` is set). */
  compaction_chars?: number;
  /** compact-value: the result's index in the call's transcript (names where all of it is). */
  entry?: number;
  /** compact-params: the receiving call cannot read its scope (a decision readout, agent.ts `sealedValues`): the value is
   * cut only past the context's share for values (`sealedValuesChars`, one argument), its note names no variable, and
   * the state is followed by the cut text. */
  sealed?: boolean;
};

const STATE_ID = 'nzs1_' + 'a'.repeat(52);

/** One operator site as the runtime renders it. */
export function operatorSite(request: OperatorSiteRequest) {
  const budget = compactionPageChars(request.context_tokens, request.compaction_chars ?? OPERATOR_COMPACT_CHARS);
  const purpose = operatorPurpose(request.purpose, request.args);
  const ref = { $neuralese: { id: STATE_ID } } as unknown as NeuraleseRef;
  const sentinel = neuraleseRefSentinel(ref);
  const split = (block: string) => {
    const at = block.indexOf(sentinel);
    return { before: block.slice(0, at), after: block.slice(at + sentinel.length) };
  };
  if (request.operator === 'compact-value') {
    if (typeof request.value !== 'string') throw new TypeError('compact-value reads a text output');
    const shown = new PageStore().show(request.value, `transcript.entry(${request.entry ?? 0}).output`, budget);
    const value = request.value;
    const tool = request.tool ?? 'tool';
    const instructions = valueInstructions(tool, purpose);
    return { operator: request.operator, messages: viewSiteMessages(boundOperatorValue(value, request.operator, request.context_tokens, instructions), instructions), tools: [],
      compacted: shown !== value && value.length >= OPERATOR_MIN_CHARS, text: shown,
      state: split(shown + '\n\n' + framedState('compact-value', ref).trimEnd()) };
  }
  if (request.operator === 'extract') {
    if (typeof request.value !== 'string') throw new TypeError('extract reads a text document');
    const value = request.value;
    const shown = new PageStore().show(value, `transcript.entry(${request.entry ?? 0}).output`, budget);
    return { operator: request.operator, messages: extractSiteMessages(boundOperatorValue(value, request.operator, request.context_tokens, purpose), purpose), tools: [],
      compacted: value.length >= OPERATOR_MIN_CHARS, text: shown,
      state: split(framedState('extract', ref).trimEnd()) };
  }
  if (request.operator !== 'compact-params') throw new TypeError(`no runtime site for operator ${String(request.operator)}`);
  const { name, type } = request.argument ?? { name: 'value', type: 'string' };
  const scope = request.sealed ? sealedValuesChars(request.context_tokens) : Math.max(SCOPE_VALUE_CHARS, budget);
  const source = request.sealed ? completeJsonValue(request.value, `argument ${name}`) : JSON.stringify(request.value);
  let incomplete = false;
  const shown = renderValue(request.value, { ...(request.sealed ? source === undefined ? { complete: `argument ${name}`, whole: true } :
    { budget: scope, whole: true } : { holder: name, budget: scope }), onIncomplete: () => { incomplete = true; } });
  const value = source ?? shown;
  const instructions = argumentInstructions(name, type, purpose);
  return { operator: request.operator, messages: viewSiteMessages(boundOperatorValue(value, request.operator, request.context_tokens, instructions), instructions), tools: [],
    compacted: source !== undefined && incomplete && value.length >= OPERATOR_MIN_CHARS, text: listingLine(name, type, shown),
    state: split(listingLine(name, type, sentinel + (request.sealed ? viewNote() + '\n' + shown : viewNote(name)))) };
}
