# Vaults of the Sunken Reliquaries (arc-03-sunken-reliquaries)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Solstice Golem Foundry** (`solstice_foundry`) — *Reliquary expeditionists fielding relentless construct legions and arcane duelists.*
- **Rivals**: Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.); Spire of Aurelia (leyline_architect: Precision leyline engineers routing cascading mana highways through mirrored spires.)
- **Objective**: Plunder Sunken Reliquaries, win Arcane Duels with conjured constructs, steal rival spells, and defend your own sanctum wards.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
Receding astral tides have exposed five Sunken Reliquaries packed with First-Age grimoires. Construct legions and rival archmages clash in Arcane Duels and Spell Theft raids across the drowned vaults.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-03-sunken-reliquaries --workspace .
```
