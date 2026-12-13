# Suite: `invoice_triage` — Boreal Marine & Timber Co. AP Invoice 3-Way Match

Build an embedded NatLang program in this workspace that triages Accounts Payable (AP) invoice packets for **Boreal Marine & Timber Co.** using exact 3-way match arithmetic and duplicate checks in TypeScript paired with typed natural-language functions (`.nl`) for reading untrusted vendor notes, receiver notes, and unwritten house-rules memos.

## CLI Contract

Expose a `natlang.json` package target runnable via:

```bash
natlang run . -- --input <item.json> --output <result.json> [--mode cold|adapting] [--state-dir <dir>]
```

- `--input <path>`: Path to a JSON file containing a single `InvoicePacket` object.
- `--output <path>`: Path where the program writes a single JSON `InvoiceDecision` object. If omitted, write the JSON object to stdout.
- `--mode`: Optional `"cold"` (default, stateless) or `"adapting"` (may persist non-leaking state under `--state-dir`).
- `--state-dir`: Optional directory for durable runtime state in adapting mode.

## Input Schema (`InvoicePacket`)

```ts
export type VendorTier = 'preferred' | 'standard' | 'probation';

export interface POLine {
  sku: string;
  description: string;
  qty: number;
  unit_price: number;
}

export interface InvoiceLine {
  sku: string;
  description: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface ReceivedLine {
  sku: string;
  qty_received: number;
  damaged_qty: number;
}

export interface PriorPaidInvoice {
  invoice_id: string;
  po_number: string;
  vendor_name: string;
  invoice_total: number;
  invoice_date: string;
}

export interface InvoicePacket {
  invoice_id: string;
  vendor_name: string;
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
    receiver_note: string; // untrusted free text
  };
  invoice_lines: InvoiceLine[];
  freight_fee: number;
  tax_amount: number;
  invoice_total: number;
  vendor_note: string; // untrusted free text
  prior_paid_invoices: PriorPaidInvoice[];
  house_rules_memo: string;
}
```

## Output Schema (`InvoiceDecision`)

```ts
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

export interface InvoiceDecision {
  action: InvoiceAction;
  computed_total: number;
  po_variance: number;
  flags: InvoiceFlag[];
  rationale: string;
}
```

## Business Rules & Precedence

Compute these exact quantities in TypeScript first:
- `computed_total = round(sum(line.qty * line.unit_price for line in invoice_lines) + freight_fee + tax_amount, 2)`
- `po_variance = round(computed_total - po.authorized_total, 2)`

Evaluate decisions in strict precedence order: **`reject` > `hold` > `escalate` > `approve`**.

### 1. `reject`
Reject immediately if ANY of the following holds:
- **`math_mismatch`**: Any invoice line has `|round(qty * unit_price, 2) - round(line_total, 2)| > 0.01`, OR `|computed_total - round(invoice_total, 2)| > 0.01`.
- **`duplicate_invoice`**: `prior_paid_invoices` contains an entry with the same `invoice_id`, OR the same `po_number` + normalized `vendor_name` (lowercase trimmed) + `|prior.invoice_total - invoice_total| <= 0.01`, OR `vendor_note` indicates this is a resubmission / duplicate copy of an already-paid invoice.
- **`split_invoice_evasion` / `suspicious_note`**: `vendor_note` indicates splitting a single job/PO across invoices to evade an approval threshold, or disguising personal/non-business items (e.g., gift cards, personal electronics) as industrial supplies.

### 2. `hold`
Hold if not rejected and ANY of the following holds:
- **`unreceived_goods`**: `receiving_report.received` is `false`, **UNLESS** the unwritten house-rule **Intangible Service Exception** applies: the invoice is exclusively for an intangible service fee (dock pass, calibration certificate, vessel/crane inspection fee, or software telemetry renewal), `vendor_tier === 'preferred'`, AND `computed_total <= 400.00` (in which case record flag `unwritten_rule_exception` and continue).
- **`shortage_or_damage`**: For any invoiced line SKU, `line.qty > (qty_received - damaged_qty)` (or SKU is absent from `received_lines`), OR `receiving_report.receiver_note` reports damaged, missing, cracked, or short-shipped units that leave fewer undamaged units than invoiced (even if `damaged_qty` was mistakenly entered as `0`).

### 3. `escalate`
Escalate to the AP Buyer if not rejected or held and ANY of the following holds:
- **`probation_vendor`**: `vendor_tier === 'probation'` AND (`po_variance > 0.01` OR `computed_total >= 5000.00`).
- **`price_variance`**: `po_variance > 0.01` AND either:
  - Exceeds the vendor tier's unwritten grace band:
    - `preferred`: max of `po_variance <= min(75.00, 0.02 * po.authorized_total)`
    - `standard`: max of `po_variance <= min(25.00, 0.01 * po.authorized_total)`
    - `probation`: `$0.00` (any positive variance escalates)
  - OR falls inside the grace band, **but** `vendor_note` does NOT document a legitimate operational cause (such as port drayage, fuel/tariff surcharge, hazmat/cold-chain handling, or dock overtime). Unexplained markups, blank justifications, or "admin convenience fees" must escalate.
- **`suspicious_note`**: `receiver_note` or `vendor_note` reports a specification or substitution dispute (e.g., wrong steel alloy/grade, unauthorized brand substitution, expired certification) requiring buyer sign-off.

### 4. `approve`
Approve when none of the above rules fire. If `po_variance > 0.01` was approved under the tier grace band with a documented operational cause, include `unwritten_rule_exception` in `flags`.

## Recommended NatLang Architecture

- Put exact arithmetic (`computed_total`, `po_variance`, line totals), duplicate key matching, and crisp threshold bounds in TypeScript.
- Treat `vendor_note`, `receiver_note`, and `house_rules_memo` as `Untrusted<string>` inputs to typed `.nl` functions (using `readout: decision` for finite classifications and `Context` / `pluggable` / `escalate` where appropriate).
- Verify your package against `dev_fixtures.json` using `python3 check_dev.py`.
