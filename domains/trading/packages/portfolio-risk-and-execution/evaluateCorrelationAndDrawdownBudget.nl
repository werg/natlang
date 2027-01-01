---
description: Evaluate cross-position factor/sector correlation, hidden macro beta clustering, and remaining drawdown budget before approving incremental portfolio risk.
args:
  currentPortfolioHoldings: string
  proposedAdditions: string
  drawdownAndVolState: string
returns: "{ withinRiskBudget: boolean; concentratedFactors: string[]; recommendedScaleFactor: number; hedgingOrTrimSuggestions: string[] }"
readout: json
---
Audit `proposedAdditions` alongside `currentPortfolioHoldings` and `drawdownAndVolState`:

1. Identify hidden factor/sector/beta clustering (`concentratedFactors`) where nominally distinct tickers share the same macro or volatility driver.
2. Scale down `recommendedScaleFactor` (in `[0, 1]`) during elevated drawdown or volatility spikes, and propose concrete `hedgingOrTrimSuggestions` to keep total portfolio risk balanced.
