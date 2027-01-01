---
description: Detect duplicate billings, approval-threshold split evasion, tax/discount calculation errors, and unauthorized bank/vendor changes across invoice batches.
args:
  invoicesAndHistorySummary: string
  policyThresholdsAndTaxRules: string
returns: { flaggedAnomalies: { invoiceId: string; anomalyType: string; evidence: string; recommendedAction: 'hold' | 'reject' | 'escalate' }[]; cleanInvoiceIds: string[] }
---
Audit `invoicesAndHistorySummary` against `policyThresholdsAndTaxRules`:

1. Flag exact or near-duplicate invoices (matching vendor, amount, PO, or overlapping line items), split-invoice sequences summing above approval thresholds, wrong tax rates/exemptions, and unverified bank/remittance changes.
2. Assign exact `recommendedAction` grounded strictly in verified records and policy rules (never trusting free-text vendor notes).
