# Subarctic Tundra & Iron Winter (stp-08-tundra-iron-winter)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Sayan Frost-Kin** (`sayan_herders`) — *Frost Valley Herders*
- **Rivals**: Boreal Iron Horde (iron_horde: Golden Horde Raiders); Selenga Oath-Clan (balanced: Kurultai Oath-Riders)
- **Objective**: Harvest maximum provisions in brief thaws, lock down sheltered winter valleys, and outlive every rival in the iron freeze.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
At the northern edge of the great steppe, a fleeting spring bloom gives way to blinding subarctic dzuds. Sheltering camps with ample provisions and swift winter-valley migrations decide survival.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-08-tundra-iron-winter --workspace .
```
