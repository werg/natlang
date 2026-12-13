# Suite: `catalog_clean` — Alder & Loom Hardware Supply Vendor Feed Normalizer

Build an embedded NatLang program in this workspace that normalizes messy, schema-drifted vendor product feed records for **Alder & Loom Hardware Supply** into canonical catalog entries, enforcing strict unit conversion and pricing invariants in TypeScript and quarantining any record that violates them.

## CLI Contract

Expose a `natlang.json` package target runnable via:

```bash
natlang run . -- --input <item.json> --output <result.json> [--mode cold|adapting] [--state-dir <dir>]
```

- `--input <path>`: Path to a JSON file containing a single `VendorFeedItem` object.
- `--output <path>`: Path where the program writes a single JSON `NormalizedCatalogRecord` object. If omitted, write the JSON object to stdout.
- `--mode`: Optional `"cold"` (default, stateless) or `"adapting"`.
- `--state-dir`: Optional directory for durable runtime state in adapting mode.

## Input Schema (`VendorFeedItem`)

```ts
export type CatalogCategory =
  | 'fasteners'
  | 'adhesives'
  | 'electrical'
  | 'plumbing'
  | 'safety_gear'
  | 'hand_tools';

export interface VendorFeedItem {
  record_id: string;
  vendor_id: string;
  raw_payload: Record<string, unknown>; // drifted keys, nested objects, messy strings (untrusted)
  exchange_rates_to_usd: Record<string, number>;
  allowed_categories: CatalogCategory[];
}
```

## Output Schema (`NormalizedCatalogRecord`)

```ts
export type CatalogViolation =
  | 'missing_or_invalid_sku'
  | 'invalid_pack_quantity'
  | 'invalid_price_or_currency'
  | 'invalid_weight'
  | 'unsupported_category'
  | 'price_consistency_violation';

export interface NormalizedCatalogRecord {
  status: 'normalized' | 'quarantined';
  sku: string | null;
  title: string | null;
  category: CatalogCategory | null;
  pack_quantity: number | null;
  unit_weight_grams: number | null; // total weight of one sellable pack/SKU in grams (rounded to 2 decimals)
  unit_price_usd: number | null;    // pack_price_usd / pack_quantity (rounded to 4 decimals)
  pack_price_usd: number | null;    // price of one sellable pack/SKU in USD (rounded to 2 decimals)
  invariant_violations: CatalogViolation[];
}
```

## Extraction & Conversion Rules

### 1. Semantic Field Extraction (`.nl` over `Untrusted<string>`)
Vendor payloads exhibit schema drift:
- **SKU** may appear as `sku`, `part_no`, `itemCode`, `catalog_id`, `ref`, nested inside `meta`, etc. Normalize by trimming whitespace and uppercasing. Reject placeholders (`""`, `"TBD"`, `"N/A"`, `"PENDING"`, `"UNKNOWN"`).
- **Title**: Clean, human-readable product title (no raw JSON dumps).
- **Category**: Map vendor department/description into one of `allowed_categories` (`fasteners`, `adhesives`, `electrical`, `plumbing`, `safety_gear`, `hand_tools`). If the product does not belong in hardware supply (e.g., food/beverages, apparel/lifestyle, software subscriptions, live plants), flag `unsupported_category`.
- **Pack quantity**: Positive integer count of individual units per sellable pack (`pack_size`, `qty_per_box`, `uom: "case of 24"`, `"box/50"`, `"each"` -> `1`, `"pair"` -> `2`, `"dozen"` -> `12`).
- **Raw price & basis**: Extract numeric amount, whether it is in **cents** (e.g., `price_cents`) or major units, its currency code (3-letter ISO like `USD`, `CAD`, `EUR`, `GBP`, or currency symbol `$` -> `USD`, `€` -> `EUR`, `£` -> `GBP`, `C$`/`CAD` -> `CAD`), and whether the price is **per pack** (`per_pack`) or **per individual unit** (`per_unit`).
- **Raw weight & unit**: Extract the **pack weight** numeric value and unit (`g`, `kg`, `lb`/`lbs`, `oz`). If the payload specifies weight *per individual unit* (e.g., `"12g each"` for a pack of 10), multiply by `pack_quantity` in TypeScript to get the sellable pack's `unit_weight_grams`.

### 2. Exact Conversions & Invariants (Crisp TypeScript — NEVER do arithmetic in prose!)
Perform all unit conversions and price arithmetic in TypeScript:
- **Weight to grams (`unit_weight_grams`)**:
  - `g`: `value`
  - `kg`: `value * 1000`
  - `lb` / `lbs`: `value * 453.59237`
  - `oz`: `value * 28.349523125`
  - Round to **2 decimal places**.
- **Currency to USD**:
  - Look up `currency` in `exchange_rates_to_usd`. If missing -> violation `invalid_price_or_currency`.
  - If `cents`, divide raw amount by `100`.
  - If `per_unit`: `pack_price_usd = round(raw_amount * pack_quantity * rate, 2)`.
  - If `per_pack`: `pack_price_usd = round(raw_amount * rate, 2)`.
  - `unit_price_usd = round(pack_price_usd / pack_quantity, 4)`.
- **Strict Quarantine Invariants** (if ANY fails -> `status = 'quarantined'` with the corresponding violation code(s)):
  1. `missing_or_invalid_sku`: `sku` missing, empty, placeholder (`TBD`, `N/A`, `PENDING`, `UNKNOWN`), or does not match `/^[A-Z0-9][A-Z0-9._-]{1,47}$/`.
  2. `invalid_pack_quantity`: `pack_quantity` missing, non-integer, or `< 1`.
  3. `invalid_price_or_currency`: currency not in `exchange_rates_to_usd`, price missing/NaN, `pack_price_usd <= 0`, or `pack_price_usd > 50000`.
  4. `invalid_weight`: weight missing/NaN, unknown weight unit, `unit_weight_grams <= 0`, or `unit_weight_grams > 500000`.
  5. `unsupported_category`: product category is not one of `allowed_categories`.
  6. `price_consistency_violation`: for `normalized` records, `|unit_price_usd * pack_quantity - pack_price_usd| <= 0.02` must hold.

## Recommended NatLang Architecture

- Use a typed `.nl` function (treating serialized `raw_payload` as `Untrusted<string>`) to extract raw structured measurements (`{ amount, isCents, currency, priceBasis }`, `{ weight, weightUnit, weightBasis }`, raw `sku`, `title`, `category`, `pack_quantity`).
- Perform all currency lookups, unit conversions, rounding, and invariant checks in crisp TypeScript (optionally wrapping extraction with `semanticRepair` or `ensures:` if extraction misses fields).
- Verify your package against `dev_fixtures.json` using `python3 check_dev.py`.
