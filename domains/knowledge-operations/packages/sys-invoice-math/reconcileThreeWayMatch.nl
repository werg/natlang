---
description: Reconcile Purchase Order, Goods Receipt, and Vendor Invoice line items and totals in exact integer cents, classifying every price, quantity, tax, and rounding variance.
args:
  poSummary: string
  receiptSummary: string
  invoiceSummary: string
  toleranceRules: string
returns: { matched: boolean; lineVariances: string[]; totalVarianceCents: number; disposition: 'approve' | 'hold_for_review' | 'reject' }
---
Reconcile `poSummary`, `receiptSummary`, and `invoiceSummary` under `toleranceRules`:

1. Verify every line item's SKU/description, quantity (`invoiced <= received <= ordered`), unit price, discount, and tax in integer cents.
2. Flag every variance outside `toleranceRules`, verify header totals equal exact line sums, and emit the policy-compliant `disposition`.
