# Blockade of the Amber Straits (mkt-02-amber-straits)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Amber Straits Guild** (`straits_guild`) — *Charter Banker*
- **Rivals**: Korsan Reef Runners (smuggler: Smuggler Baron); Myr Spice Consortium (monopolist: Monopolist); Pelagos Arbitrage House (arbitrage: Arbitrageur)
- **Objective**: Out-earn rival maritime houses by conquering tariff choke points, surviving strait storms, and exploiting island supply imbalances.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Nine maritime ports straddle two stormy straits guarded by rapacious Imperial Customhouses. Bribes open the main tollgates while smuggler cutters slip through reef channels.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-02-amber-straits --workspace .
```
