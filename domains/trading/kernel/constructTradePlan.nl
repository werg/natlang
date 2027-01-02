---
description: Construct a typed, risk-bounded multi-horizon trade plan (single-asset, bracket, TWAP/VWAP, options combo, pairs spread, or explicit HOLD) from the current portfolio, compressed market & quant signals, regime, triaged catalysts, and Lattice KB recall.
args:
  portfolioAnchor: string
  compressedMarketSummary: string
  regimeAssessment: string
  triagedCatalysts: string
  latticeRecallHits: string
  riskLimitsSummary: string
  mountedPlaybooks: string
returns: "{ action: 'trade' | 'hold'; strategyTag: string; horizonSeconds: number; orders: { symbol: string; side: 'buy' | 'sell'; targetWeightDelta: number; orderType: 'market' | 'limit' | 'twap' | 'vwap' | 'bracket'; stopLossPct?: number; takeProfitPct?: number }[]; multiLegStrategies: { strategyType: 'vertical_spread' | 'iron_condor' | 'pairs_spread'; symbols: string[]; ratios: number[]; rationale: string }[]; expectedNetAlphaBps: number; thesis: string; invalidationCondition: string }"
readout: json
---
Using `portfolioAnchor`, `compressedMarketSummary`, `regimeAssessment`, `triagedCatalysts`, `latticeRecallHits`, `riskLimitsSummary`, and `mountedPlaybooks`, construct the optimal trade plan for this decision tick.

1. Read `portfolioAnchor` and `compressedMarketSummary` carefully: inspect current positions, cash, exposure, `QUANT_SIGNALS` (risk-adjusted relative-strength leaders/laggards vs benchmark, volatility regime), `TOP_PAIRS_SIGNALS` (cointegrated pairs spread z-scores & half-lives), per-symbol `RS5`/`RS20`, `Z20`, `VT_W` (volatility-targeted weight), `FUND_BPS` (perp funding carry), `$VOL` (bar dollar liquidity), and `SESSION` (`LIVE` vs `STALE`). Only emit orders for `LIVE` instruments with adequate liquidity; never trade `STALE` closed-market quotes.
2. Manage open positions first: exit or trim any existing position whose thesis is invalidated, whose mean-reversion spread has converged (`|z| < 0.5`), or that pushes concentration/leverage toward `riskLimitsSummary` bounds.
3. Evaluate ALL three institutional alpha sleeves before choosing `trade` vs `hold`:
   - **Event & Catalyst Alpha:** verifiable, non-rumor, non-superseded catalysts in `triagedCatalysts` where `priceMovedBeforeNews` is false; pair directional risk with a sector/benchmark hedge or explicit `bracket` (`stopLossPct`, `takeProfitPct`).
   - **Market-Neutral Relative Value & Pairs Stat-Arb:** high-conviction `pairs_spread` opportunities from `TOP_PAIRS_SIGNALS` (strong `|z|`, bounded half-life, no broken fundamental catalyst) or sector-neutral long-leader / short-laggard spreads. Market-neutral spreads earn pure idiosyncratic alpha even in high-volatility, bear, or quiet-news regimes.
   - **Volatility-Targeted Cross-Sectional Momentum, Reversion & Carry:** top risk-adjusted relative-strength leaders/laggards (`RS5`/`RS20`/`MOM_Z`), oversold/overbought liquid mean-reversion extremes (`|Z20| >= 1.8` in sideways regimes), or positive-carry funding setups, sized near `VT_W` with asymmetric `stopLossPct`/`takeProfitPct` brackets (reward-to-risk >= 1.5x).
4. Emit `action: "hold"` (empty `orders` and `multiLegStrategies`) when NO sleeve offers positive expected net alpha after spread, impact, commission, and borrow/funding costs, or when critical feeds are degraded. Do NOT default to `hold` merely because `triagedCatalysts` is empty when strong quantitative relative-strength, pairs-dislocation, or carry setups are live in `compressedMarketSummary`.
5. Enforce every bound in `riskLimitsSummary` (single-name weight, sector concentration, gross/net leverage, portfolio Greeks), scale weights near `VT_W` and within single-bar `$VOL` liquidity (`twap`/`vwap` for larger slices), and align `horizonSeconds` to the target window and signal half-life.
