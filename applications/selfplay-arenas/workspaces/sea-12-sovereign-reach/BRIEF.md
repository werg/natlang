# The Sovereign Reach (sea-12-sovereign-reach)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Royal Admiralty** (`admiralty`) — *Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.*
- **Rivals**: Corsair Brotherhood (privateer: Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.); East Isles Company (merchant_prince: Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.); Free Port League (balanced: Agile republic of island captains balancing fast trade, diplomacy, and coalition defense.)
- **Objective**: Achieve grand maritime hegemony across trade, fleet warfare, island politics, and treasure recovery.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
The grand twenty-zone oceanic theater: twin fortified straits, shifting trade-wind gyres, roaming monsoons, six contested island cities, and five legendary relics across the open sea.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-12-sovereign-reach --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-12-sovereign-reach --inspect-obs
```
