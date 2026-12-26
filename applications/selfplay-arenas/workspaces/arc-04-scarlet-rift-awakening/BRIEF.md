# The Scarlet Rift Awakening (arc-04-scarlet-rift-awakening)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Order of Silver Wardens** (`silver_wardens`) — *Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.*
- **Rivals**: Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.); Veridian Astrolabe (balanced: Versatile scholars balancing conjured constructs, scrying intelligence, and Concordat pacts.)
- **Objective**: Navigate imminent Rift Storms: either suppress global paradox and banish Astral Horrors, or weaponize forbidden Riftcraft before the sky tears open.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
Three bleeding Cursed Rifts already saturate the sky with crimson paradox. Heretics race to channel forbidden apotheosis before Conclave Wardens sanctify the fractures and censure the culprits.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-04-scarlet-rift-awakening --workspace .
```
