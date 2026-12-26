# Eclipse of the Grand Republic (civ-12-grand-republic-eclipse)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Merchant Senate** (`merchant_senate`) — *Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.*
- **Rivals**: Artisan Guilds (populist: Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.); Reform Assembly (technocrat: Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.); High Cloister (balanced: Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.)
- **Objective**: Steer the Grand Republic through multi-crisis peril and triumph in Assembly seats, coalitions, works, and agenda.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
The ultimate test of statecraft: sixteen wards, five rival factions, an outer siege, creeping harbor fever, and bitter guild unrest converge as the Grand Republic teeters near civic collapse.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-12-grand-republic-eclipse --workspace .
```
