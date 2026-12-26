# Frostfang Permafrost Basin (eco-03-frostfang-tundra)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Whitefang Pack** (`frost_pack`) — *Apex Pack*
- **Rivals**: Mammoth Grazers (balanced: Symbiotic Grazer); Boreal Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Survive relentless frost waves by securing volcanic vents and evolving armor and hibernation habits.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Biting permafrost sweeps a stark tundra expanse punctuated by glowing volcanic vents and frost-sheltered caverns. Only species that evolve thick armor, burrow against blizzards, or seize thermal vents endure.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-03-frostfang-tundra --workspace .
```
