# The Gobi Dust March (stp-07-gobi-dust-march)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Gobi Stalkers** (`gobi_stalkers`) — *Steppe Hawk Outriders*
- **Rivals**: Alashan Herders (winter_survivor: Frost Valley Herders); Dunhuang Khans (silk_broker: Silk Road Khans); Red Sky Riders (balanced: Kurultai Oath-Riders)
- **Objective**: Sustain mobile horse logistics across arid gaps, conserve scarce oasis pasture, and raid weakened rivals.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Vast belts of scorched gravel separate pocket grasslands and bitter salt springs. Overgrazing a single oasis strands a clan in waterless wastes; only disciplined horse logistics keep the tumens mounted.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-07-gobi-dust-march --workspace .
```
