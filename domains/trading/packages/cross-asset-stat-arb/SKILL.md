# Cross-Asset Statistical Arbitrage & Mean-Reversion Playbook

Compose `evaluatePairsSpread.nl` and `diagnoseCointegrationBreak.nl` for market-neutral pairs, sector-neutral factor baskets, and cross-asset dispersion trades.

## First-Principles Stat-Arb Craft
1. **Verify Structural Economic Linkage Before Trusting Correlation:** Only pair instruments sharing a durable economic driver (same industry/sub-sector, ETF vs constituents, dual-class/ADR/parent-sub, related commodities/rates). Spurious statistical correlation breaks violently under stress.
2. **Stationarity, Half-Life & Entry/Exit Discipline:**
   - Measure spread mean-reversion half-life and rolling hedge ratio (`beta`) stability. Ideal mean-reversion entries occur at `|z| >= 2.0` ONLY when rolling half-life is well within the holding horizon and no idiosyncratic corporate event (M&A, earnings surprise, bankruptcy/litigation, index rebalance) explains the divergence!
   - Scale out near `z -> 0` and enforce hard stop-out (`|z| >= 3.5–4.0` or structural break) so a broken pair never turns into an uncapped trend loss.
3. **Neutrality & Borrow Costs:** Keep dollar/beta exposure balanced across legs, account for short borrow/funding fees and double-leg spread costs, and abort immediately if `diagnoseCointegrationBreak.nl` flags a fundamental regime shift.
