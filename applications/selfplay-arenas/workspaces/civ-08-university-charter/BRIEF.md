# The University Charter Crisis (civ-08-university-charter)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Reform Assembly** (`reform_assembly`) — *Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.*
- **Rivals**: High Cloister (balanced: Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.); Merchant Senate (balanced: Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.)
- **Objective**: Lead civic reform or preserve institutional hegemony via audits, coalitions, and crisis stewardship.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Broadsheets from University Hill demand open ledger audits and expanded ward suffrage. While scholars rally crowds, marshals mobilize along the bridges and marsh fever creeps uphill.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-08-university-charter --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-08-university-charter --inspect-obs
```
