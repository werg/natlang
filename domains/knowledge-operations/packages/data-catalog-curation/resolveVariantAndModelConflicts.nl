---
description: Disambiguate hard product/entity pairs with overlapping titles by checking model numbers, MPNs/SKUs, capacities, pack sizes, editions, and accessory-vs-product traps.
args:
  borderlinePairsJson: string
returns: { decisions: { pairId: string; isMatch: boolean; decisiveAttribute: string; rationale: string }[] }
---
Adjudicate each pair in `borderlinePairsJson` strictly from identity attributes:

1. Compare exact model/part numbers, generation/edition, capacity/dimensions/units, pack quantity, and main-product vs replacement-part/accessory status.
2. Mark `isMatch: false` whenever any core SKU-defining attribute conflicts, even if token overlap is high.
3. Mark `isMatch: true` when core identifiers align and differences are purely lexical/marketing/formatting noise.
