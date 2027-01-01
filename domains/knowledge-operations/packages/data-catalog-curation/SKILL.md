# Data Catalog Curation & Entity Matching Playbook

Compose `normalizeCatalogRecord.nl`, `adjudicateEntityMatch.nl`, `resolveVariantAndModelConflicts.nl`, and `auditPrecisionRecallTradeoff.nl` with crisp helpers (`normalizeMatch`, `predictions`).

## First-Principles Entity Resolution Craft
1. **Extract Structured Identity Tokens Deterministically First:** Normalize brand, manufacturer part number (MPN/SKU/UPC/ISBN), model number/generation, storage/size/weight/voltage capacity, color/finish, pack quantity (`1-pack` vs `6-pack`), and accessory vs main product status using `normalizeMatch`.
2. **Hard Non-Match Disqualifiers (`resolveVariantAndModelConflicts.nl`):**
   - Two items sharing a brand and product line are **NOT** a match if they differ in: exact model/SKU suffix (e.g., `Pro` vs `Air`, `Gen 2` vs `Gen 3`, `256GB` vs `512GB`), pack count (`single` vs `case of 12`), physical dimension/voltage/compatibility, or product-vs-accessory (`camera` vs `case/lens/battery for camera`)!
3. **True Matches Despite Noise:** Same brand + exact model/MPN + compatible specs match even when titles reorder words, abbreviate units (`16 GB` vs `16GB`), omit optional marketing adjectives, or differ in retailer formatting/price.
4. **Batched Borderline Adjudication & Complete Output (`auditPrecisionRecallTradeoff.nl`):** Handle obvious deterministic matches/conflicts quickly, batch borderline pairs cleanly (never 1-by-1 serial loops), and verify every pair ID is present in `predictions.json` via `predictions`.
