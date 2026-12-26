# The University Charter Crisis (civ-08-university-charter)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Reform Assembly** (`reform_assembly`) — *Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.*
- **Rivals**: High Cloister (balanced: Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.); Merchant Senate (balanced: Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.)
- **Objective**: Lead civic reform or preserve institutional hegemony via audits, coalitions, and crisis stewardship.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Broadsheets from University Hill demand open ledger audits and expanded ward suffrage. While scholars rally crowds, marshals mobilize along the bridges and marsh fever creeps uphill.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-08-university-charter --workspace .
```
