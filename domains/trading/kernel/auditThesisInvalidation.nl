---
description: Audit open portfolio positions against fresh market data and news to decide whether to hold, trim, hedge, or exit cleanly when original thesis assumptions break.
args:
  openPositionsWithOriginalThesis: string
  latestMarketAndNewsState: string
returns: "{ actions: { symbol: string; decision: 'hold' | 'trim' | 'hedge' | 'exit'; thesisIntact: boolean; reason: string }[]; portfolioRiskSummary: string }"
readout: json
---
Audit every position in `openPositionsWithOriginalThesis` against `latestMarketAndNewsState`:

1. Separate **normal volatility noise** from genuine **thesis invalidation** (broken catalyst, guidance cut, cointegration break, regime transition, or stop-loss breach).
2. Avoid both premature panic-exits on healthy winners and sunk-cost holding of invalidated losers; recommend `'exit'` immediately when thesis is broken, `'trim'` when skew/reward-to-risk has compressed, or `'hedge'` when macro/sector beta risk dominates idiosyncratic alpha.
