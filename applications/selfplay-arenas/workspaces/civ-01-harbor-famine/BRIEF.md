# The Silted Harbor & Winter Famine (civ-01-harbor-famine)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Merchant Senate** (`merchant_senate`) — *Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.*
- **Rivals**: Artisan Guilds (populist: Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.); Reform Assembly (technocrat: Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.)
- **Objective**: Prevent civic collapse while winning Council Seats, Coalition Votes, Public Works prestige, and your hidden agenda.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Late autumn gales have silted the outer bar and wrecked two grain convoys. Warehouses along Granary Row run thin as four factions maneuver for Council seats before bread riots engulf the city.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-01-harbor-famine --workspace .
```
