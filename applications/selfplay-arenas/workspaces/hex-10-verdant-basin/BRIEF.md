# The Verdant Basin (hex-10-verdant-basin)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Emerald Accord** (`emerald`) — *Coalition builders securing fertile borders via pacts.*
- **Rivals**: Thornwall Keep (fortress: Resolute rim-fortress defenders waiting to strike weakened foes.); Wildhunt Host (aggressive: Furious vanguard warriors sweeping the central groves.); Rivercrown (balanced: Measured basin strategists balancing food, relics, and force.); Dawnspire (balanced: Ambitious southern marshals expanding steadily toward the shrines.)
- **Objective**: Claim the Heart Temple and outer shrines while navigating five-way diplomacy and flash floods.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Five realms pour down from mountain rims into a fertile bowl dotted with ancient shrines and flood-prone brooks.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-10-verdant-basin --workspace .
```
