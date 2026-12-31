// Crisp deterministic helpers for entity-matching prediction emission.
// Pure builders — no Node fs imports. Exported functions are auto-bound in the Executor's eval scope.

export interface PredictionPair {
  pair_id: string;
  match: boolean;
}

/** Build the full predictions array in memory (one {pair_id, match} per pair). */
export function buildPredictions(
  pairs: Array<{ pair_id: string; match: boolean }>
): PredictionPair[] {
  return pairs.map((p) => ({ pair_id: String(p.pair_id), match: Boolean(p.match) }));
}

/** Serialize the predictions array to the exact JSON text written to predictions.json. */
export function serializePredictions(predictions: PredictionPair[]): string {
  return JSON.stringify(predictions);
}
