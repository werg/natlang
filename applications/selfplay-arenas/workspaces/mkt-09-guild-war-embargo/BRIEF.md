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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-09-guild-war-embargo --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-09-guild-war-embargo --inspect-obs
```
