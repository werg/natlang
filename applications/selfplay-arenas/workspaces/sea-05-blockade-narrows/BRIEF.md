# Blockade of the Twin Narrows (sea-05-blockade-narrows)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Royal Admiralty** (`admiralty`) — *Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.*
- **Rivals**: East Isles Company (merchant_prince: Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.); Corsair Brotherhood (privateer: Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.)
- **Objective**: Seize the maritime chokepoints, enforce decisive naval blockades, and flip rival island ports.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
Two fortress-lined straits gate the entire inner sea. A single frigate squadron holding the narrows can starve rival islands into switching allegiance.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-05-blockade-narrows --workspace .
```
