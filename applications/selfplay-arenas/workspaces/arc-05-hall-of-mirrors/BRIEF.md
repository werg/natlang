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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-05-hall-of-mirrors --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-05-hall-of-mirrors --inspect-obs
```
