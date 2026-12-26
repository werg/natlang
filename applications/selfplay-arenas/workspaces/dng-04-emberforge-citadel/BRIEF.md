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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-04-emberforge-citadel --workspace .
```
