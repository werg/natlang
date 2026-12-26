# Market, Colony & Ecological Economy Playbook

Use this playbook for `guild-markets`, `colony-frontier`, and `ecological-dominion` arenas where compounding production, price arbitrage, resource/power equilibrium, and crisis resilience decide the winner.

## 1. Track Price History & Flow Rates in `ctx.state`
- Record rolling moving averages of market prices, per-tick net production/upkeep, power/oxygen/water margins, and biome regeneration rates in `ctx.state`.
- Never buy blindly at local peaks or liquidate during panic dips; compare current price against rolling baseline before sizing trades.

## 2. Hard Safety Buffers & Crisis Prevention
- Enforce strict deterministic floors in `doctrine.ts` before discretionary spending: maintain positive net power/life-support margin, emergency reserve currency/food/water to survive shocks, and ecological regeneration headroom so harvesting never collapses biome yields.
- Respect storage caps and spoilage/carry costs—dump excess depreciating inventory or convert it into permanent production/scoring assets before waste accrues.

## 3. Compounding Early, Converting Late
- **Early phase (`tick < maxTicks * 0.45`)**: Prioritize high-ROI generators, trade-route bottlenecks, and monopoly/processing upgrades whose payback period finishes well before `maxTicks`.
- **Mid phase (`0.45..0.78`)**: Exploit spread arbitrage across hubs, starve rival input markets when profitable, and expand logistics/habitat capacity while keeping crisis buffers intact.
- **Endgame (`tick >= maxTicks * 0.78`)**: Stop building slow-payback infrastructure; liquidate excess raw inventory and convert capital directly into the exact victory metric (treasury, colony score, or ecological dominance).

## 4. Delegating Economic Regime Choices to Weak Workers
- Keep exact cost, ROI, and affordability math crisp in `doctrine.ts`. Delegate regime/commodity choices via `ctx.delegate(role, ...)` using options such as `["expand_production", "arbitrage_spread", "buffer_crisis", "liquidate_score"]` paired with concise `<360`-char directives.
