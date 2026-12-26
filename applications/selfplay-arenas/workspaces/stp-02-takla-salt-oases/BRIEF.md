# Salt Oases of the Takla Rim (stp-02-takla-salt-oases)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Khotan Silk Clan** (`khotan_caravans`) — *Silk Road Khans*
- **Rivals**: Red Sands Horde (iron_horde: Golden Horde Raiders); Mirab Well-Keepers (winter_survivor: Frost Valley Herders); Dune Outriders (balanced: Steppe Hawk Outriders)
- **Objective**: Command salt oases through punishing droughts, secure Silk Road caravans, and outlast rival herds in the alkali wastes.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Scorched alkali wastes ring a necklace of precious salt oases and caravan bazaars. Relentless summer droughts dry open steppes into dust, making oasis water rights and caravan tolls the prize of war.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-02-takla-salt-oases --workspace .
```
