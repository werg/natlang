# The Obsidian Passes (hex-03-obsidian-passes)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Basalt Citadels** (`basalt`) — *Unshakeable stone wardens who fortify every pass.*
- **Rivals**: Frostfang Clans (aggressive: Fierce highlanders launching sudden ridge assaults.); Amber Conclave (balanced: Calculating alchemist-generals balancing iron output and timing.)
- **Objective**: Claim the obsidian fortresses and caldera vaults while starving opposing mountain garrisons.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Three alpine powers lock horns over iron-rich volcanic passes and ancient caldera vaults where attrition kills careless armies.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-03-obsidian-passes --workspace .
```
