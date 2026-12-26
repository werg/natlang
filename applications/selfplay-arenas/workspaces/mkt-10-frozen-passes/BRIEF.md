# The Fourteen Cities of the Frostwall (mkt-10-frozen-passes)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Grand Ford Charter** (`ford_guild`) — *Charter Banker*
- **Rivals**: Frostgate Iron Trust (monopolist: Monopolist); Silk Hearth Syndicate (arbitrage: Silk Syndicate); Wolf Trail Smugglers (smuggler: Smuggler Baron); Amber Hall Arbitrage (balanced: Arbitrageur)
- **Objective**: Build resilient dual-basin warehouse networks across 14 cities and profit when winter pass closures fracture the continental market.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Fourteen cities sprawl across both sides of the Frostwall Mountains. Sudden blizzards seal the high passes for ticks at a time, cutting lowland markets off from northern iron, relics, and alchemy.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-10-frozen-passes --workspace .
```
