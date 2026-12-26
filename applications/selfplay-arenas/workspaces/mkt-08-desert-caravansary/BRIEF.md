# Great Salt & Relic Caravansary (mkt-08-desert-caravansary)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Qasr Oasis Bank** (`qasr_guild`) — *Charter Banker*
- **Rivals**: Dunespire Relic Barons (smuggler: Smuggler Baron); Mirage Silk Syndicate (monopolist: Silk Syndicate); Palm Gate Factors (arbitrage: Arbitrageur); Salt Flat Trust (balanced: Monopolist)
- **Objective**: Conquer long-haul desert logistics, protect high-value relic & alchemy shipments with escorts, and dominate oasis hubs.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Thirteen desert oases and ruin-settlements span a brutal expanse of 3-tick dune tracks patrolled by nomad raiders. Multi-hop logistics, armed escorts, and oasis depots separate fortunes from sand-bleached bones.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-08-desert-caravansary --workspace .
```
