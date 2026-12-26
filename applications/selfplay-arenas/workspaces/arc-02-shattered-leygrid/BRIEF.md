# The Shattered Leygrid (arc-02-shattered-leygrid)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Spire of Aurelia** (`aurelia_spire`) — *Precision leyline engineers routing cascading mana highways through mirrored spires.*
- **Rivals**: Veridian Astrolabe (balanced: Versatile scholars balancing conjured constructs, scrying intelligence, and Concordat pacts.); Order of Silver Wardens (conclave_warden: Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.); Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.)
- **Objective**: Re-engineer the shattered leyline conduits to maximize downstream flow without suffering Mana Burn, while out-researching three rival academies.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
An age-old prism fault fractured the realm into four surging conduit bridges anchored by Mirror Towers. Redirecting a single upstream well can starve a rival sanctum or trigger lethal Mana Burn.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-02-shattered-leygrid --workspace .
```
