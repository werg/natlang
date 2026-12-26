# Shattered Biosphere Holdout (eco-12-holdout-shattered-biosphere)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Shattered Hive** (`rift_hive`) — *Hive Swarm*
- **Rivals**: Obsidian Pack (apex_predator: Apex Pack); Sanctuary Grazers (balanced: Symbiotic Grazer); Rift Ambushers (balanced: Venomous Ambushers); Tempest Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Generalize evolutionary adaptation, migration timing, symbiosis, and predation under extreme climate volatility.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
An unseen, asymmetric 24-habitat archipelago fractured by extreme climate whiplash—drought into deep frost, sudden bloom, and roaring wildfire. Only truly adaptive multi-agent doctrines prevail.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-12-holdout-shattered-biosphere --workspace .
```
