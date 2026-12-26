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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-03-corsair-shoals --workspace .
```
