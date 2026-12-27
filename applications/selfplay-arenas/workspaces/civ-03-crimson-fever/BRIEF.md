# Season of the Crimson Fever (civ-03-crimson-fever)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **High Cloister** (`high_cloister`) — *Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.*
- **Rivals**: Reform Assembly (technocrat: Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.); Merchant Senate (balanced: Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.)
- **Objective**: Contain the crimson epidemic while expanding Council influence, building sanitary works, and securing coalition majorities.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
A fever brig slipped past quarantine at Rivergate, seeding contagion across the docks and tenements. Quarantine charters hurt commerce, yet inaction invites mass panic and collapse.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-03-crimson-fever --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-03-crimson-fever --inspect-obs
```
