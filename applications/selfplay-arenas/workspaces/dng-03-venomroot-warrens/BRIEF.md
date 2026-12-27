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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-03-venomroot-warrens --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-03-venomroot-warrens --inspect-obs
```
