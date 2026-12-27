# Subarctic Tundra & Iron Winter (stp-08-tundra-iron-winter)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Sayan Frost-Kin** (`sayan_herders`) — *Frost Valley Herders*
- **Rivals**: Boreal Iron Horde (iron_horde: Golden Horde Raiders); Selenga Oath-Clan (balanced: Kurultai Oath-Riders)
- **Objective**: Harvest maximum provisions in brief thaws, lock down sheltered winter valleys, and outlive every rival in the iron freeze.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
At the northern edge of the great steppe, a fleeting spring bloom gives way to blinding subarctic dzuds. Sheltering camps with ample provisions and swift winter-valley migrations decide survival.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-08-tundra-iron-winter --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-08-tundra-iron-winter --inspect-obs
```
