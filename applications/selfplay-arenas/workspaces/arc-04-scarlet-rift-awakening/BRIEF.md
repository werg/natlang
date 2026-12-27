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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-04-scarlet-rift-awakening --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-04-scarlet-rift-awakening --inspect-obs
```
