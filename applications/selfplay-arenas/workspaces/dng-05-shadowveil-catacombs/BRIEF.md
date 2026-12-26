# Shadowveil Catacombs (dng-05-shadowveil-catacombs)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Watcher Sovereign Nyx** (`overlord_shadow`) — *paranoid-spymaster*
- **Rivals**: Eclipse Knives (tactical_guild: stealth-saboteurs); Lantern Bearers (balanced: steady-delvers); Dusk Striders (delver_rush: bold-relic-hunters)
- **Objective**: Guilds: disable Overlord sensors, steal through shadows, and claim the Umbral Diadem. Overlord: maintain surveillance and punish exposed delvers.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Arcane watcher-eyes blanket the Shadowveil Catacombs. Rogues who blind the Overlord sensor network can slip past ambushes and backstab rival guilds in darkness.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-05-shadowveil-catacombs --workspace .
```
