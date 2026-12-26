# Under the Eternal Blue Sky (stp-12-holdout-eternal-sky)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Eternal Sky Clan** (`eternal_banner`) — *Kurultai Oath-Riders*
- **Rivals**: Black Stallion Horde (iron_horde: Golden Horde Raiders); Amber Silk Khans (silk_broker: Silk Road Khans); Glacier Valley Kin (winter_survivor: Frost Valley Herders); Wind Hawk Outriders (balanced: Steppe Hawk Outriders)
- **Objective**: Unite every nomadic discipline—ecology, horse logistics, feigned retreats, Blood Oaths, and Kurultai leadership—to claim the Eternal Banner.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
The ultimate 24-region continental steppe: punishing summer droughts parch the grasslands, iron dzuds freeze the high passes, silk caravans tempt raiders, and four Great Kurultai assemblies crown the supreme Khan of Khans.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-12-holdout-eternal-sky --workspace .
```
