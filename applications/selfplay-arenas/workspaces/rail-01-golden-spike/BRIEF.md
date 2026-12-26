# The Golden Spike Race (rail-01-golden-spike)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Iron Pacific Syndicate** (`iron_pacific`) — *Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.*
- **Rivals**: Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.)
- **Objective**: Complete a transcontinental coast-to-coast network, win high-value pass rights at auction, settle freight futures, and lead total rail empire valuation.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Four rail syndicates surge from Pacific and Atlantic terminals across the Sierra tunnels, Red Rock gorges, and prairie boomtowns to forge the first coast-to-coast iron road.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-01-golden-spike --workspace .
```
