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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-02-amber-straits --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-02-amber-straits --inspect-obs
```
