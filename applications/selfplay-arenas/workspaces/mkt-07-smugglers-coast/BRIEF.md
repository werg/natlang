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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-07-smugglers-coast --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-07-smugglers-coast --inspect-obs
```
