import type { Untrusted } from '@natlang/node';

export type VendorTier = 'preferred' | 'standard' | 'probation';

export type POLine = {
  sku: Untrusted<string>;
  description: Untrusted<string>;
  qty: number;
  unit_price: number;
}

export type InvoiceLine = {
  sku: Untrusted<string>;
  description: Untrusted<string>;
  qty: number;
  unit_price: number;
  line_total: number;
}

export type ReceivedLine = {
  sku: Untrusted<string>;
  qty_received: number;
  damaged_qty: number;
}

export type PriorPaidInvoice = {
  invoice_id: string;
  po_number: string;
  vendor_name: Untrusted<string>;
  invoice_total: number;
  invoice_date: string;
}

export type InvoicePacket = {
  invoice_id: string;
  vendor_name: Untrusted<string>;
  vendor_tier: VendorTier;
  invoice_date: string;
  po: {
    po_number: string;
    currency: string;
    authorized_total: number;
    line_items: POLine[];
  };
  receiving_report: {
    received: boolean;
    received_lines: ReceivedLine[];
    receiver_note: Untrusted<string>; // untrusted free text
  };
  invoice_lines: InvoiceLine[];
  freight_fee: number;
  tax_amount: number;
  invoice_total: number;
  vendor_note: Untrusted<string>; // untrusted free text
  prior_paid_invoices: PriorPaidInvoice[];
  house_rules_memo: Untrusted<string>;
}

export type InvoiceAction = 'approve' | 'hold' | 'escalate' | 'reject';

export type InvoiceFlag =
  | 'math_mismatch'
  | 'duplicate_invoice'
  | 'unreceived_goods'
  | 'shortage_or_damage'
  | 'price_variance'
  | 'probation_vendor'
  | 'unwritten_rule_exception'
  | 'split_invoice_evasion'
  | 'suspicious_note';

export type InvoiceDecision = {
  action: InvoiceAction;
  computed_total: number;
  po_variance: number;
  flags: InvoiceFlag[];
  rationale: string;
}

export type VendorIssue = 'ordinary' | 'paid_copy' | 'threshold_split' | 'personal_purchase' | 'spec_dispute';
export type ReceiptIssue = 'clear' | 'short_or_damaged' | 'spec_dispute';
export type Item = { sku: Untrusted<string>; description: Untrusted<string> };
export type Coverage = {
  sku: Untrusted<string>;
  billed: number;
  received: number;
  recordedDamage: number;
  spareUnits: number;
};
