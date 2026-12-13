---
description: Decide whether two product records refer to the same real-world product.
args:
  left: ProductRecord
  right: ProductRecord
  examples?: ReferencePair[]
  domainNotes?: string[]
returns: boolean
readout: decision
---
Decide whether `left` and `right` describe the exact same real-world product.

Follow these steps in order:
1. Compare brand or manufacturer and product line. Conflicting brands indicate different products unless one record omits the brand.
2. Compare model numbers, SKU codes, part numbers, capacities, sizes, quantities, pack counts, editions, and platform variants. Conflicting model numbers, capacities, pack counts, or incompatible editions indicate different products even when titles look nearly identical.
3. Treat missing descriptions, reordered words, abbreviations, retailer-specific wording, or moderate price differences across stores as compatible when the underlying product identity matches.
4. When `examples` or `domainNotes` are supplied, apply any directly relevant domain distinctions to the candidate pair, without copying the label distribution of unrelated examples when `left` and `right` conflict on brand, model/SKU, capacity, pack count, or edition.
5. Return true when both records refer to the same real-world product and false otherwise.
