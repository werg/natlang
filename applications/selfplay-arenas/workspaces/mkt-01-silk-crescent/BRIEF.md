# The Silk Crescent (mkt-01-silk-crescent)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **House Aurelia** (`house_aurelia`) — *Arbitrageur*
- **Rivals**: Crimson Silk Syndicate (monopolist: Silk Syndicate); Black Ledger Cartel (smuggler: Smuggler Baron); Valoria Charter Bank (balanced: Charter Banker)
- **Objective**: Maximize composite Merchant House score across net worth, commodity monopolies, and fulfilled imperial delivery contracts over 30 ticks.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Ten caravan cities arch from the eastern spice oases to the western glass metropolises. Steppe bandits stalk the northern highway while royal customhouses tax the southern river road.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-01-silk-crescent --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-01-silk-crescent --inspect-obs
```
