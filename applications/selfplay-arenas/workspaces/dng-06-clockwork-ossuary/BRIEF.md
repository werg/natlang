# Clockwork Ossuary of Chronos (dng-06-clockwork-ossuary)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Grand Machinist Chronos** (`overlord_clock`) — *precision-architect*
- **Rivals**: Cogwright Delvers (tactical_guild: trap-specialists); Pendulum Watch (balanced: balanced-tacticians)
- **Objective**: Guilds: pick clockwork locks, disarm trap chains, and outpace Chronos reinforcements. Overlord: dynamically engineer chokepoints with gates and traps.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Automaton Archon Chronos commands a mechanical labyrinth of interlocking gates and arcane tripwires. Few monsters start on guard, but the Overlord begins flush with mana to sculpt lethal corridors.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-06-clockwork-ossuary --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-06-clockwork-ossuary --inspect-obs
```
