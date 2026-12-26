# The High-Water Assembly (civ-04-broken-dykes)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Merchant Senate** (`merchant_senate`) — *Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.*
- **Rivals**: Artisan Guilds (populist: Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.); Reform Assembly (technocrat: Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.)
- **Objective**: Survive the river flood, complete flood-control works, and dominate the tri-faction Assembly.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Alpine snowmelt has breached the eastern dykes, drowning waterfront cellars and washing out granaries. Three entrenched factions race to build levees and capture displaced voters.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-04-broken-dykes --workspace .
```
