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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-02-red-foundry-strike --workspace .
```
