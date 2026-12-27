# White Dzud of the High Altai (stp-03-altai-white-dzud)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Frost-Elk Clan** (`frost_elk_clan`) — *Frost Valley Herders*
- **Rivals**: Snow Wolf Horde (iron_horde: Golden Horde Raiders); Altai Oath-Kin (balanced: Kurultai Oath-Riders); Pass Caravaners (silk_broker: Silk Road Khans)
- **Objective**: Anticipate relentless dzud blizzards, shelter herds in winter valleys, and emerge with the strongest mounted horde.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Early ice crusts seal the high grasslands under iron-hard snow. Only clans that fatten herds swiftly, hoard provisions, and seize sheltered winter valleys before the double dzud will field cavalry at spring Kurultai.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-03-altai-white-dzud --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-03-altai-white-dzud --inspect-obs
```
