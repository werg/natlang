# Invoice Math & 3-Way Match Playbook

Compose `planInvoiceReconciliation.nl` with exact integer-cent arithmetic in `invoiceMath.ts`:

1. Always convert dollar amounts to integer cents before computing line totals, taxes, discounts, and grand-total variances.
2. Reconcile PO quantity/price, received quantity, and invoiced quantity/price line by line, then pass the verified arithmetic report to `ops-invoicing` (`auditInvoiceCompliance.nl`).
