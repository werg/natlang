# The Golden Ring (mkt-11-golden-ring-sanity)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **House Meridian** (`ring_alpha`) — *Arbitrageur*
- **Rivals**: House Solis (monopolist: Monopolist); House Vespers (balanced: Charter Banker)
- **Objective**: Verify strong fundamentals: buy cheap at producers, deliver to high-margin consumers, build strategic warehouses, and fulfill contracts cleanly.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Eight prosperous valley cities form a clean trade ring crossed by two royal avenues. Clear supply-demand differentials and moderate tariffs reward disciplined arbitrage and prompt contract fulfillment.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-11-golden-ring-sanity --workspace .
```
