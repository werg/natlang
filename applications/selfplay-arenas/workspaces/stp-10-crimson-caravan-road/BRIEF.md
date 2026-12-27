# Crimson Caravan Road (stp-10-crimson-caravan-road)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Merv Silk Brokers** (`merv_brokers`) — *Silk Road Khans*
- **Rivals**: Crimson Sabre Horde (iron_horde: Golden Horde Raiders); Oasis Hawk Clan (balanced: Steppe Hawk Outriders); Snow Pass Herders (winter_survivor: Frost Valley Herders); Golden Oath-Riders (balanced: Kurultai Oath-Riders)
- **Objective**: Balance caravan silk extraction with drought/dzud resilience across a crowded five-clan trade corridor.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Rich silk towns glow like embers across a volatile corridor whipped alternately by summer drought and sudden autumn dzuds. Five clans clash for caravan tribute, ambush crossings, and emergency refuges.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-10-crimson-caravan-road --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-10-crimson-caravan-road --inspect-obs
```
