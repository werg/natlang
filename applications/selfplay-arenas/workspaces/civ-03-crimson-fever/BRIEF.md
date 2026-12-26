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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-03-crimson-fever --workspace .
```
