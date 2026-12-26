# Grave of the Sunken Armada (sea-10-sunken-armada)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Royal Admiralty** (`admiralty`) — *Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.*
- **Rivals**: Corsair Brotherhood (privateer: Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.); East Isles Company (merchant_prince: Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.); Free Port League (balanced: Agile republic of island captains balancing fast trade, diplomacy, and coalition defense.)
- **Objective**: Recover the most sunken armada relics and defend treasure-laden hulls back to friendly shipyards.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
A legendary imperial treasure fleet shattered across these nineteen sea lanes a century ago. Rival salvage expeditions race to decode charts, dredge wrecks, and escort bullion home.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-10-sunken-armada --workspace .
```
