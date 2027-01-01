---
description: Perform a strictly point-in-time causal source attribution for an ex-post best trade of the day (training split only) to construct a leak-free forward reasoning chain for JOLT+ OPSD, or classify the move as an unforeseeable shock requiring HOLD abstention.
args:
  oracleTradeSummary: string
  verifiedPreEntrySources: string
  preEntryMarketSnapshot: string
  postEntryShockDiagnostic: string
returns: "{ verdict: 'positive_trade_opsd' | 'abstention_hold_opsd'; citedSourceIds: string[]; forwardCausalThesis: string; proposedActions: { symbol: string; side: 'buy' | 'sell'; pairShortSymbol?: string; notionalPct: number }[]; antiLeakageSelfCheckPassed: boolean }"
readout: json
---
Using `oracleTradeSummary`, `verifiedPreEntrySources`, `preEntryMarketSnapshot`, and `postEntryShockDiagnostic`, decide whether the trade was genuinely derivable before entry and synthesize a strictly forward-looking reasoning chain.

1. Inspect `verifiedPreEntrySources` and `preEntryMarketSnapshot` (all strictly stamped at or before entry time) alongside `postEntryShockDiagnostic`.
2. If the move was driven primarily by an unannounced post-entry shock or has no credible pre-entry catalyst, spillover, macro driver, or microstructure dislocation, return `verdict: 'abstention_hold_opsd'` with empty `proposedActions` and explain why abstaining (`HOLD`) was the disciplined ex-ante decision.
3. If credible pre-entry sources genuinely point to the trade, return `verdict: 'positive_trade_opsd'`, cite only exact IDs from `verifiedPreEntrySources` in `citedSourceIds`, and write `forwardCausalThesis` strictly in the pre-entry present tense.
4. Never mention future prices, realized returns, ex-post outcomes, or hindsight in `forwardCausalThesis`; set `antiLeakageSelfCheckPassed` to `true` only after verifying zero future leakage.
