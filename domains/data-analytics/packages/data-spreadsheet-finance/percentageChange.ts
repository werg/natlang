/**
 * Compute a percentage change between a base and a new value.
 *
 * Returns null when the base is zero (undefined percentage change).
 *
 * @param base - The starting value (denominator).
 * @param newValue - The ending value.
 * @param decimals - Fractional digits in the returned percentage (default 2).
 */
export function computePercentageChange(base: number, newValue: number, decimals: number = 2): number | null {
  if (!Number.isFinite(base) || !Number.isFinite(newValue)) return null;
  if (Math.abs(base) < 1e-12) return null;
  const pct = ((newValue - base) / base) * 100;
  const factor = 10 ** decimals;
  return Math.round(pct * factor) / factor;
}

/**
 * Compute a weighted average over rows of { weight, value }.
 *
 * Returns null when the total weight is zero or no rows are provided.
 */
export function weightedAverage(rows: readonly { weight: number; value: number }[]): number | null {
  if (rows.length === 0) return null;
  let totalWeight = 0;
  let weightedSum = 0;
  for (const row of rows) {
    if (!Number.isFinite(row.weight) || !Number.isFinite(row.value)) continue;
    totalWeight += row.weight;
    weightedSum += row.weight * row.value;
  }
  if (Math.abs(totalWeight) < 1e-12) return null;
  return weightedSum / totalWeight;
}
