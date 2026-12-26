# The Shattered Atolls (sea-06-shattered-atolls)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Free Port League** (`free_ports`) — *Agile republic of island captains balancing fast trade, diplomacy, and coalition defense.*
- **Rivals**: East Isles Company (merchant_prince: Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.); Royal Admiralty (armada: Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.); Corsair Brotherhood (privateer: Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.)
- **Objective**: Explore the 20-zone outer atoll chain, win neutral island allegiances, and recover frontier relics.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
Twenty far-flung volcanic atolls and open sea lanes stretch across an uncharted frontier. Scattered chart clues lead to ancient relics while distant free ports await loyal patrons.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-06-shattered-atolls --workspace .
```
