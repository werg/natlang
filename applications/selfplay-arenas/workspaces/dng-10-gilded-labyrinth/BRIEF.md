# The Gilded Labyrinth of Aurelius (dng-10-gilded-labyrinth)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Wyrm Architect Aurelius** (`overlord_gilded`) — *deceptive-hoardmaster*
- **Rivals**: Crownbreakers (tactical_guild: cautious-tacticians); Golden Coin Syndicate (delver_rush: greedy-speedrunners); Scalebane Order (balanced: balanced-dragonslayers)
- **Objective**: Guilds: unmask decoy hoards, survive Aurelius dragonfire, and extract the Sovereign Crown. Overlord: bait greedy guilds into mimic traps and incinerate survivors.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Dragon Tyrant Aurelius fills an 18-chamber labyrinth with glittering decoy treasure hoards rigged with mimics and fire runes. Greed kills careless guilds while perceptive Rogues strike gold.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-10-gilded-labyrinth --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-10-gilded-labyrinth --inspect-obs
```
