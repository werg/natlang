# Crimson Caravan Road (stp-10-crimson-caravan-road)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Merv Silk Brokers** (`merv_brokers`) — *Silk Road Khans*
- **Rivals**: Crimson Sabre Horde (iron_horde: Golden Horde Raiders); Oasis Hawk Clan (balanced: Steppe Hawk Outriders); Snow Pass Herders (winter_survivor: Frost Valley Herders); Golden Oath-Riders (balanced: Kurultai Oath-Riders)
- **Objective**: Balance caravan silk extraction with drought/dzud resilience across a crowded five-clan trade corridor.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Rich silk towns glow like embers across a volatile corridor whipped alternately by summer drought and sudden autumn dzuds. Five clans clash for caravan tribute, ambush crossings, and emergency refuges.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-10-crimson-caravan-road --workspace .
```
