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

1. Read `portfolioAnchor` and `compressedMarketSummary` carefully: inspect current positions, `PORTFOLIO_RISK_AUDIT` (`risk_scale` drawdown/volatility throttle, `est_beta`, `CORR_CLUSTERS` anti-pile-up warnings), `POSITION_THESIS_AUDIT` (open-position hold/trim/hedge/exit recommendations when positions are open), `QUANT_SIGNALS`, `TOP_PAIRS_SIGNALS`, `FUNDING_CARRY` (24/7 perp annualized funding carry), `OPTIONS_VOL_SURFACE` (IV/RV & put-call skew when present), and `SESSION` (`LIVE` vs `STALE`). Only emit orders for `LIVE` instruments with adequate liquidity; never trade `STALE` closed-market quotes.
2. Manage open positions first: act on `POSITION_THESIS_AUDIT` to exit invalidated losers, trim converged winners (`|z| < 0.5`), or hedge excess factor beta; avoid stacking new same-direction bets inside an already-held `CORR_CLUSTERS` group.
3. Match sleeve to horizon and evaluate ALL institutional alpha sleeves before choosing `trade` vs `hold`:
   - **Event & Catalyst Alpha:** verifiable, non-rumor, non-superseded catalysts in `triagedCatalysts` where `priceMovedBeforeNews` is false; pair directional risk with a sector/benchmark hedge or explicit `bracket` (`stopLossPct`, `takeProfitPct`).
   - **Market-Neutral Relative Value & Pairs Stat-Arb:** high-conviction `pairs_spread` opportunities from `TOP_PAIRS_SIGNALS` (strong `|z|`, bounded half-life, no broken fundamental catalyst) or sector-neutral spreads—strongest on short-to-medium horizons and high-vol regimes.
   - **Volatility-Targeted Momentum, Reversion, Carry & Vol-Surface:** favor mean-reversion / cointegrated pairs / fresh catalysts / crowded `FUNDING_CARRY` on short horizons (`<= 2d`), cross-sectional relative-strength momentum (`RS20`/`MOMZ`) on multi-day swing horizons (`>= 5d`), and defined-risk options combos when `OPTIONS_VOL_SURFACE` shows mispriced IV/RV or skew.
4. Emit `action: "hold"` (empty `orders` and `multiLegStrategies`) when NO sleeve offers positive expected net alpha after spread, impact, commission, and borrow/funding costs, or when critical feeds are degraded. Do NOT default to `hold` merely because `triagedCatalysts` is empty when strong quantitative relative-strength, pairs-dislocation, carry, or vol-surface setups are live in `compressedMarketSummary`.
5. Enforce every bound in `riskLimitsSummary` and multiply intended sizing by `risk_scale` from `PORTFOLIO_RISK_AUDIT`, scaling near `VT_W` and within single-bar `$VOL` liquidity (`twap`/`vwap` for larger slices), and align `horizonSeconds` to the target window and signal half-life.
