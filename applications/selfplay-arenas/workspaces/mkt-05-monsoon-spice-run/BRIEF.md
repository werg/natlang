# The Monsoon Spice Run (mkt-05-monsoon-spice-run)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **East Monsoon Company** (`monsoon_co`) — *Arbitrageur*
- **Rivals**: Clove Spice Cartel (monopolist: Monopolist); Mist Cove Barons (smuggler: Smuggler Baron); Lotus Charter House (balanced: Charter Banker)
- **Objective**: Time caravan dispatches around severe monsoon blockades and stage warehouse reserves to capture storm-spike spreads.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Twelve monsoon ports and river towns pulse with seasonal spice harvests. When cyclones slam the eastern straits, stockpiled inland warehouses command astronomical premiums.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-05-monsoon-spice-run --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-05-monsoon-spice-run --inspect-obs
```
