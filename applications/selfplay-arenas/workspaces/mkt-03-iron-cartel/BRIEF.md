# The Iron Foundry Cartel (mkt-03-iron-cartel)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Anvil Iron Trust** (`iron_trust`) — *Monopolist*
- **Rivals**: Crownspire Factors (balanced: Charter Banker); Rivergate Arbitrage (arbitrage: Arbitrageur); Blackshaft Smugglers (smuggler: Smuggler Baron)
- **Objective**: Dominate commodity monopolies (1.6x weight) while scaling warehouse capacity across producer citadels.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Two colossal alpine foundries feed an entire valley of shipyards, alchemists, and royal arsenals. Whoever locks down iron, alchemy, and timber dictates the valley price.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-03-iron-cartel --workspace .
```
