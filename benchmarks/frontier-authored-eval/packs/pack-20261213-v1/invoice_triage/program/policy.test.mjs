import test from 'node:test';
import assert from 'node:assert/strict';
import { match } from './match.ts';
import { decideInvoice } from './policy.ts';

function packet(amount = 100, authorization = amount) {
  const item = { sku: 'R', description: 'Rope', qty: 1, unit_price: amount };
  return {
    vendor_name: ' Bay Works ', vendor_tier: 'standard', invoice_id: 'current',
    invoice_date: '2026-01-01', invoice_total: amount, freight_fee: 0, tax_amount: 0,
    prior_paid_invoices: [], vendor_note: '', house_rules_memo: '',
    invoice_lines: [{ ...item, line_total: amount }],
    po: { po_number: 'P', currency: 'USD', authorized_total: authorization,
      line_items: [{ ...item, unit_price: authorization }] },
    receiving_report: { received: true, receiver_note: '',
      received_lines: [{sku: 'R', qty_received: 1, damaged_qty: 0}] }
  };
}

// Supply decision values directly to isolate policy from model quality.
async function expect(p, action, flags, evidence = {}) {
  const readers = Object.fromEntries(Object.entries(evidence).map(([name,value]) => [name, async () => value]));
  const result = await decideInvoice(p, match(p), readers);
  assert.equal(result.action, action);
  assert.deepEqual(result.flags, flags);
}

test('round the extended sum once, including freight and tax', () => {
  const p = packet(1.02, 1);
  p.invoice_lines = [1,2].map(() => ({...p.invoice_lines[0], unit_price: 0.334, line_total: 0.33}));
  p.freight_fee = 0.15;
  p.tax_amount = 0.2;
  const m = match(p);
  assert.equal(m.total, 102n);
  assert.equal(m.variance, 2n);
  assert.equal(m.badLine, -1);
  assert.equal(m.badTotal, false);
});

test('one-cent tolerance and rejection before hold', async () => {
  const p = packet();
  p.invoice_lines[0].line_total = 100.01;
  p.invoice_total = 99.99;
  await expect(p, 'approve', []);
  p.invoice_lines[0].line_total = 100.02;
  p.receiving_report.received = false;
  await expect(p, 'reject', ['math_mismatch']);
});

test('normalized paid key uses inclusive raw cent difference', async () => {
  const p = packet();
  const prior = { invoice_id: 'other', vendor_name: 'bay works', po_number: 'P', invoice_total: 100.01 };
  p.prior_paid_invoices.push(prior);
  await expect(p, 'reject', ['duplicate_invoice']);
  prior.invoice_total = 100.011;
  await expect(p, 'approve', []);
  prior.invoice_id = p.invoice_id;
  await expect(p, 'reject', ['duplicate_invoice']);
});

test('repeated SKUs share inventory and damage takes priority over price', async () => {
  const p = packet();
  p.invoice_lines.push({...p.invoice_lines[0]});
  p.invoice_total = 200;
  await expect(p, 'hold', ['shortage_or_damage']);
  p.receiving_report.received_lines.push({sku:'R',qty_received:2,damaged_qty:1});
  await expect(p, 'escalate', ['price_variance']);
  p.receiving_report.receiver_note = 'Dock correction';
  await expect(p, 'hold', ['shortage_or_damage'], {receipt:'short_or_damaged'});
});

test('service waiver requires preferred tier and inclusive cap', async () => {
  for (const amount of [400,400.01]) {
    const p = packet(amount);
    p.receiving_report.received = false;
    p.receiving_report.received_lines = [];
    await expect(p, 'hold', ['unreceived_goods']);
    p.vendor_tier = 'preferred';
    await expect(p, 'hold', ['unreceived_goods'], {service:false});
    if (amount === 400) await expect(p, 'approve', ['unwritten_rule_exception'], {service:true});
  }
});

test('grace requires documentation and respects both ceilings', async () => {
  for (const [tier, base, extra] of [['preferred',1000,20],['preferred',5000,75],['standard',1000,10],['standard',5000,25]]) {
    const p = packet(base+extra, base);
    p.vendor_tier = tier;
    await expect(p, 'escalate', ['price_variance']);
    p.vendor_note = 'Explanation';
    await expect(p, 'approve', ['unwritten_rule_exception'], {vendor:'ordinary',cause:true});
    p.invoice_total += 0.01;
    p.tax_amount = 0.01;
    await expect(p, 'escalate', ['price_variance'], {vendor:'ordinary'});
  }
});

test('probation thresholds and both escalation flags', async () => {
  const p = packet(5000);
  p.vendor_tier = 'probation';
  await expect(p, 'escalate', ['probation_vendor']);
  p.po.authorized_total = 4999.98;
  await expect(p, 'escalate', ['probation_vendor','price_variance']);
});

test('distinguish billing abuse from a buyer dispute', async () => {
  const p = packet();
  p.vendor_note = 'Supplier statement';
  await expect(p, 'escalate', ['suspicious_note'], {vendor:'spec_dispute'});
  p.receiving_report.received = false;
  await expect(p, 'reject', ['suspicious_note'], {vendor:'personal_purchase'});
  await expect(p, 'reject', ['split_invoice_evasion'], {vendor:'threshold_split'});
  await expect(p, 'reject', ['duplicate_invoice'], {vendor:'paid_copy'});
});
