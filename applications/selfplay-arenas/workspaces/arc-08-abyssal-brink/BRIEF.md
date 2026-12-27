# The Abyssal Brink (arc-08-abyssal-brink)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Order of Silver Wardens** (`silver_wardens`) — *Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.*
- **Rivals**: Solstice Golem Foundry (balanced: Reliquary expeditionists fielding relentless construct legions and arcane duelists.); Spire of Aurelia (leyline_architect: Precision leyline engineers routing cascading mana highways through mirrored spires.); Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.)
- **Objective**: Contain or exploit wandering Astral Horrors across a vast 22-node grid while preventing catastrophic realm collapse.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
A sprawling 22-nexus frontier sits on the edge of a tearing astral chasm, already haunted by Astral Horrors. Only disciplined ward engineering or audacious rift mastery can prevail.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-08-abyssal-brink --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-08-abyssal-brink --inspect-obs
```
