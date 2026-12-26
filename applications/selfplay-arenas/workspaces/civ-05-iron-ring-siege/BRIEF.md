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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-05-iron-ring-siege --workspace .
```
