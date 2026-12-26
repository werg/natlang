# Duel of the Chrono-Spires (arc-07-chrono-spire-eclipse)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Spire of Aurelia** (`aurelia_spire`) — *Precision leyline engineers routing cascading mana highways through mirrored spires.*
- **Rivals**: Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.)
- **Objective**: Outmaneuver your sole rival in a high-tempo arcane duel across leyline conduits, spell tiers, and counter-rituals.
- **Match Length**: 18 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
Two ancient rival academies lock horns across a tight double-ring of Astral Spires and Mirror Towers. Every dispel, leyline redirect, and Arcane Duel immediately tips the balance.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-07-chrono-spire-eclipse --workspace .
```
