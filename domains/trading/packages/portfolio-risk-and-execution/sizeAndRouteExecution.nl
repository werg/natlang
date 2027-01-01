---
description: Select order execution style (market, limit, post-only, twap, vwap, bracket) and risk-bounded sizing for a proposed trade ticket given liquidity, volatility, and portfolio limits.
args:
  proposedTicket: string
  liquidityAndVolSummary: string
  portfolioAnchor: string
  riskLimitsSummary: string
returns: "{ approved: boolean; executionAlgo: 'market' | 'limit' | 'post_only' | 'twap' | 'vwap' | 'bracket'; slices: number; adjustedWeightDelta: number; stopLossPct?: number; takeProfitPct?: number; notes: string }"
readout: json
---
Determine the risk-safe size and execution algorithm for `proposedTicket` using `liquidityAndVolSummary`, `portfolioAnchor`, and `riskLimitsSummary`.

1. Clamp `adjustedWeightDelta` strictly inside single-name, sector, gross, and net leverage limits.
2. When order size exceeds 2% of bar volume or spreads exceed 8 bps, choose `twap`/`vwap` with `slices >= 3` or passive `limit`/`post_only` execution.
3. Attach explicit `stopLossPct` and `takeProfitPct` for directional bets when volatility is elevated.
4. Set `approved: false` if the kill switch is active or expected slippage exceeds expected alpha.
