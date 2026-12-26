# The Crimson Steppe (hex-05-crimson-steppe)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Sunrider Khanate** (`sunrider`) — *Swift steppe conquerors thriving on momentum and shock.*
- **Rivals**: Steppe Caravaners (diplomatic: Shrewd pact-brokers trading security for border expansion.); Dustwall Garrison (fortress: Disciplined frontier engineers anchoring the steppe with redoubts.); Ochre Banner (balanced: Pragmatic horse-lords balancing depots and rapid thrusts.)
- **Objective**: Conquer open steppe territories, crush rival armies in the field, and protect your own caravan lines.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Vast windswept grasslands offer few walls and fragile supply lines, rewarding decisive maneuvers and rapid encirclement.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-05-crimson-steppe --workspace .
```
