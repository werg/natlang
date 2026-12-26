# Great Lakes Iron Ring (rail-08-great-lakes-iron-ring)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Allegheny Coal & Steel Line** (`allegheny_steel`) — *Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.*
- **Rivals**: Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Iron Pacific Syndicate (transcontinental: Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.); Canyon Barons Trust (freight_cartel: Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.)
- **Objective**: Construct an efficient industrial loop linking mines, mills, and lake ports while maintaining high labor harmony and futures fulfillment.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Twenty-two ore ports, foundries, and railheads ring the inland seas. Five syndicates juggle bulk coal-and-steel futures, congested junctions, and coordinated brotherhood strikes.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-08-great-lakes-iron-ring --workspace .
```
