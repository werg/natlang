---
description: Decide whether a statistical spread divergence between two assets represents a clean mean-reversion trade or a fundamental structural break to avoid.
args:
  pairMetricsSummary: string
  newsFirehoseCheck: string
  borrowAndCostSummary: string
returns: "{ action: 'enter_reversion' | 'follow_breakout' | 'hold'; longSymbol?: string; shortSymbol?: string; hedgeRatio: number; horizonSeconds: number; rationale: string }"
readout: json
---
Assess the pairs divergence in `pairMetricsSummary` against `newsFirehoseCheck` and `borrowAndCostSummary`.

1. If `newsFirehoseCheck` reveals an idiosyncratic 8-K, earnings revision, or M&A catalyst on one leg, do NOT blindly fade it (`hold` or `follow_breakout`).
2. When no structural break exists, `|zscore| >= 1.8`, half-life is bounded, and expected reversion exceeds round-trip spread + borrow drag, emit `enter_reversion` with exact `longSymbol`, `shortSymbol`, and `hedgeRatio`.
3. Otherwise return `action: "hold"`.
