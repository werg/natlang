---
description: Map raw invoice, purchase order, and goods receipt documents into exact cent-arithmetic 3-way match checks and diagnose any numeric discrepancy.
args:
  poSummary: string
  receiptSummary: string
  invoiceSummary: string
returns: { lineMatchPlan: string[]; taxAndDiscountChecks: string[]; discrepancyHypotheses: string[] }
---
Plan the exact deterministic invoice reconciliation using the mounted invoice arithmetic helpers from `poSummary`, `receiptSummary`, and `invoiceSummary`:

1. **Line-item matching (`lineMatchPlan`):** Pair every invoice line SKU/description to its PO line and received quantity, converting all monetary figures to integer cents before multiplying or summing.
2. **Tax, freight & discounts (`taxAndDiscountChecks`):** Verify whether tax applies before or after line/order discounts, whether shipping/handling is authorized on the PO, and whether currency matches across all three documents.
3. **Discrepancy diagnosis (`discrepancyHypotheses`):** Flag quantity overbilling, unit-price variance, arithmetic sum errors on the vendor invoice, or duplicate billing lines for `auditInvoiceCompliance.nl`.
