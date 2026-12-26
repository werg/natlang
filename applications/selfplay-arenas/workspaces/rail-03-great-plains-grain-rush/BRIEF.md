# Great Plains Grain Rush (rail-03-great-plains-grain-rush)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Frontier Union Railroad** (`frontier_union`) — *Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.*
- **Rivals**: Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Iron Pacific Syndicate (transcontinental: Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.)
- **Objective**: Build fast prairie feeders into export port terminals and capitals while locking in high-margin grain and steel futures contracts.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Bumper harvests flood twenty frontier boomtowns and grain elevators. Commodity brokers post furious futures contracts as syndicates race to lay track before autumn storms.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-03-great-plains-grain-rush --workspace .
```
