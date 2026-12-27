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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-07-chrono-spire-eclipse --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-07-chrono-spire-eclipse --inspect-obs
```
