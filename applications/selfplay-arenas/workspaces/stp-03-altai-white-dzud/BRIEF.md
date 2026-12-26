# White Dzud of the High Altai (stp-03-altai-white-dzud)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Frost-Elk Clan** (`frost_elk_clan`) — *Frost Valley Herders*
- **Rivals**: Snow Wolf Horde (iron_horde: Golden Horde Raiders); Altai Oath-Kin (balanced: Kurultai Oath-Riders); Pass Caravaners (silk_broker: Silk Road Khans)
- **Objective**: Anticipate relentless dzud blizzards, shelter herds in winter valleys, and emerge with the strongest mounted horde.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Early ice crusts seal the high grasslands under iron-hard snow. Only clans that fatten herds swiftly, hoard provisions, and seize sheltered winter valleys before the double dzud will field cavalry at spring Kurultai.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-03-altai-white-dzud --workspace .
```
