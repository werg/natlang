# The Kashgar Silk Corridor (stp-04-kashgar-silk-corridor)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Samarkand Khans** (`samarkand_khans`) — *Silk Road Khans*
- **Rivals**: Iron Stirrup Horde (iron_horde: Golden Horde Raiders); Syr Outriders (balanced: Steppe Hawk Outriders); Pamir Herders (winter_survivor: Frost Valley Herders)
- **Objective**: Dominate the Silk Road corridor through trade, tribute raids, and strategic Blood Oaths to win the Great Kurultai.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
A bustling ribbon of Silk Caravan Towns and river fords stretches between towering ranges. Clans must choose between taxing merchants peacefully for Kurultai gold or stripping bazaars in lightning raids.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-04-kashgar-silk-corridor --workspace .
```
