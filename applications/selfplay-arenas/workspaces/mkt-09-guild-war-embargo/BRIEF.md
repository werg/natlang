# War of the Five Guildhalls (mkt-09-guild-war-embargo)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Venetra Doge Guild** (`doge_house`) — *Monopolist*
- **Rivals**: Genova Arbitrageurs (arbitrage: Arbitrageur); Florent Silk Looms (monopolist: Silk Syndicate); Siena Charter Bank (balanced: Charter Banker); Corsica Smugglers (smuggler: Smuggler Baron)
- **Objective**: Combine trade-pact diplomacy, targeted guild embargoes, monopoly cornering, and agile rerouting to dominate the Five Guildhalls.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Five rival merchant republics wage economic warfare across eleven rich guild cities. Embargoes lock competitors out of luxury hubs while planted rumors whipsaw exchange floors.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-09-guild-war-embargo --workspace .
```
