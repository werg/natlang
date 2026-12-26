# Mississippi Bridge Wars (rail-05-mississippi-bridge-wars)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Canyon Barons Trust** (`canyon_barons`) — *Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.*
- **Rivals**: Iron Pacific Syndicate (transcontinental: Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.); Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.)
- **Objective**: Capture strategic river-gorge crossings through auctions, leases, or buyouts while defending your network against rate wars.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Five rival railroads converge on a handful of river-gorge crossings. Trackage-rights leases, sealed bridge auctions, and hostile branch-line buyouts decide who crosses the Big River.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-05-mississippi-bridge-wars --workspace .
```
