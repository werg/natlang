---
description: Score whether a news or filing catalyst offers positive post-cost alpha on the primary symbol or lagging sector peers and choose entry style and horizon.
args:
  catalystSummary: string
  tickerFeatures: string
  activeRegime: string
returns: "{ shouldTrade: boolean; primaryAction: 'long' | 'short' | 'fade' | 'hold'; peerHedgeSymbol?: string; recommendedHorizonSeconds: number; conviction: number; rationale: string }"
readout: json
---
Evaluate `catalystSummary` against `tickerFeatures` and `activeRegime`.

1. Reject unconfirmed rumors (`shouldTrade: false`, `primaryAction: "hold"`) unless fading an obvious overreaction with strict defined risk.
2. Check if the primary ticker has already gapped beyond expected fundamental impact; if so, evaluate lagging sector peers or abstain.
3. Recommend a `peerHedgeSymbol` to neutralize market/sector beta during `macro_rate_shock` or `bear_drawdown` regimes.
4. Set `recommendedHorizonSeconds` and `conviction` in `[0, 1]`.
