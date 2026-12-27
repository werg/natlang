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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-08-desert-caravansary --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-08-desert-caravansary --inspect-obs
```
