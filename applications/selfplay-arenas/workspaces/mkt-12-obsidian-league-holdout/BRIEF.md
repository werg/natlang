# The Obsidian League (mkt-12-obsidian-league-holdout)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Obsidian Charter Bank** (`obsidian_bank`) — *Charter Banker*
- **Rivals**: Velvet Silk Syndicate (monopolist: Silk Syndicate); Ash Cove Smugglers (smuggler: Smuggler Baron); Jade Basin Arbitrage (arbitrage: Arbitrageur); Basalt Foundry Cartel (arbitrage: Monopolist)
- **Objective**: Prove full-spectrum economic mastery on an unseen 12-city federation combining arbitrage, monopoly control, futures contracts, embargo warfare, and smuggling risk.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Twelve cities across twin obsidian basins link high-tariff Imperial exchange halls with rebel smuggler ports, volatile alchemy crucibles, and storm-lashed relic straits. All five great merchant archetypes clash for supremacy.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-12-obsidian-league-holdout --workspace .
```
