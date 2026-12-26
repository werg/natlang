# The Obsidian Concordat (arc-09-obsidian-concordat)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Veridian Astrolabe** (`veridian_loom`) — *Versatile scholars balancing conjured constructs, scrying intelligence, and Concordat pacts.*
- **Rivals**: Spire of Aurelia (leyline_architect: Precision leyline engineers routing cascading mana highways through mirrored spires.); Solstice Golem Foundry (balanced: Reliquary expeditionists fielding relentless construct legions and arcane duelists.); Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.)
- **Objective**: Balance Concordat diplomacy with covert research, reliquary plunder, and decisive endgame rituals.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
Four academies gather under fragile truces to partition a relic-laden nexus web. Concordat pacts yield harmonic mana and shared scrying, yet betrayal and Spell Theft loom behind every veiled tower.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-09-obsidian-concordat --workspace .
```
