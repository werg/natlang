# Emerald Ford Calibration Steppe (stp-11-sanity-emerald-ford)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Emerald Oath Clan** (`emerald_oath`) — *Kurultai Oath-Riders*
- **Rivals**: Steppe Wolf Horde (iron_horde: Golden Horde Raiders); Caravan Lords (silk_broker: Silk Road Khans)
- **Objective**: Demonstrate complete mastery of nomadic migration, herd logistics, diplomacy, and Kurultai supremacy.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
A crisp 18-region river-and-valley steppe linking lush pastures, salt oases, winter refuges, silk markets, and a central sacred summit. Built to cleanly test pasture migration, dzud shelter, raiding, Blood Oaths, and Kurultai politics.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-11-sanity-emerald-ford --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-11-sanity-emerald-ford --inspect-obs
```
