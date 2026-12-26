# The Smugglers' Coast (mkt-07-smugglers-coast)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Cliff Cove Barons** (`cliff_barons`) — *Smuggler Baron*
- **Rivals**: Kingport Charter (balanced: Charter Banker); Salt Marsh Arbitrage (arbitrage: Arbitrageur); Duke Bay Syndicate (monopolist: Monopolist)
- **Objective**: Outmaneuver punitive tariffs through bribery, covert smuggling runs, and strategic escort protection.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Crown ports impose crushing 20% customs levies along the coastal highway, while unpatrolled cliff trails connect hidden smuggler coves teeming with contraband spice and relics.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-07-smugglers-coast --workspace .
```
