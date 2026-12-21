# sys-invoice-math

Deterministic invoice math and 3-way match helpers.

## Helpers (packages/sys-invoice-math/invoiceMath.ts)

- `round2(n)` — round to 2 decimal places.
- `lineTotal(line)` — line_total = qty * unit_price.
- `computedTotal(lines, freightFee, taxAmount)` — sum(lines) + freight + tax.
- `poVariance(computed, authorizedTotal)` — computed_total - authorized_total.
- `threeWayMatch(lines, receiving)` — flags unreceived / shortage / damaged.
- `isDuplicateInvoice(invoiceId, priorPaid)` — exact duplicate detection.
- `isSplitEvasion(po, vendor, threshold, priorPaid)` — split-invoice evasion detection.

Use these in eval instead of mental math.
