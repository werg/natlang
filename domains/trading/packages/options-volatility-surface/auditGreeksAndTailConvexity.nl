---
description: Audit a proposed options structure for net Greeks balance (delta, gamma, vega, theta), max-loss bounds, expiration pin risk, and bid-ask slippage viability.
args:
  proposedStructureAndGreeks: string
  volSurfaceAndEventCalendar: string
  portfolioRiskLimits: string
returns: "{ approved: boolean; maxLossBounded: boolean; greekRisks: string[]; suggestedAdjustments: string[] }"
readout: json
---
Audit `proposedStructureAndGreeks` against `volSurfaceAndEventCalendar` and `portfolioRiskLimits`:

1. Verify max loss is explicitly bounded (`maxLossBounded`) and fits within portfolio drawdown/margin caps — reject uncovered short gamma ahead of binary events.
2. Flag theta decay vs holding horizon mismatches, vega exposure opposite to the vol-regime view, expiration pin risk, or prohibitive option bid-ask spreads (`greekRisks`, `suggestedAdjustments`).
