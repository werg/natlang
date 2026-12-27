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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-03-sunken-reliquaries --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-03-sunken-reliquaries --inspect-obs
```
