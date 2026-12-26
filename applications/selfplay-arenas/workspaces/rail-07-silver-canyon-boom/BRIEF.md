# Silver Canyon Boom (rail-07-silver-canyon-boom)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Canyon Barons Trust** (`canyon_barons`) — *Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.*
- **Rivals**: Iron Pacific Syndicate (transcontinental: Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.); Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.)
- **Objective**: Survey canyon trestles, dispatch armored mail and heavy freight through boomtowns, and protect cargo intelligence from rivals.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Rich ore strikes ignite remote canyon boomtowns. Secret locomotive bullion manifests, steep trestle grades, and rival freight poaching turn every dispatch into high-stakes warfare.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-07-silver-canyon-boom --workspace .
```
