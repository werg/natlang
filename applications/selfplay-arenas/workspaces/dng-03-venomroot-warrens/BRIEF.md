# Venomroot Warrens (dng-03-venomroot-warrens)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Hive Mind Vexis** (`overlord_venom`) — *relentless-ambusher*
- **Rivals**: Viperfang Syndicate (delver_rush: cutthroat-opportunists); Oakshield Rangers (tactical_guild: resilient-scouts); Amber Lantern Guild (balanced: pragmatic-mercenaries)
- **Objective**: Guilds: survive venom hazards, outmaneuver two rival guilds via sabotage or boss co-op, and extract the Spore Crown. Overlord: bleed all three guilds dry.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Three competing guilds plunge into the spore-choked warrens of Broodmother Vexis. Poison snares, mimic hoards, and cramped junctions spark ruthless inter-guild sabotage.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-03-venomroot-warrens --workspace .
```
