import type { Coverage, InvoicePacket } from './types.js';

function decimal(n: number) {
  const [mantissa, exponent = '0'] = n.toString().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}

const abs = (n: bigint) => n < 0n ? -n : n;

// Round an exact ratio to nearest integer, breaking ties to even.
function round(n: bigint, divisor: bigint) {
  const q = abs(n) / divisor;
  const twice = 2n * (abs(n) % divisor);
  const up = twice > divisor || (twice === divisor && q % 2n === 1n);
  return (n < 0n ? -1n : 1n) * (up ? q + 1n : q);
}

export function match(p: InvoicePacket) {
  const lines = p.invoice_lines;
  const receipts = p.receiving_report.received_lines;
  // A common decimal scale preserves fractional quantities and sub-cent rates.
  const values = [p.freight_fee, p.tax_amount, p.invoice_total, p.po.authorized_total,
    ...lines.flatMap(l => [l.qty, l.unit_price, l.line_total]),
    ...receipts.flatMap(r => [r.qty_received, r.damaged_qty]),
    ...p.prior_paid_invoices.map(i => i.invoice_total)];
  const places = values.reduce((d, v) => Math.max(d, decimal(v).places), 2);
  const scale = 10n ** BigInt(places);
  const units = (n: number) => {
    const d = decimal(n);
    return d.digits * 10n ** BigInt(places - d.places);
  };
  const cent = scale / 100n;
  const price = (n: number) => round(units(n), cent);
  const products = lines.map(l => units(l.qty) * units(l.unit_price));
  const fees = units(p.freight_fee) + units(p.tax_amount);
  const total = round(products.reduce((a,b) => a+b, fees * scale), scale * cent);
  const authorized = units(p.po.authorized_total);
  const variance = round(total * cent - authorized, cent);
  const badLine = lines.findIndex((l,i) =>
    abs(round(products[i], scale * cent) - price(l.line_total)) > 1n);
  const badTotal = abs(total - price(p.invoice_total)) > 1n;
  const duplicate = p.prior_paid_invoices.some(i =>
    i.invoice_id === p.invoice_id ||
    (i.po_number === p.po.po_number &&
     i.vendor_name.trim().toLowerCase() === p.vendor_name.trim().toLowerCase() &&
     abs(units(i.invoice_total) - units(p.invoice_total)) <= cent));

  const preferred = p.vendor_tier === 'preferred';
  const withinBand = p.vendor_tier !== 'probation' &&
    variance <= (preferred ? 7500n : 2500n) &&
    variance * scale <= authorized * (preferred ? 2n : 1n);

  // Pool split deliveries and charge each received unit against the bill only once.
  const inventory = new Map<string, { received: bigint; damaged: bigint }>();
  for (const r of receipts) {
    const stock = inventory.get(r.sku) ?? { received: 0n, damaged: 0n };
    stock.received += units(r.qty_received);
    stock.damaged += units(r.damaged_qty);
    inventory.set(r.sku, stock);
  }
  const billed = new Map<Coverage['sku'], bigint>();
  for (const l of lines) billed.set(l.sku, (billed.get(l.sku) ?? 0n) + units(l.qty));
  const quantity = (n: bigint) => Number(n.toString() + 'e-' + places);
  let shortage = false;
  const coverage: Coverage[] = [];
  for (const [sku, count] of billed) {
    const stock = inventory.get(sku);
    const received = stock?.received ?? 0n;
    const damaged = stock?.damaged ?? 0n;
    const spare = received - damaged - count;
    if (!stock || spare < 0n) shortage = true;
    coverage.push({ sku, billed: quantity(count), received: quantity(received),
      recordedDamage: quantity(damaged), spareUnits: quantity(spare) });
  }
  return { total, variance, badLine, badTotal, duplicate, withinBand, shortage, coverage };
}
