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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-09-obsidian-concordat --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-09-obsidian-concordat --inspect-obs
```
