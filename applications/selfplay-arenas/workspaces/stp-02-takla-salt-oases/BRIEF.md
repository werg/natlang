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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-02-takla-salt-oases --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-02-takla-salt-oases --inspect-obs
```
