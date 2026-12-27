# Basin of the Five Banners (stp-09-seven-banners-basin)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Blue Wolf Clan** (`blue_wolf`) — *Kurultai Oath-Riders*
- **Rivals**: Iron Tumen Horde (iron_horde: Golden Horde Raiders); Jade Caravan Khans (silk_broker: Silk Road Khans); White Stallion Herders (winter_survivor: Frost Valley Herders); Falcon Wing Outriders (iron_horde: Steppe Hawk Outriders)
- **Objective**: Outmaneuver four rival clans in a 24-region steppe war of pasture rotation, diplomacy, raiding, and Kurultai elections.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Five rival clans converge on a vast 24-region central basin laced with lush meadows, twin silk gates, and contested sacred summits. Shifting Blood Oaths and grand Kurultai coalitions turn the tide.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-09-seven-banners-basin --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-09-seven-banners-basin --inspect-obs
```
