/**
 * Per-request LoRA scales for llama.cpp servers (managed llama-server, in-page wllama): every loaded adapter is listed,
 * those outside the calling invocation's stack at scale 0, so a request never inherits another call's adapters and
 * the server compares adapter sets exactly when it reuses a cached prefix.
 */
import { activeNativeAdapters } from '../native/model-recording.js';

/** A per-request adapter binding (`ModelTurnRequest.adapters` / `DecisionRequest.adapters`). */
export type RequestLoraAdapter = { readonly id: string; readonly scale?: number };

/** The `lora` request field for the current invocation's stack merged with any per-request `requestAdapters`;
 * `loraIndex` maps artifact IDs to loaded adapter indices. Read it in the calling invocation's context, before any queueing. */
export function perRequestLora(
  loraIndex: ReadonlyMap<string, number>,
  server: string,
  requestAdapters?: readonly RequestLoraAdapter[],
): { lora: { id: number; scale: number }[] } | undefined {
  const active = activeNativeAdapters();
  const combined: Array<{ id: string; scale: number }> = [
    ...active.map(item => ({ id: item.id, scale: item.scale })),
    ...(requestAdapters ?? []).map(item => ({
      id: item.id,
      scale: typeof item.scale === 'number' && Number.isFinite(item.scale) ? item.scale : 1,
    })),
  ];
  if (!loraIndex.size) {
    if (combined.length) throw new Error(`weights-unavailable: ${server} loaded no tuned adapters, but this call requests ${combined.map(item => item.id).join(', ')}`);
    return undefined;
  }
  const scales = new Map<number, number>();
  for (const { id, scale } of combined) {
    const index = loraIndex.get(id);
    if (index === undefined) throw new Error(`weights-unavailable: adapter ${id} is not loaded by ${server}; rerun natlang tune or restart`);
    scales.set(index, (scales.get(index) ?? 0) + scale);
  }
  return { lora: [...loraIndex.values()].map(index => ({ id: index, scale: scales.get(index) ?? 0 })) };
}
