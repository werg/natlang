# Gulf Washout Corridor (rail-09-gulf-monsoon-freight)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Frontier Union Railroad** (`frontier_union`) — *Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.*
- **Rivals**: Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Canyon Barons Trust (freight_cartel: Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.)
- **Objective**: Engineer resilient signaled corridors across washout-prone bayous, repair storm breaks rapidly, and capture export port tariffs.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Subtropical ports and bayou trestles carry cotton, coal, and overseas mail—but summer cloudbursts wash out low-grade timber bridges overnight.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-09-gulf-monsoon-freight --workspace .
```
