# Typhoon Passage (sea-08-typhoon-passage)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Corsair Brotherhood** (`corsairs`) — *Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.*
- **Rivals**: Royal Admiralty (armada: Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.); East Isles Company (merchant_prince: Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.)
- **Objective**: Master storm-cloaked navigation and surprise naval strikes across the typhoon corridor.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
Twin tempest cells prowl a narrow volcanic island chain. Ships diving into monsoon walls vanish from enemy lookouts, emerging suddenly to raid undefended harbors.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-08-typhoon-passage --workspace .
```
