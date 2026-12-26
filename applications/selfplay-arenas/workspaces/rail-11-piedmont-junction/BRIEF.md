# Piedmont Junction (rail-11-piedmont-junction)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Iron Pacific Syndicate** (`iron_pacific`) — *Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.*
- **Rivals**: Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.)
- **Objective**: Outbuild and out-earn two rival syndicates through disciplined track laying, freight futures fulfillment, and steady labor relations.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
A crisp sixteen-hub regional corridor linking mountain mines, foundry valleys, and twin coastal ports—ideal for testing disciplined surveying, signaling, and futures execution.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-11-piedmont-junction --workspace .
```
