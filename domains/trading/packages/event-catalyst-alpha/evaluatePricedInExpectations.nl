---
description: Assess how much of a news catalyst or earnings/macro release is already priced into pre-event positioning and implied moves versus genuine unpriced fundamental surprise.
args:
  catalystSummary: string
  preEventPriceAndVolContext: string
  postHeadlinePriceReaction: string
returns: "{ surpriseDirection: 'positive' | 'negative' | 'inline' | 'mixed'; pricedInFraction: 'mostly_unpriced' | 'partially_priced' | 'fully_priced_or_overreacted'; preferredHorizonStyle: 'drift_follow' | 'fade_overreaction' | 'pass'; rationale: string }"
readout: json
---
Analyze `catalystSummary`, `preEventPriceAndVolContext`, and `postHeadlinePriceReaction`:

1. Compare actual fundamental/guidance surprise against prior positioning, pre-event run-up, and implied move.
2. Distinguish durable fundamental re-rating (`drift_follow`) from crowded "buy-the-rumor / sell-the-news" exhaustion (`fade_overreaction`) or noisy inline releases (`pass`).
