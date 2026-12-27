# Sacred Peaks of Burkhan (stp-05-burkhan-sacred-kurultai)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Sky Banner Kin** (`sky_banner_clan`) — *Kurultai Oath-Riders*
- **Rivals**: Golden Cairn Khans (silk_broker: Silk Road Khans); Black Arrow Horde (iron_horde: Golden Horde Raiders); Cloud Valley Clan (winter_survivor: Frost Valley Herders)
- **Objective**: Hold sacred cairns, forge ironclad Blood Oaths without turning Oathbreaker, and sweep the frequent Kurultai votes.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Four sacred peaks crown the inner steppe, where shamans summon frequent Kurultai assemblies. Honor, unbroken Blood Oaths, and timely pilgrimage to the cairns decide who hoists the Nine-Tailed Banner.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-05-burkhan-sacred-kurultai --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-05-burkhan-sacred-kurultai --inspect-obs
```
