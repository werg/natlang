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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-10-frozen-passes --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-10-frozen-passes --inspect-obs
```
