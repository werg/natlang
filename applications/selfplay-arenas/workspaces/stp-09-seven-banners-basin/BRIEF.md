# Basin of the Five Banners (stp-09-seven-banners-basin)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Blue Wolf Clan** (`blue_wolf`) — *Kurultai Oath-Riders*
- **Rivals**: Iron Tumen Horde (iron_horde: Golden Horde Raiders); Jade Caravan Khans (silk_broker: Silk Road Khans); White Stallion Herders (winter_survivor: Frost Valley Herders); Falcon Wing Outriders (iron_horde: Steppe Hawk Outriders)
- **Objective**: Outmaneuver four rival clans in a 24-region steppe war of pasture rotation, diplomacy, raiding, and Kurultai elections.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Five rival clans converge on a vast 24-region central basin laced with lush meadows, twin silk gates, and contested sacred summits. Shifting Blood Oaths and grand Kurultai coalitions turn the tide.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-09-seven-banners-basin --workspace .
```
