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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-04-golden-galleons --workspace .
```
