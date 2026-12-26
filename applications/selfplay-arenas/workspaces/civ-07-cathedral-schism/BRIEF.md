# The Cathedral Schism & Tax Revolt (civ-07-cathedral-schism)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **High Cloister** (`high_cloister`) — *Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.*
- **Rivals**: Reform Assembly (technocrat: Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.); Merchant Senate (balanced: Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.); Artisan Guilds (populist: Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.)
- **Objective**: Balance fiscal solvency, ward loyalty, and sanctuary legitimacy through contested Council votes.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Disputes over sanctuary tax immunities have split the upper and lower city. Empty coffers tempt factions into harsh levies just as fever and workshop walkouts threaten the commons.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-07-cathedral-schism --workspace .
```
