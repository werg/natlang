# The Silk Crescent (mkt-01-silk-crescent)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **House Aurelia** (`house_aurelia`) — *Arbitrageur*
- **Rivals**: Crimson Silk Syndicate (monopolist: Silk Syndicate); Black Ledger Cartel (smuggler: Smuggler Baron); Valoria Charter Bank (balanced: Charter Banker)
- **Objective**: Maximize composite Merchant House score across net worth, commodity monopolies, and fulfilled imperial delivery contracts over 30 ticks.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Ten caravan cities arch from the eastern spice oases to the western glass metropolises. Steppe bandits stalk the northern highway while royal customhouses tax the southern river road.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-01-silk-crescent --workspace .
```
