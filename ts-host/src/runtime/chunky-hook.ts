/**
 * Minimal, portable runtime hook contract for optional `chunky` subagent-to-megachunk Neuralese bridging.
 *
 * Kept free of Node built-ins and `model/` imports so `runtime/` remains workerd/browser portable and
 * preserves the directory layering invariant (`runtime` never imports `model`).
 * Zero runtime overhead when `NatlangRuntimeOptions.chunkyBridge` is unset.
 */

export type ChunkyEncodedMegachunk = {
  format?: string;
  code_b64: string;
  code_shape: [number, number, number] | number[];
  pooled_b64?: string;
  pooled_shape?: [number, number] | number[];
  dtype: string;
  byte_size?: number;
};

export type ChunkyEncodedMegachunkMeta = {
  format?: string;
  code_shape: [number, number, number] | number[];
  pooled_shape?: [number, number] | number[];
  dtype: string;
  code_bytes_b64: number;
  pooled_bytes_b64?: number;
  byte_size?: number;
};

export type ChunkyMegachunkTelemetry = {
  megachunk_id: string;
  chunks_added: number;
  compression_ratio: number;
  parent_call_id: string;
  child_call_id: string;
  child_name: string;
  parent_session_id: string;
  handoff_mode: 'trace_encode' | 'encoded_tensor';
  write_to_kb: boolean;
  trace_chars?: number;
  encoded_megachunk?: ChunkyEncodedMegachunkMeta;
};

export type ChunkyInvocationParam = {
  name: string;
  type: string;
  value: unknown;
};

export type ChunkyInvocationStartContext = {
  callId: string;
  parentCallId: string | null;
  taskId: string;
  definitionId: string;
  name: string;
  instructions: string;
  params: readonly ChunkyInvocationParam[];
  returns: string;
};

export type ChunkyChildCompleteContext = {
  callId: string;
  parentCallId: string;
  taskId: string;
  definitionId: string;
  name: string;
  instructions: string;
  params: readonly ChunkyInvocationParam[];
  returns: string;
  outcome: string;
  detail: string;
  returnValue: unknown;
  hasReturnValue: boolean;
  events: readonly Record<string, unknown>[];
  encodedMegachunk?: ChunkyEncodedMegachunk;
};

export interface ChunkyMegachunkHook {
  /** Called once a call's resolved instructions and arguments are ready. */
  onInvocationStart?(context: ChunkyInvocationStartContext): void | Promise<void>;
  /** Called when a child invocation completes and returns to its parent call. */
  onChildComplete(context: ChunkyChildCompleteContext): Promise<ChunkyMegachunkTelemetry | null | undefined>;
  /** Called when an invocation ends (after its children drain), allowing session cleanup. */
  onInvocationEnd?(callId: string, parentCallId: string | null): void | Promise<void>;
}
