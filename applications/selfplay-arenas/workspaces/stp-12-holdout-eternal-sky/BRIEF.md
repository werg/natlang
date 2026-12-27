# Under the Eternal Blue Sky (stp-12-holdout-eternal-sky)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Eternal Sky Clan** (`eternal_banner`) — *Kurultai Oath-Riders*
- **Rivals**: Black Stallion Horde (iron_horde: Golden Horde Raiders); Amber Silk Khans (silk_broker: Silk Road Khans); Glacier Valley Kin (winter_survivor: Frost Valley Herders); Wind Hawk Outriders (balanced: Steppe Hawk Outriders)
- **Objective**: Unite every nomadic discipline—ecology, horse logistics, feigned retreats, Blood Oaths, and Kurultai leadership—to claim the Eternal Banner.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
The ultimate 24-region continental steppe: punishing summer droughts parch the grasslands, iron dzuds freeze the high passes, silk caravans tempt raiders, and four Great Kurultai assemblies crown the supreme Khan of Khans.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-12-holdout-eternal-sky --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-12-holdout-eternal-sky --inspect-obs
```
