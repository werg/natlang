---
description: Construct a typed, risk-bounded multi-horizon trade plan (single-asset, bracket, TWAP/VWAP, options combo, pairs spread, or explicit HOLD) from the current portfolio, regime, and triaged catalysts.
args:
  portfolioAnchor: string
  regimeAssessment: string
  triagedCatalysts: string
  riskLimitsSummary: string
  mountedPlaybooks: string
returns: "{ action: 'trade' | 'hold'; strategyTag: string; horizonSeconds: number; orders: { symbol: string; side: 'buy' | 'sell'; targetWeightDelta: number; orderType: 'market' | 'limit' | 'twap' | 'vwap' | 'bracket'; stopLossPct?: number; takeProfitPct?: number }[]; multiLegStrategies: { strategyType: 'vertical_spread' | 'iron_condor' | 'pairs_spread'; symbols: string[]; ratios: number[]; rationale: string }[]; expectedNetAlphaBps: number; thesis: string; invalidationCondition: string }"
readout: json
---
Using `portfolioAnchor`, `regimeAssessment`, `triagedCatalysts`, `riskLimitsSummary`, and `mountedPlaybooks`, construct the optimal trade plan for this decision tick.

1. Check whether any catalyst or relative-value dislocation offers positive expected net alpha after spread, Almgren-Chriss impact, commission, and borrow/funding costs. If not, emit `action: "hold"` with empty `orders` and `multiLegStrategies`.
2. Enforce every bound in `riskLimitsSummary` (single-name weight, sector concentration, gross/net leverage, portfolio Greeks) before emitting orders.
3. Prefer market-neutral `pairs_spread` or defined-risk `vertical_spread`/`iron_condor` structures when macro regime volatility is elevated.
4. Use `twap`/`vwap` execution when target order size is large relative to bar volume, and attach explicit `stopLossPct`/`takeProfitPct` and a concrete `invalidationCondition` to directional trades.
5. Choose `horizonSeconds` matching the catalyst's true information half-life rather than arbitrary churn.
