# Corsair Shoals (sea-03-corsair-shoals)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Corsair Brotherhood** (`corsairs`) — *Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.*
- **Rivals**: Royal Admiralty (armada: Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.); Free Port League (balanced: Agile republic of island captains balancing fast trade, diplomacy, and coalition defense.)
- **Objective**: Outmaneuver rivals through treacherous reefs to claim sunken treasure charts and prize ships.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
A jagged labyrinth of coral reefs and half-submerged galleon hulks. Heavy warships risk tearing their keels while nimble privateer sloops and schooners dart through under Letters of Marque.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-03-corsair-shoals --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-03-corsair-shoals --inspect-obs
```
