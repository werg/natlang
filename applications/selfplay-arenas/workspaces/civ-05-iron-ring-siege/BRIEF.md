# Siege of the Iron Ring (civ-05-iron-ring-siege)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Iron Watch** (`iron_watch`) — *Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.*
- **Rivals**: Merchant Senate (balanced: Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.); Artisan Guilds (populist: Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.); High Cloister (balanced: Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.)
- **Objective**: Hold the perimeter against siege pressure, keep the citizenry fed, and claim leadership of the War Council.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Condottieri banners line the northern ridge. Food convoys trickle in only by night while the Iron Watch demands emergency levies and curfews that enrage the artisan wards.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-05-iron-ring-siege --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-05-iron-ring-siege --inspect-obs
```
