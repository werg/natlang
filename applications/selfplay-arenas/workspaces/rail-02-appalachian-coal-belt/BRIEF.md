# Appalachian Coal & Steel Belt (rail-02-appalachian-coal-belt)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Allegheny Coal & Steel Line** (`allegheny_steel`) — *Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.*
- **Rivals**: Iron Pacific Syndicate (transcontinental: Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.); Canyon Barons Trust (freight_cartel: Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.)
- **Objective**: Dominate coal-to-steel freight futures, keep union locals at work, and expand heavy-haul corridors across the Appalachian ridges.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Deep anthracite seams and roaring Bessemer steel mills sit locked behind steep river gorges and militant miners’ locals. Whoever commands the ore trunks controls the continent’s steel.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-02-appalachian-coal-belt --workspace .
```
