# Braided Fords of the Great River (stp-06-volga-river-fords)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Kipchak Hawks** (`kipchak_hawks`) — *Steppe Hawk Outriders*
- **Rivals**: Volga Oath-Riders (balanced: Kurultai Oath-Riders); Astrakhan Brokers (silk_broker: Silk Road Khans); Ural Herders (winter_survivor: Frost Valley Herders)
- **Objective**: Master river-ford feigned retreats and Outrider screens while rotating herds across fertile river meadows.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Broad grasslands split by winding river fords invite feigned retreats and horse-archer encirclements. Outrider screens decide whether a crossing becomes a glorious ambush or a slaughter.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-06-volga-river-fords --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-06-volga-river-fords --inspect-obs
```
