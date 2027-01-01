# Exact Integer-Cent Invoice Math Playbook

Compose `planInvoiceReconciliation.nl` and `reconcileThreeWayMatch.nl` with deterministic integer-cent arithmetic in `invoiceMath.ts`.

## First-Principles Reconciliation Arithmetic
1. **Integer Cents Only:** Convert all currency amounts to exact integer cents before summing, applying discounts, or computing tax; never rely on binary floating-point equality (`0.1 + 0.2 !== 0.3`).
2. **Line-by-Line 3-Way Match:** Verify `invoice_qty <= received_qty <= po_qty`, `invoice_unit_price <= po_unit_price` (within tolerance), `sum(line_subtotals) == invoice_subtotal`, and `subtotal + tax - discount == invoice_total`, reporting exact cent variances for every mismatched field.
