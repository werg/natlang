---
description: Select a defined-risk options combo structure (vertical spread, iron condor, protective put spread, or abstain) matched to implied vs realized volatility and directional thesis.
args:
  underlyingSummary: string
  volatilitySurfaceSummary: string
  portfolioGreeksAnchor: string
  catalystThesis: string
returns: "{ strategyType: 'vertical_spread' | 'iron_condor' | 'protective_put_spread' | 'hold'; right?: 'call' | 'put'; targetMoneynessOffsets: number[]; targetDaysToExpiry: number; maxRiskWeight: number; rationale: string }"
readout: json
---
Design a defined-risk options trade from `underlyingSummary`, `volatilitySurfaceSummary`, `portfolioGreeksAnchor`, and `catalystThesis`.

1. Verify that adding the trade stays inside portfolio dollar delta, gamma, and vega budgets in `portfolioGreeksAnchor`.
2. Choose `iron_condor` only when IV exceeds realized volatility and directional drift is bounded; choose `vertical_spread` for directional catalysts with capped vega/theta drag; choose `protective_put_spread` for downside tail hedging.
3. Return `strategyType: "hold"` when bid-ask spread or vol pricing removes positive expected value.
