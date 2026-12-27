# The Gobi Dust March (stp-07-gobi-dust-march)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Gobi Stalkers** (`gobi_stalkers`) — *Steppe Hawk Outriders*
- **Rivals**: Alashan Herders (winter_survivor: Frost Valley Herders); Dunhuang Khans (silk_broker: Silk Road Khans); Red Sky Riders (balanced: Kurultai Oath-Riders)
- **Objective**: Sustain mobile horse logistics across arid gaps, conserve scarce oasis pasture, and raid weakened rivals.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Vast belts of scorched gravel separate pocket grasslands and bitter salt springs. Overgrazing a single oasis strands a clan in waterless wastes; only disciplined horse logistics keep the tumens mounted.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-07-gobi-dust-march --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-07-gobi-dust-march --inspect-obs
```
