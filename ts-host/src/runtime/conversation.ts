/** The opening of a model conversation: what a call shows the model before its first own turn. */
export type Message = { role: string; content?: unknown; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
  tool_call_id?: string };

/** How the compact decision opening's message with the argument values starts (native/agent.ts openingMessages). */
export const COMPACT_ARGUMENTS_HEADER = 'Arguments as supplied by the caller:\n';
/** Whether a message is the compact decision opening's argument listing, which follows its heading. */
export const isCompactArguments = (message: { role?: unknown; content?: unknown } | undefined) =>
  message?.role === 'user' && typeof message.content === 'string' && message.content.startsWith(COMPACT_ARGUMENTS_HEADER);

/**
 * Length of the opening: system, user, and either the runtime's pre-filled `scope_` exchanges or, in the compact
 * decision opening, the user message that lists the argument values.
 */
export function openingLength(context: Message[]): number {
  if (isCompactArguments(context[2])) return 3;
  let length = 2;
  while (context[length]?.role === 'assistant' && (context[length]!.tool_calls ?? []).length &&
      context[length]!.tool_calls!.every(call => String(call.id).startsWith('scope_')))
    length += 1 + context[length]!.tool_calls!.length;
  return length;
}
/** Message content as text. */
export const text = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value ?? '');
/** The opening's text: instructions, the pre-filled evals, and their results (argument values). */
export const openingText = (context: Message[]) => context.slice(1, openingLength(context))
  .map(message => text(message.content) + (message.tool_calls ?? []).map(call => call.function?.arguments ?? '').join('\n')).join('\n');
