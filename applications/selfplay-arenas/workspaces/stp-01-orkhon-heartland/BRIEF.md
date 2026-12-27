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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-01-orkhon-heartland --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-01-orkhon-heartland --inspect-obs
```
