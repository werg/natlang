---
description: Audit a proposed directional or relative-value trade for asymmetric payoff, expected edge after transaction costs/slippage, and clean invalidation levels before sizing.
args:
  proposedTradeThesis: string
  marketStateAndVolatility: string
  estimatedCostBps: number
returns: "{ takeTrade: boolean; expectedEdgeBps: number; rewardToRiskRatio: number; invalidationTrigger: string; keyAdverseScenarios: string[] }"
readout: json
---
Evaluate `proposedTradeThesis` given `marketStateAndVolatility` and `estimatedCostBps` from first-principles expected-value trading:

1. Estimate realistic net edge after spreads, slippage, borrow/funding, and commissions (`expectedEdgeBps`). Reject any trade where expected alpha does not clear `2.0 * estimatedCostBps`.
2. Require explicit asymmetry (`rewardToRiskRatio >= 1.5` unless win-rate edge is structurally high, e.g. statistical mean-reversion with tight stops) and a concrete observable `invalidationTrigger`.
3. Enumerate the 2–3 most dangerous `keyAdverseScenarios` (regime flip, crowding/squeeze, binary catalyst gap, liquidity vacuum) and set `takeTrade: false` if tail risk is unhedged or thesis is already crowded/stale.
