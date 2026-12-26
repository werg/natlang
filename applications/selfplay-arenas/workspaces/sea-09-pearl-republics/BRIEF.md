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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-09-pearl-republics --workspace .
```
