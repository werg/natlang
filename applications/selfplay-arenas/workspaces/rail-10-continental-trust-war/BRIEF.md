# The Great Continental Trust War (rail-10-continental-trust-war)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Iron Pacific Syndicate** (`iron_pacific`) — *Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.*
- **Rivals**: Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.); Canyon Barons Trust (freight_cartel: Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.)
- **Objective**: Achieve continent-wide rail supremacy across coast-to-coast connectivity, freight futures, signal modernization, and hidden charters.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Twenty-four major hubs from Pacific docks to Atlantic capitals form the grandest railroad chessboard ever built. All five syndicates clash across auctions, strikes, futures, and rate wars.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-10-continental-trust-war --workspace .
```
