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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-06-clockwork-ossuary --workspace .
```
