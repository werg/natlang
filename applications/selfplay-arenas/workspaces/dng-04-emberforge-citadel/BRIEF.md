# Emberforge Titan Citadel (dng-04-emberforge-citadel)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Forge Tyrant Ignis** (`overlord_ember`) — *brutal-artificer*
- **Rivals**: Anvilbreakers (tactical_guild: heavy-vanguard); Sparkrunners (delver_rush: swift-looters)
- **Objective**: Guilds: coordinate or race through scorching halls to topple Ignis and claim the Forge Core. Overlord: crush divided guilds with fire traps and golems.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Magma Colossus Ignis presides over an ancient dwarven foundry overflowing with gilded ingots. Ignis is too durable for careless solo charges—guilds must weigh cooperation against betrayal.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-04-emberforge-citadel --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-04-emberforge-citadel --inspect-obs
```
