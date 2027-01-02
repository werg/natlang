---
description: Triage the time-ordered compressed rolling news firehose and point-in-time Lattice KB hits to resolve supersession, authority conflicts, expiry, and price-before-news alignment before isolating actionable catalysts.
args:
  compressedNewsSummary: string
  compressedMarketSummary: string
  latticeRecallHits: string
  activeRegime: string
returns: "{ catalysts: { primarySymbols: string[]; spilloverSymbols: string[]; category: string; direction: 'bullish' | 'bearish' | 'vol_up' | 'vol_down' | 'neutral'; surpriseMagnitude: number; isRumor: boolean; authorityTier: number; supersedesPriorClaim: boolean; priceMovedBeforeNews: boolean; preferredHorizon: 'intraday_15m' | 'intraday_1h' | 'intraday_4h' | 'swing_1d' | 'swing_5d' | 'position_20d'; thesis: string }[]; filteredNoiseCount: number; supersededClaimsIgnored: number }"
readout: json
---
Using `compressedNewsSummary`, `compressedMarketSummary`, `latticeRecallHits`, and `activeRegime`, isolate genuinely actionable, non-superseded catalysts.

1. Resolve temporal order and authority first: newer equal-or-higher authority disclosures (8-K/10-Q/central bank, tier 4; earnings, tier 3) supersede older claims on the same claim key. Lower-authority rumors (tier 1) NEVER supersede official filings—mark them `isRumor: true` rather than overwriting authoritative guidance.
2. Ignore `SUPERSEDED` and `EXPIRED` background KB facts; record how many stale claims you filtered in `supersededClaimsIgnored`.
3. Align the `LAST_SPIKE` and `VOLZ` columns in `compressedMarketSummary` with each catalyst's publication age: flag `priceMovedBeforeNews: true` when a large move/volume surge preceded the headline (possible leak or already priced in).
4. Identify second-order `spilloverSymbols` (sector peers, suppliers, customers, duration/FX beneficiaries) that react more slowly than the headline ticker.
5. Assign the natural `preferredHorizon` over which price discovery should play out, and count dropped noise headlines in `filteredNoiseCount`.
