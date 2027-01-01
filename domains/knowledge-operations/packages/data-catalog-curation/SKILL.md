# Data Catalog Curation & Entity Matching Playbook

Compose `normalizeCatalogRecord.nl` and `adjudicateEntityMatch.nl` with deterministic helpers in `normalizeMatch.ts` (`normalizeTitle`, `normalizeManufacturer`, `coreTokens`, `titleMatches`, `manufacturerMatches`, `isMatch`) and `predictions.ts` (`buildPredictions`, `serializePredictions`):

1. **Normalize deterministically first:** Standardize titles, brands, SKUs, and token sets with `normalizeMatch.ts` to filter clear matches and clear non-matches quickly.
2. **Adjudicate borderline pairs semantically (`adjudicateEntityMatch.nl`):** Separate cosmetic naming/punctuation differences from substantive mismatches (edition, version, pack size, platform, accessory vs base unit, model number).
3. **Validate & serialize predictions:** Build and emit `predictions.json` via `predictions.buildPredictions` and `predictions.serializePredictions`, confirming every pair ID is present and properly typed before finishing.
