# The Pearl Republics (sea-09-pearl-republics)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Free Port League** (`free_ports`) — *Agile republic of island captains balancing fast trade, diplomacy, and coalition defense.*
- **Rivals**: East Isles Company (merchant_prince: Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.); Royal Admiralty (armada: Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.); Corsair Brotherhood (privateer: Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.)
- **Objective**: Win the political loyalty of the Pearl Republics through relentless trade, diplomacy, and naval pressure.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
Nine wealthy island cities form a loose league with fickle loyalties. Merchants who keep harbors stocked win councils swiftly, while warships blockade rivals out of office.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-09-pearl-republics --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-09-pearl-republics --inspect-obs
```
