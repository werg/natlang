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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-03-great-plains-grain-rush --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-03-great-plains-grain-rush --inspect-obs
```
