# Golden Galleon Run (sea-04-golden-galleons)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **East Isles Company** (`east_isles`) — *Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.*
- **Rivals**: Royal Admiralty (armada: Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.); Corsair Brotherhood (privateer: Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.); Free Port League (balanced: Agile republic of island captains balancing fast trade, diplomacy, and coalition defense.)
- **Objective**: Build the richest trans-archipelago merchant empire or plunder rival treasure convoys.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
Rich silk and spice termini anchor opposite ends of an ocean corridor. Heavily laden galleons reap fortunes if they reach harbor intact, drawing corsair packs like sharks.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-04-golden-galleons --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-04-golden-galleons --inspect-obs
```
