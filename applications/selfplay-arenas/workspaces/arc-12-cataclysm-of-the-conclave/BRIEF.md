# Cataclysm of the Grand Conclave (arc-12-cataclysm-of-the-conclave)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Spire of Aurelia** (`aurelia_spire`) — *Precision leyline engineers routing cascading mana highways through mirrored spires.*
- **Rivals**: Order of Silver Wardens (conclave_warden: Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.); Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.); Veridian Astrolabe (balanced: Versatile scholars balancing conjured constructs, scrying intelligence, and Concordat pacts.)
- **Objective**: Prevail in the Grand Convergence by uniting leyline engineering, deep 3-tier spell mastery, fog-of-war scrying, ritual timing, and Conclave statecraft.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
The ultimate 22-nexus arcane convergence: triple Cursed Rifts, four Sunken Reliquaries, surging Mirror Towers, wandering Astral Horrors, and four rival academies racing against a looming Paradox Cataclysm.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-12-cataclysm-of-the-conclave --workspace .
```
