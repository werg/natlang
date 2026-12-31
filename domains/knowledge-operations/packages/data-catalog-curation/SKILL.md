# data-catalog-curation

Normalize catalog records and match them to canonical products.

## Crisp helpers (packages/data-catalog-curation/normalizeMatch.ts)

- `normalizeTitle(title)` — lowercase, strip punctuation, drop stopwords/filler tokens.
- `normalizeManufacturer(mfr)` — same normalization for manufacturer strings.
- `coreTokens(title)` — normalized title split into significant tokens.
- `titleMatches(left, right)` — true if normalized titles match or token overlap is sufficient (>= min length or >= 0.6 ratio with >= 4 overlap).
- `manufacturerMatches(left, right)` — true if normalized manufacturers match or token overlap covers the shorter set.
- `isMatch(left, right)` — true only when both title and manufacturer match.

## Crisp helpers (packages/data-catalog-curation/predictions.ts)

- `buildPredictions(pairs)` — build the full predictions array ({ pair_id, match }) in memory.
- `serializePredictions(predictions)` — serialize the predictions array to the exact JSON text written to predictions.json.

## Callable folder

- `normalizeCatalogRecord` (`normalizeCatalogRecord.nl`) — extract canonical attributes (brand, model, pack size, unit, category) and flag anomalies (contradictions, missing required fields, suspicious attributes) from a raw record summary under the catalog policy.

## Workflow

1. Read the raw record summary and catalog policy.
2. Extract canonical attributes and anomalies via `normalizeCatalogRecord`.
3. Normalize titles/manufacturers with `normalizeTitle`/`normalizeManufacturer`; decide matches with `isMatch`.
4. Build and serialize predictions with `buildPredictions`/`serializePredictions`.
