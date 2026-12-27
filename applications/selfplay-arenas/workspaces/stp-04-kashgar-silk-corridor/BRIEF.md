# The Kashgar Silk Corridor (stp-04-kashgar-silk-corridor)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Samarkand Khans** (`samarkand_khans`) — *Silk Road Khans*
- **Rivals**: Iron Stirrup Horde (iron_horde: Golden Horde Raiders); Syr Outriders (balanced: Steppe Hawk Outriders); Pamir Herders (winter_survivor: Frost Valley Herders)
- **Objective**: Dominate the Silk Road corridor through trade, tribute raids, and strategic Blood Oaths to win the Great Kurultai.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
A bustling ribbon of Silk Caravan Towns and river fords stretches between towering ranges. Clans must choose between taxing merchants peacefully for Kurultai gold or stripping bazaars in lightning raids.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-04-kashgar-silk-corridor --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-04-kashgar-silk-corridor --inspect-obs
```
