# The Red Foundry Lockout (civ-02-red-foundry-strike)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Artisan Guilds** (`artisan_guilds`) — *Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.*
- **Rivals**: Merchant Senate (technocrat: Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.); High Cloister (balanced: Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.)
- **Objective**: Outmaneuver rival blocs through strikes, concessions, public projects, and coalition votes without letting the city fall.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Copper-smelting syndicates have barred the Foundry gates after merchant creditors slashed piece-rates. With tax receipts plunging and street marches growing, the Council faces a paralyzed metropolis.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-02-red-foundry-strike --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-02-red-foundry-strike --inspect-obs
```
