---
description: Audit liquidity depth, bid-ask spread, market impact, and execution horizon before routing orders so alpha is never lost to slippage or adverse selection.
args:
  orderPlanSummary: string
  orderBookAndVolumeStats: string
returns: "{ liquidityGrade: 'deep' | 'moderate' | 'thin'; estimatedSlippageBps: number; recommendedStyle: 'market' | 'limit' | 'post_only' | 'twap' | 'vwap'; maxSingleSlicePctAdv: number; executionWarnings: string[] }"
readout: json
---
Audit execution feasibility for `orderPlanSummary` using `orderBookAndVolumeStats`:

1. Classify `liquidityGrade` and estimate realistic `estimatedSlippageBps` from spread, bar volume participation, and volatility.
2. Prefer passive `limit`/`post_only` or multi-slice `twap`/`vwap` whenever order size exceeds 2% of bar volume or spreads exceed 8 bps; avoid crossing wide spreads on mean-reverting setups.
3. Flag liquidity cliffs (open/close auctions, halt risk, thin small-cap/option books) in `executionWarnings`.
