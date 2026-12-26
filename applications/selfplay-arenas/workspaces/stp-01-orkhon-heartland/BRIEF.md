# Orkhon River Heartland (stp-01-orkhon-heartland)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Borjigin Horde** (`borjigin_clan`) — *Kurultai Oath-Riders*
- **Rivals**: Naiman Hawks (iron_horde: Steppe Hawk Outriders); Kerait Brokers (silk_broker: Silk Road Khans)
- **Objective**: Rotate camps across lush pastures, survive winter dzuds, build honor through trade or raids, and claim the Banner of the Steppe at the Kurultai.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Broad emerald pastures flank the Orkhon river crossings and sacred peaks. Clans fatten their horse herds through spring thaw and summer trade before iron dzud blizzards drive every yurt toward the Altai winter valleys.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-01-orkhon-heartland --workspace .
```
