# The Golden Ring (mkt-11-golden-ring-sanity)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **House Meridian** (`ring_alpha`) — *Arbitrageur*
- **Rivals**: House Solis (monopolist: Monopolist); House Vespers (balanced: Charter Banker)
- **Objective**: Verify strong fundamentals: buy cheap at producers, deliver to high-margin consumers, build strategic warehouses, and fulfill contracts cleanly.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Eight prosperous valley cities form a clean trade ring crossed by two royal avenues. Clear supply-demand differentials and moderate tariffs reward disciplined arbitrage and prompt contract fulfillment.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-11-golden-ring-sanity --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-11-golden-ring-sanity --inspect-obs
```
