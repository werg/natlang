/** Parse accounting-formatted numbers such as "$1,250.50", "(420.25)", or "-98.4". */
export function parseAccountingNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const trimmed = raw.trim();
  if (!trimmed || /^(null|na|n\/a|-|—)$/i.test(trimmed)) return null;
  const isParenNeg = /^\(.*\)$/.test(trimmed);
  const unwrapped = isParenNeg ? trimmed.slice(1, -1).trim() : trimmed;
  const cleaned = unwrapped.replace(/[$€£¥,\s]/g, '');
  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return isParenNeg ? -Math.abs(value) : value;
}

/** Standard financial half-away-from-zero rounding to `decimals` fractional digits. */
export function roundHalfUp(value: number, decimals: number = 2): number {
  if (!Number.isFinite(value)) throw new Error('Cannot round non-finite numeric value');
  const factor = 10 ** decimals;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.floor(Math.abs(value) * factor + 0.5 + 1e-12)) / factor;
}

/** Convert an amount from `currency` into base currency using an uppercase FX rate table. */
export function convertToBaseCurrency(
  amount: number,
  currency: string,
  fxRates: Readonly<Record<string, number>>,
): number {
  const code = currency.trim().toUpperCase();
  const rate = fxRates[code];
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    throw new Error(`Missing or invalid FX rate for currency "${code}"`);
  }
  return amount * rate;
}

/** Compute percentage margin safely, returning null when denominator is zero. */
export function computeMarginPct(revenue: number, cost: number, decimals: number = 2): number | null {
  if (Math.abs(revenue) < 1e-12) return null;
  return roundHalfUp(((revenue - cost) / revenue) * 100, decimals);
}

/** Compute percentage change ((current - base) / |base|) * 100 safely, returning null when base is zero. */
export function computePercentageChange(
  baseValue: number,
  currentValue: number,
  decimals: number = 2,
): number | null {
  if (Math.abs(baseValue) < 1e-12) return null;
  return roundHalfUp(((currentValue - baseValue) / Math.abs(baseValue)) * 100, decimals);
}

/** Compute a weighted average sum(value * weight) / sum(weight), returning null when total weight is zero. */
export function weightedAverage(
  items: ReadonlyArray<{ value: number; weight: number }>,
): number | null {
  let num = 0;
  let den = 0;
  for (const item of items) {
    if (!Number.isFinite(item.value) || !Number.isFinite(item.weight)) continue;
    num += item.value * item.weight;
    den += item.weight;
  }
  if (Math.abs(den) < 1e-12) return null;
  return num / den;
}

/** Keep the first occurrence of each record key and report the count of dropped duplicates. */
export function deduplicateByKey<T>(
  rows: readonly T[],
  keyFn: (row: T) => string,
): { unique: T[]; duplicateCount: number } {
  const seen = new Set<string>();
  const unique: T[] = [];
  let duplicateCount = 0;
  for (const row of rows) {
    const key = keyFn(row).trim();
    if (!key) continue;
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    unique.push(row);
  }
  return { unique, duplicateCount };
}
