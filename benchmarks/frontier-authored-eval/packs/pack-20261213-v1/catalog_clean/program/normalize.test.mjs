import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize } from './normalize.ts';

const item = {
  record_id: 'sample', vendor_id: 'shop', raw_payload: {},
  exchange_rates_to_usd: { USD: 1, CAD: 0.75, GBP: 1.2, EUR: 1.1 },
  allowed_categories: ['plumbing']
};
function read(changes = {}, department = 'plumbing') {
  return normalize(item, {
    sku: '  pipe_3.x ', title: 'Copper   Elbow', quantity: 'dozen',
    amount: '125', isCents: true, currency: 'C$', priceBasis: 'per_unit',
    weight: '0.015', weightUnit: 'kg', weightBasis: 'per_unit', ...changes
  }, department);
}

test('cents, per-piece mass and price, SKU and title', () => {
  assert.deepEqual(read(), {
    status: 'normalized', sku: 'PIPE_3.X', title: 'Copper Elbow', category: 'plumbing',
    pack_quantity: 12, unit_weight_grams: 180, unit_price_usd: 0.9375,
    pack_price_usd: 11.25, invariant_violations: []
  });
});

test('round the converted pack before division, with independent bases', () => {
  const result = read({ amount: '1.005', currency: '$', priceBasis: 'per_pack',
    isCents: false, quantity: 'pair', weight: '1', weightUnit: 'oz' });
  assert.equal(result.pack_price_usd, 1.01);
  assert.equal(result.unit_price_usd, 0.505);
  assert.equal(result.unit_weight_grams, 56.7);
  assert.equal(read({ weight: '1', weightUnit: 'lbs', weightBasis: 'per_pack' }).unit_weight_grams, 453.59);
});

test('quarantine clears all fields and retains independent errors', () => {
  const result = read({ sku: 'pending', quantity: '1.25', amount: '-1', weightUnit: 'ml' }, 'electrical');
  assert.equal(result.status, 'quarantined');
  assert.deepEqual(result.invariant_violations, ['missing_or_invalid_sku','invalid_pack_quantity',
    'invalid_price_or_currency','invalid_weight','unsupported_category']);
  for (const [key, value] of Object.entries(result))
    if (key !== 'status' && key !== 'invariant_violations') assert.equal(value, null);
  assert.deepEqual(read({ currency: 'JPY' }).invariant_violations, ['invalid_price_or_currency']);
  assert.deepEqual(read({ quantity: null }).invariant_violations, ['invalid_pack_quantity']);
  assert.deepEqual(read({}, 'unsupported').invariant_violations, ['unsupported_category']);
});

test('upper and lower bounds apply to rounded totals', () => {
  const max = { amount: '5000000', currency: 'USD', weight: '500', quantity: 'each' };
  assert.equal(read(max).status, 'normalized');
  assert.deepEqual(read({ ...max, amount: '5000001', weight: '500.00001' }).invariant_violations,
    ['invalid_price_or_currency', 'invalid_weight']);
  assert.deepEqual(read({ ...max, amount: '0.4', weight: '0.000001' }).invariant_violations,
    ['invalid_price_or_currency', 'invalid_weight']);
});

test('accept exactly two cents of discrepancy and quarantine larger differences', () => {
  const pack = { amount: '2', currency: 'USD', priceBasis: 'per_pack', quantity: '400' };
  assert.equal(read(pack).status, 'normalized');
  assert.deepEqual(read({ ...pack, amount: '3', quantity: '600' }).invariant_violations,
    ['price_consistency_violation']);
});
