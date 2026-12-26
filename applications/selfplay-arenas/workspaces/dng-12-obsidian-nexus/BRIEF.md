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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-12-obsidian-nexus --workspace .
```
