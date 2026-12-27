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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-03-iron-cartel --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-03-iron-cartel --inspect-obs
```
