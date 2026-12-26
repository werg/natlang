# Sacred Peaks of Burkhan (stp-05-burkhan-sacred-kurultai)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Sky Banner Kin** (`sky_banner_clan`) — *Kurultai Oath-Riders*
- **Rivals**: Golden Cairn Khans (silk_broker: Silk Road Khans); Black Arrow Horde (iron_horde: Golden Horde Raiders); Cloud Valley Clan (winter_survivor: Frost Valley Herders)
- **Objective**: Hold sacred cairns, forge ironclad Blood Oaths without turning Oathbreaker, and sweep the frequent Kurultai votes.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Four sacred peaks crown the inner steppe, where shamans summon frequent Kurultai assemblies. Honor, unbroken Blood Oaths, and timely pilgrimage to the cairns decide who hoists the Nine-Tailed Banner.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-05-burkhan-sacred-kurultai --workspace .
```
