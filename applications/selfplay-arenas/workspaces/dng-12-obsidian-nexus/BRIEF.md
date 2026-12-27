# Holdout Finale: The Obsidian Nexus (dng-12-obsidian-nexus)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Dread Architect Morvath** (`overlord_nexus`) — *grandmaster-overlord*
- **Rivals**: Aegis Phalanx (tactical_guild: elite-coordinators); Phantom Blades (delver_rush: ruthless-relic-thieves); Obsidian Wardens (balanced: veteran-allrounders)
- **Objective**: Guilds: master every dungeon discipline—scouting, disarming, shrine purification, relic extraction, sabotage, and cooperative boss slaying. Overlord: defend the Nexus against all three guilds.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
The ultimate 18-chamber citadel of Dreadlord Morvath combines twin deep vaults, three cursed shrines, four locked gates, decoy hoards, and a multi-elemental 3-phase overlord boss against three competing guilds.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-12-obsidian-nexus --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-12-obsidian-nexus --inspect-obs
```
