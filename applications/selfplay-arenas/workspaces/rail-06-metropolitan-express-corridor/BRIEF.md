# Metropolitan Express Corridor (rail-06-metropolitan-express-corridor)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Continental Express Co.** (`continental_express`) — *Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.*
- **Rivals**: Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.); Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Canyon Barons Trust (freight_cartel: Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.)
- **Objective**: Upgrade high-traffic corridors to interlocking and electric signals, run 2-hop express and armored mail schedules, and outlast rival rate wars.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Crowded eastern capitals and deep-water port terminals demand clockwork express service. Manual signals choke under traffic while interlocking and electric blocks mint gold.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-06-metropolitan-express-corridor --workspace .
```
