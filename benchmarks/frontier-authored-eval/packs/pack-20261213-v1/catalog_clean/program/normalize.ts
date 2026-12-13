import type { CatalogViolation, Department, Fields, NormalizedCatalogRecord, VendorFeedItem } from './types.js';

const countWords = new Map(Object.entries({
  each: 1, ea: 1, single: 1, one: 1, unit: 1, piece: 1, pair: 2, dozen: 12
}));
const currencies = new Map(Object.entries({
  '$': 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', 'C$': 'CAD', 'CA$': 'CAD', 'CAD$': 'CAD'
}));
const gramFactors = new Map<string, string>();
for (const [names, factor] of [
  [['g', 'gm', 'gms', 'gram', 'grams'], '1'],
  [['kg', 'kgs', 'kilogram', 'kilograms'], '1000'],
  [['lb', 'lbs', 'pound', 'pounds'], '453.59237'],
  [['oz', 'ounce', 'ounces'], '28.349523125']
] as const) {
  for (const name of names) gramFactors.set(name, factor);
}

// Decimal fractions keep rounding ties exact even after several multiplications.
type Fraction = { n: bigint; d: bigint };
function decimal(raw: string | null): Fraction | null {
  const match = /^\+?(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(raw?.trim() ?? '');
  if (!match) return null;
  const [, whole, fraction = '', exponent = '0'] = match;
  const digits = whole + fraction;
  const scale = fraction.length - Number(exponent);
  if (!digits || digits.length > 1000 || Math.abs(scale) > 1000) return null;
  const n = BigInt(digits);
  if (!n) return null;
  return scale < 0 ? { n: n * 10n ** BigInt(-scale), d: 1n } : { n, d: 10n ** BigInt(scale) };
}

function quantity(raw: string | null): number | null {
  const word = countWords.get(raw?.trim().toLowerCase() ?? '');
  if (word) return word;
  const value = decimal(raw);
  if (!value || value.n % value.d) return null;
  const count = Number(value.n / value.d);
  return Number.isSafeInteger(count) ? count : null;
}

function roundRatio(n: bigint, d: bigint): bigint {
  return (2n * n + d) / (2n * d);
}

// Returns hundredths of the destination unit. A missing count blocks per-piece
// conversion but does not by itself imply an invalid raw price or mass.
function convert(value: Fraction, factor: Fraction, count: number, cents = false): bigint {
  return roundRatio(value.n * factor.n * BigInt(count) * (cents ? 1n : 100n), value.d * factor.d);
}

export function normalize(item: VendorFeedItem, fields: Fields, department: Department): NormalizedCatalogRecord {
  const errors: CatalogViolation[] = [];
  const sku = fields.sku?.trim().toUpperCase() ?? '';
  if (!/^[A-Z0-9][A-Z0-9._-]{1,47}$/.test(sku) || ['TBD', 'N/A', 'PENDING', 'UNKNOWN'].includes(sku))
    errors.push('missing_or_invalid_sku');

  const count = quantity(fields.quantity);
  if (!count) errors.push('invalid_pack_quantity');

  const label = fields.currency?.trim().toUpperCase() ?? '';
  const code = currencies.get(label) ?? label;
  const rates = item.exchange_rates_to_usd;
  const rate = /^[A-Z]{3}$/.test(code) && Object.hasOwn(rates, code) ? decimal(String(rates[code])) : null;
  const amount = decimal(fields.amount);
  const priced = fields.priceBasis === 'per_unit' ? count : 1;
  const cents = amount && rate && priced ? convert(amount, rate, priced, fields.isCents) : null;
  if (!amount || !rate || (cents !== null && (cents <= 0n || cents > 5_000_000n)))
    errors.push('invalid_price_or_currency');

  const unit = fields.weightUnit?.trim().toLowerCase().replace(/\.$/, '') ?? '';
  const factor = decimal(gramFactors.get(unit) ?? null);
  const weight = decimal(fields.weight);
  const weighed = fields.weightBasis === 'per_unit' ? count : 1;
  const mass = weight && factor && weighed ? convert(weight, factor, weighed) : null;
  if (!weight || !factor || (mass !== null && (mass <= 0n || mass > 50_000_000n)))
    errors.push('invalid_weight');

  const category = department !== 'unsupported' && item.allowed_categories.includes(department) ? department : null;
  if (!category) errors.push('unsupported_category');

  // Price consistency uses ten-thousandths of a dollar, including at the boundary.
  const unitPrice = count && cents !== null ? roundRatio(cents * 100n, BigInt(count)) : null;
  if (!errors.length && unitPrice !== null && count && cents !== null) {
    const difference = unitPrice * BigInt(count) - cents * 100n;
    if (difference < -200n || difference > 200n) errors.push('price_consistency_violation');
  }
  if (errors.length) return {
    status: 'quarantined', sku: null, title: null, category: null, pack_quantity: null,
    unit_weight_grams: null, unit_price_usd: null, pack_price_usd: null, invariant_violations: errors
  };

  const title = fields.title?.replace(/\s+/g, ' ').trim();
  return {
    status: 'normalized', sku, title: title && !/^[{[]/.test(title) ? title : null, category,
    pack_quantity: count, unit_weight_grams: Number(mass) / 100,
    unit_price_usd: Number(unitPrice) / 10000, pack_price_usd: Number(cents) / 100,
    invariant_violations: []
  };
}
