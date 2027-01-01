# Options & Volatility Surface Playbook

Compose `structureOptionsTrade.nl` and `auditGreeksAndTailConvexity.nl` alongside `riskMath` Black-Scholes Greeks for implied-vs-realized volatility spreads, earnings vol crush, defined-risk verticals, calendars, and tail hedges.

## First-Principles Volatility & Greeks Craft
1. **Price Implied vs Realized Volatility & Term Structure:** Compare front/back IV against realized volatility (`RV`), historical IV percentile, skew (25d put vs 25d call), and upcoming binary event dates (earnings/FOMC/CPI) that create kinks in term structure.
2. **Define Risk & Match Structure to Thesis (`structureOptionsTrade.nl`):**
   - Directional conviction with high IV -> defined-risk vertical debit/credit spreads (neutralizing excess vega/theta bleed).
   - Overpriced event/front IV -> defined-risk iron condor / iron butterfly / calendar spread (NEVER naked short gamma into unhedged binary gaps!).
   - Underpriced crash risk / cheap skew -> convex put spreads, ratios, or OTM tail hedges.
3. **Greeks, Pin Risk & Liquidity Hygiene (`auditGreeksAndTailConvexity.nl`):**
   - Check net delta, gamma, vega, and theta explicitly; guard against short-dated expiration gamma explosion and pin risk; reject wide option bid-ask spreads (>5–10% of premium) where execution friction kills edge.
