# Emerald Ford Calibration Steppe (stp-11-sanity-emerald-ford)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Emerald Oath Clan** (`emerald_oath`) — *Kurultai Oath-Riders*
- **Rivals**: Steppe Wolf Horde (iron_horde: Golden Horde Raiders); Caravan Lords (silk_broker: Silk Road Khans)
- **Objective**: Demonstrate complete mastery of nomadic migration, herd logistics, diplomacy, and Kurultai supremacy.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
A crisp 18-region river-and-valley steppe linking lush pastures, salt oases, winter refuges, silk markets, and a central sacred summit. Built to cleanly test pasture migration, dzud shelter, raiding, Blood Oaths, and Kurultai politics.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-11-sanity-emerald-ford --workspace .
```
