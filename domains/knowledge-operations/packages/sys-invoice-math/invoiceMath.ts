/**
 * Deterministic invoice arithmetic and 3-way match helpers.
 * All money math is rounded to 2 decimal places.
 */

export interface InvoiceLine {
  qty: number;
  unit_price: number;
}

export interface ReceivingLine {
  qty_received: number;
  damaged_qty: number;
  received: boolean;
}

/** Round to 2 decimal places. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** line_total = qty * unit_price (rounded to 2dp). */
export function lineTotal(line: InvoiceLine): number {
  return round2(line.qty * line.unit_price);
}

/** computed_total = sum(lines) + freight_fee + tax_amount (rounded to 2dp). */
export function computedTotal(lines: InvoiceLine[], freightFee: number, taxAmount: number): number {
  const sum = lines.reduce((acc, l) => acc + lineTotal(l), 0);
  return round2(sum + freightFee + taxAmount);
}

/** po_variance = computed_total - authorized_total (rounded to 2dp). */
export function poVariance(computed: number, authorizedTotal: number): number {
  return round2(computed - authorizedTotal);
}

/**
 * 3-way match check against the receiving report.
 * Returns flags for unreceived, shortage, and damaged lines.
 */
export function threeWayMatch(lines: InvoiceLine[], receiving: ReceivingLine[]): {
  unreceived: boolean;
  shortage: boolean;
  damaged: boolean;
} {
  let unreceived = false;
  let shortage = false;
  let damaged = false;
  for (let i = 0; i < lines.length; i++) {
    const r = receiving[i];
    if (!r) {
      unreceived = true;
      continue;
    }
    if (!r.received) unreceived = true;
    if (r.qty_received < lines[i].qty) shortage = true;
    if (r.damaged_qty > 0) damaged = true;
  }
  return { unreceived, shortage, damaged };
}

/** Detect exact duplicate invoices (same invoice_id) in prior_paid_invoices. */
export function isDuplicateInvoice(invoiceId: string, priorPaid: { invoice_id: string }[]): boolean {
  return priorPaid.some((p) => p.invoice_id === invoiceId);
}

/**
 * Detect split-invoice evasion: multiple smaller invoices against the same
 * PO/vendor staying just under an approval threshold.
 * Returns true if >=2 prior invoices share the same po+vendor and each is under the threshold.
 */
export function isSplitEvasion(
  po: string,
  vendor: string,
  threshold: number,
  priorPaid: { po: string; vendor: string; total: number }[]
): boolean {
  const same = priorPaid.filter((p) => p.po === po && p.vendor === vendor);
  return same.length >= 2 && same.every((p) => p.total < threshold);
}
