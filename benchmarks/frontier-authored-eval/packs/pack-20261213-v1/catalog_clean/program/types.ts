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

export type Department = CatalogCategory | "unsupported";
export type Basis = "per_pack" | "per_unit";
export type Fields = {
  sku: string | null;
  title: string | null;
  /** Count as written, including fractional or negative values, or a count word like dozen. */
  quantity: string | null;
  /** Signed decimal digits from the price, before conversion. */
  amount: string | null;
  isCents: boolean;
  currency: string | null;
  priceBasis: Basis;
  /** Signed decimal digits from the mass, before conversion. */
  weight: string | null;
  weightUnit: string | null;
  weightBasis: Basis;
};
