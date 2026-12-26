# The Citadel Quorum (civ-11-citadel-quorum)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Merchant Senate** (`merchant_senate`) — *Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.*
- **Rivals**: Artisan Guilds (populist: Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.)
- **Objective**: Keep stability above collapse, secure Council Quorum seats, complete key Public Works, and outscore rivals.
- **Match Length**: 16 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
A crisp ten-ward civic proving ground: three factions vie for the Citadel Quorum while a winter grain shortage and guild agitation test crisis response, coalition discipline, and worker delegation.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-11-citadel-quorum --workspace .
```
