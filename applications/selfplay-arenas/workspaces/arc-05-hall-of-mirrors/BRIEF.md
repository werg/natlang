# The Hall of Mirrors (arc-05-hall-of-mirrors)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Veridian Astrolabe** (`veridian_loom`) — *Versatile scholars balancing conjured constructs, scrying intelligence, and Concordat pacts.*
- **Rivals**: Order of Silver Wardens (conclave_warden: Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.); Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.); Spire of Aurelia (leyline_architect: Precision leyline engineers routing cascading mana highways through mirrored spires.)
- **Objective**: Master scrying intelligence to uncover hidden rival research and forbidden rituals while protecting your own sanctums from counter-dispel.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
Every academy hides behind heavy Sanctum Veils in a labyrinth of Mirror Towers. Secret rituals tick silently toward culmination behind fog-of-war until pierced by relentless Divination.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-05-hall-of-mirrors --workspace .
```
