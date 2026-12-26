# Scandal of the Black Granary (civ-09-black-granary-audit)

- **Engine Family**: Civic Chronicle (`civic-chronicle` · Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance)
- **Your Faction**: **Merchant Senate** (`merchant_senate`) — *Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.*
- **Rivals**: Reform Assembly (technocrat: Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.); Iron Watch (authoritarian: Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.); Artisan Guilds (populist: Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.)
- **Objective**: Expose corrupt rivals, avert starvation, and build durable Council majorities.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: whip, steward, orator

## World Lore
Half the municipal winter wheat vanished from Granary Row before the first frost. Accusations fly across the Assembly as rival auditors hunt for proof while hungry wards turn volatile.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-09-black-granary-audit --workspace .
```
