---
description: Classify the active cross-asset market regime, volatility posture, sector rotation, and recommended gross/net risk budget from the compressed market pulse and macro firehose.
args:
  portfolioAnchor: string
  compressedMarketSummary: string
  compressedNewsSummary: string
returns: "{ regime: 'bull_trend' | 'bear_drawdown' | 'macro_rate_shock' | 'earnings_shock' | 'sideways_mean_revert' | 'vol_crush'; confidence: number; recommendedGrossCap: number; recommendedNetRange: [number, number]; favoredStrategies: string[]; riskNotes: string }"
readout: json
---
Using `portfolioAnchor`, `compressedMarketSummary`, and `compressedNewsSummary`, classify the active market regime.

1. Evaluate breadth (advancers vs decliners), cross-sector dispersion, realized vs implied volatility, and macro/rates direction (bonds, gold, equity index leadership).
2. Identify whether the dominant driver is trending beta, macro rate repricing, idiosyncratic earnings dispersion, volatility compression, or range-bound mean reversion.
3. Recommend conservative `recommendedGrossCap` (<= 2.0) and `recommendedNetRange` bounds appropriate for this regime (tighten gross/net caps during `macro_rate_shock` and `bear_drawdown`).
4. List `favoredStrategies` (e.g., `event_catalyst`, `pairs_spread`, `defined_risk_options`, `volatility_harvest`, `defensive_hedge`, `hold_cash`) and concise `riskNotes`.
