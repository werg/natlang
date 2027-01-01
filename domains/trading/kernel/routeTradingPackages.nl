---
description: Route an active market and catalyst snapshot to the specialized trading strategy packages in domains/trading/packages/.
args:
  regimeAssessment: string
  triagedCatalysts: string
  availablePackages: string
returns: "{ selectedPackages: string[]; rationale: string }"
readout: json
---
Select the subset of `availablePackages` needed for the current `regimeAssessment` and `triagedCatalysts`.

1. Always include `portfolio-risk-and-execution` whenever orders or hedges may be emitted.
2. Include `event-catalyst-alpha` when verifiable 8-K, earnings, M&A, regulatory, or macro surprises are active.
3. Include `options-volatility-surface` when implied vs realized volatility spreads, earnings vol crush, or tail-hedging opportunities exist.
4. Include `cross-asset-stat-arb` when sector spillover, pairs divergence, or elevated macro beta warrants market-neutral spread construction.
